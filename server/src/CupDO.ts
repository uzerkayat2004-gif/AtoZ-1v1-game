import { DurableObject } from 'cloudflare:workers';
import { getUtcDayKey } from '../../src/shared/calendar';
import { GAME_CONFIG, LIVE_MATCH_CONFIG } from '../../src/shared/config';
import {
  buildBotCupSitting,
  buildCupMatchRoundsData,
  buildInitialCupGroups,
  computeCupBracketSizeForField,
  computeRealCupPhase,
  createPlayoffScaffold,
  getCupParticipantTournamentStats,
  getCupWindowSchedule,
  getCupWinsNeeded,
  MAX_CUP_BRACKET_HUMANS,
  resolveCupRoundWinner,
  resolveCupSeriesMatch,
  resolveGslGroupStep,
  resolvePlayoffBracketStep,
} from '../../src/shared/cup';
import { extractOffsetsFromKeyLog } from '../../src/shared/ghosts';
import { pickBotReadyDelayMs } from '../../src/shared/readyStateMachine';
import { hash32, mulberry32 } from '../../src/shared/rng';
import type {
  CupBracketSize,
  CupDailyStandingRow,
  CupGroup,
  CupMatch,
  CupMatchRoundReplay,
  CupParticipant,
  CupRoundKind,
  CupRoundPlayerLog,
  CupRoundResultSummary,
  CupSittingRecord,
  CupStartMatchResponse,
  CupTournamentView,
  KeyLogEntry,
} from '../../src/shared/types';
import { sanitizeInputIntegrity, validateKeyLog } from '../../src/shared/validation';
import { incrementCupWinD1 } from './d1Store';
import { internalJson, readBoundedJson } from './security';
import type { Env, PlayerClaim } from './types';

type CupContenderRecord = {
  player: CupParticipant;
  joinedAt: number;
};

type StoredHumanSittings = {
  byRound: Partial<Record<CupRoundKind, CupSittingRecord>>;
  latest?: CupSittingRecord | undefined;
};

type PlayerCupBracketState = {
  bracketSize: CupBracketSize;
  entrants: CupParticipant[];
  groups: CupGroup[];
  playoffMatches: CupMatch[];
  champion: CupParticipant | null;
  joinedAt: number;
};

type LegacyCupDayStorage = {
  dayKey: string;
  entrants: Record<string, CupContenderRecord>;
  contenderSittings: Record<string, StoredHumanSittings>;
  bracketsByUser: Record<string, PlayerCupBracketState>;
  activeSessions: Record<string, CupStartMatchResponse>;
  bestHumanMsToday: number | null;
};

function participantFromClaim(claim: PlayerClaim): CupParticipant {
  return {
    userId: claim.userId,
    username: claim.username,
    avatarUrl: null,
    ...(claim.countryCode ? { countryCode: claim.countryCode } : {}),
    rating: claim.rating,
    seed: 1,
    isBot: false,
  };
}

function findViewerActiveMatch(
  bracket: Pick<PlayerCupBracketState, 'groups' | 'playoffMatches'>,
  userId: string
): CupMatch | null {
  for (const grp of bracket.groups) {
    const hit = grp.matches.find(
      (m) => m.status !== 'finished' && (m.p1?.userId === userId || m.p2?.userId === userId)
    );
    if (hit) return hit;
  }
  return (
    bracket.playoffMatches.find(
      (m) => m.status !== 'finished' && (m.p1?.userId === userId || m.p2?.userId === userId)
    ) ?? null
  );
}

function collectBracketHumanIds(bracket: Pick<PlayerCupBracketState, 'entrants'>): string[] {
  const ids = new Set<string>();
  for (const p of bracket.entrants) {
    if (!p.isBot && p.userId) ids.add(p.userId);
  }
  return [...ids];
}

function computeSittingBestMs(sitting: StoredHumanSittings | null | undefined): number | null {
  if (!sitting) return null;
  const allRounds = [
    ...(sitting.latest?.rounds ?? []),
    ...Object.values(sitting.byRound).flatMap((r) => r?.rounds ?? []),
  ];
  let best: number | null = null;
  for (const r of allRounds) {
    if (r.completed && typeof r.timeMs === 'number' && r.timeMs > 0) {
      if (best === null || r.timeMs < best) best = r.timeMs;
    }
  }
  return best;
}

export class CupDO extends DurableObject<Env> {
  private schemaReady = false;
  private dayKey = getUtcDayKey();
  private bestHumanMsToday: number | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private get sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  private async ensureInitialized(dayKeyHint?: string): Promise<void> {
    if (!this.schemaReady) {
      this.sql.exec(`
        CREATE TABLE IF NOT EXISTS cup_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cup_entrants (
          user_id TEXT PRIMARY KEY,
          player_json TEXT NOT NULL,
          joined_at INTEGER NOT NULL,
          is_champ INTEGER NOT NULL DEFAULT 0,
          rating INTEGER NOT NULL DEFAULT 1000,
          stage_rank INTEGER NOT NULL DEFAULT 0,
          stage_label TEXT NOT NULL DEFAULT 'Entered',
          wins INTEGER NOT NULL DEFAULT 0,
          losses INTEGER NOT NULL DEFAULT 0,
          best_split_ms INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_cup_entrants_rank
          ON cup_entrants (stage_rank DESC, wins DESC, best_split_ms ASC, rating DESC, joined_at ASC);
        CREATE TABLE IF NOT EXISTS cup_sittings (
          user_id TEXT NOT NULL,
          round_kind TEXT NOT NULL,
          is_latest INTEGER NOT NULL DEFAULT 0,
          submitted_at INTEGER NOT NULL,
          sitting_json TEXT NOT NULL,
          PRIMARY KEY (user_id, round_kind)
        );
        CREATE INDEX IF NOT EXISTS idx_cup_sittings_latest
          ON cup_sittings (is_latest, submitted_at DESC);
        CREATE TABLE IF NOT EXISTS cup_brackets (
          user_id TEXT PRIMARY KEY,
          bracket_json TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cup_sessions (
          session_key TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          session_json TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_cup_sessions_user
          ON cup_sessions (user_id);
      `);

      // One-time migration from legacy single-key 'cup_day' KV blob if present
      const legacy = await this.ctx.storage.get<LegacyCupDayStorage>('cup_day');
      if (legacy) {
        this.ctx.storage.transactionSync(() => {
          const dk = legacy.dayKey || dayKeyHint || getUtcDayKey();
          this.setMeta('day_key', dk);
          if (typeof legacy.bestHumanMsToday === 'number') {
            this.setMeta('best_human_ms', String(legacy.bestHumanMsToday));
          }
          for (const [uid, sittingRec] of Object.entries(legacy.contenderSittings ?? {})) {
            const latestSub = sittingRec.latest?.submittedAt ?? 0;
            let wroteLatest = false;
            for (const [rk, roundSitting] of Object.entries(sittingRec.byRound ?? {})) {
              if (!roundSitting) continue;
              const isLatest =
                sittingRec.latest && roundSitting.submittedAt === latestSub && !wroteLatest ? 1 : 0;
              if (isLatest) wroteLatest = true;
              this.sql.exec(
                `INSERT OR REPLACE INTO cup_sittings (user_id, round_kind, is_latest, submitted_at, sitting_json)
                 VALUES (?, ?, ?, ?, ?)`,
                uid,
                rk,
                isLatest,
                roundSitting.submittedAt,
                JSON.stringify(roundSitting)
              );
            }
            if (sittingRec.latest && !wroteLatest) {
              this.sql.exec(
                `INSERT OR REPLACE INTO cup_sittings (user_id, round_kind, is_latest, submitted_at, sitting_json)
                 VALUES (?, ?, 1, ?, ?)`,
                uid,
                'group-open',
                sittingRec.latest.submittedAt,
                JSON.stringify(sittingRec.latest)
              );
            }
          }
          for (const [uid, bracket] of Object.entries(legacy.bracketsByUser ?? {})) {
            this.sql.exec(
              `INSERT OR REPLACE INTO cup_brackets (user_id, bracket_json) VALUES (?, ?)`,
              uid,
              JSON.stringify(bracket)
            );
          }
          for (const [uid, rec] of Object.entries(legacy.entrants ?? {})) {
            const br = legacy.bracketsByUser?.[uid] ?? null;
            const stats = br
              ? getCupParticipantTournamentStats(
                  { champion: br.champion, groups: br.groups, playoffMatches: br.playoffMatches },
                  uid
                )
              : { stageRank: 0, stageLabel: 'Entered', wins: 0, losses: 0, bestSplitMs: null };
            const splitMs = stats.bestSplitMs ?? computeSittingBestMs(legacy.contenderSittings?.[uid]);
            const isChamp = br?.champion?.userId === uid ? 1 : 0;
            this.sql.exec(
              `INSERT OR REPLACE INTO cup_entrants
               (user_id, player_json, joined_at, is_champ, rating, stage_rank, stage_label, wins, losses, best_split_ms)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              uid,
              JSON.stringify(rec.player),
              rec.joinedAt,
              isChamp,
              rec.player.rating,
              stats.stageRank,
              stats.stageLabel,
              stats.wins,
              stats.losses,
              splitMs
            );
          }
          for (const [sKey, sess] of Object.entries(legacy.activeSessions ?? {})) {
            const uid = sKey.split(':')[0] ?? '';
            this.sql.exec(
              `INSERT OR REPLACE INTO cup_sessions (session_key, user_id, session_json) VALUES (?, ?, ?)`,
              sKey,
              uid,
              JSON.stringify(sess)
            );
          }
        });
        await this.ctx.storage.delete('cup_day');
      }

      const storedDay = this.getMeta('day_key');
      if (storedDay) {
        this.dayKey = storedDay;
      } else {
        this.dayKey = dayKeyHint ?? getUtcDayKey();
        this.setMeta('day_key', this.dayKey);
      }

      const storedBest = this.getMeta('best_human_ms');
      this.bestHumanMsToday = storedBest ? Number(storedBest) : null;
      if (this.bestHumanMsToday !== null && !Number.isFinite(this.bestHumanMsToday)) {
        this.bestHumanMsToday = null;
      }

      this.schemaReady = true;
    }

    if (dayKeyHint && !this.getMeta('day_key')) {
      this.dayKey = dayKeyHint;
      this.setMeta('day_key', dayKeyHint);
    }
  }

  private getMeta(key: string): string | null {
    const rows = this.sql.exec<{ value: string }>(`SELECT value FROM cup_meta WHERE key = ?`, key).toArray();
    return rows[0]?.value ?? null;
  }

  private setMeta(key: string, value: string): void {
    this.sql.exec(`INSERT OR REPLACE INTO cup_meta (key, value) VALUES (?, ?)`, key, value);
  }

  private maybeUpdateBestHumanMs(candidateMs: number | null): void {
    if (candidateMs === null || !Number.isFinite(candidateMs) || candidateMs <= 0) return;
    if (this.bestHumanMsToday === null || candidateMs < this.bestHumanMsToday) {
      this.bestHumanMsToday = candidateMs;
      this.setMeta('best_human_ms', String(candidateMs));
    }
  }

  private getBracket(userId: string): PlayerCupBracketState | null {
    const rows = this.sql
      .exec<{ bracket_json: string }>(`SELECT bracket_json FROM cup_brackets WHERE user_id = ?`, userId)
      .toArray();
    const raw = rows[0]?.bracket_json;
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PlayerCupBracketState;
    } catch {
      return null;
    }
  }

  private saveBracket(userId: string, bracket: PlayerCupBracketState): void {
    this.sql.exec(
      `INSERT OR REPLACE INTO cup_brackets (user_id, bracket_json) VALUES (?, ?)`,
      userId,
      JSON.stringify(bracket)
    );
  }

  private getSession(userId: string, matchId: string): CupStartMatchResponse | null {
    const key = `${userId}:${matchId}`;
    const rows = this.sql
      .exec<{ session_json: string }>(`SELECT session_json FROM cup_sessions WHERE session_key = ?`, key)
      .toArray();
    const raw = rows[0]?.session_json;
    if (!raw) return null;
    try {
      return JSON.parse(raw) as CupStartMatchResponse;
    } catch {
      return null;
    }
  }

  private saveSession(userId: string, matchId: string, session: CupStartMatchResponse): void {
    this.sql.exec(
      `INSERT OR REPLACE INTO cup_sessions (session_key, user_id, session_json) VALUES (?, ?, ?)`,
      `${userId}:${matchId}`,
      userId,
      JSON.stringify(session)
    );
  }

  private deleteSession(userId: string, matchId?: string): boolean {
    if (matchId) {
      const existing = this.sql
        .exec<{ c: number }>(`SELECT COUNT(*) AS c FROM cup_sessions WHERE session_key = ?`, `${userId}:${matchId}`)
        .toArray()[0]?.c ?? 0;
      if (existing > 0) {
        this.sql.exec(`DELETE FROM cup_sessions WHERE session_key = ?`, `${userId}:${matchId}`);
        return true;
      }
      return false;
    }
    const existingAll = this.sql
      .exec<{ c: number }>(`SELECT COUNT(*) AS c FROM cup_sessions WHERE user_id = ?`, userId)
      .toArray()[0]?.c ?? 0;
    if (existingAll > 0) {
      this.sql.exec(`DELETE FROM cup_sessions WHERE user_id = ?`, userId);
      return true;
    }
    return false;
  }

  private loadSittingsMapForUsers(userIds: string[]): Map<string, StoredHumanSittings> {
    const out = new Map<string, StoredHumanSittings>();
    if (userIds.length === 0) return out;
    const placeholders = userIds.map(() => '?').join(',');
    const rows = this.sql
      .exec<{
        user_id: string;
        round_kind: string;
        is_latest: number;
        sitting_json: string;
      }>(
        `SELECT user_id, round_kind, is_latest, sitting_json FROM cup_sittings WHERE user_id IN (${placeholders})`,
        ...userIds
      )
      .toArray();

    for (const row of rows) {
      let parsed: CupSittingRecord;
      try {
        parsed = JSON.parse(row.sitting_json) as CupSittingRecord;
      } catch {
        continue;
      }
      let bucket = out.get(row.user_id);
      if (!bucket) {
        bucket = { byRound: {} };
        out.set(row.user_id, bucket);
      }
      bucket.byRound[row.round_kind as CupRoundKind] = parsed;
      if (row.is_latest === 1 || (!bucket.latest && parsed.rounds.some((r) => r.completed && r.timeMs !== null))) {
        bucket.latest = parsed;
      }
    }
    return out;
  }

  private getContenderSittingForMatch(
    sittingsMap: Map<string, StoredHumanSittings>,
    userId: string,
    roundKind: CupRoundKind
  ): CupSittingRecord | null {
    const rec = sittingsMap.get(userId);
    if (!rec) return null;
    return rec.byRound[roundKind] ?? rec.latest ?? null;
  }

  private getDirectSittingForMatch(userId: string, roundKind: CupRoundKind): CupSittingRecord | null {
    const exact = this.sql
      .exec<{ sitting_json: string }>(
        `SELECT sitting_json FROM cup_sittings WHERE user_id = ? AND round_kind = ?`,
        userId,
        roundKind
      )
      .toArray()[0]?.sitting_json;
    if (exact) {
      try {
        return JSON.parse(exact) as CupSittingRecord;
      } catch {
        // fallback below
      }
    }
    const latest = this.sql
      .exec<{ sitting_json: string }>(
        `SELECT sitting_json FROM cup_sittings WHERE user_id = ? AND is_latest = 1 LIMIT 1`,
        userId
      )
      .toArray()[0]?.sitting_json;
    if (latest) {
      try {
        return JSON.parse(latest) as CupSittingRecord;
      } catch {
        // fallback below
      }
    }
    const anyRow = this.sql
      .exec<{ sitting_json: string }>(
        `SELECT sitting_json FROM cup_sittings WHERE user_id = ? ORDER BY submitted_at DESC LIMIT 1`,
        userId
      )
      .toArray()[0]?.sitting_json;
    if (!anyRow) return null;
    try {
      return JSON.parse(anyRow) as CupSittingRecord;
    } catch {
      return null;
    }
  }

  private saveContenderSitting(
    userId: string,
    roundKind: CupRoundKind,
    sittingRecord: CupSittingRecord
  ): void {
    const hasValidCompleted = sittingRecord.rounds.some((r) => r.completed && r.timeMs !== null);
    if (hasValidCompleted) {
      this.sql.exec(`UPDATE cup_sittings SET is_latest = 0 WHERE user_id = ?`, userId);
    } else {
      const existingLatest =
        this.sql
          .exec<{ c: number }>(`SELECT COUNT(*) AS c FROM cup_sittings WHERE user_id = ? AND is_latest = 1`, userId)
          .toArray()[0]?.c ?? 0;
      if (existingLatest === 0) {
        // Even an incomplete sitting isn't marked latest, only fallback by round_kind
      }
    }
    this.sql.exec(
      `INSERT OR REPLACE INTO cup_sittings (user_id, round_kind, is_latest, submitted_at, sitting_json)
       VALUES (?, ?, ?, ?, ?)`,
      userId,
      roundKind,
      hasValidCompleted ? 1 : 0,
      sittingRecord.submittedAt,
      JSON.stringify(sittingRecord)
    );
  }

  private upsertEntrantStats(
    userId: string,
    player: CupParticipant,
    joinedAt: number,
    bracket: PlayerCupBracketState | null,
    extraSplitMs?: number | null
  ): void {
    const stats = bracket
      ? getCupParticipantTournamentStats(
          { champion: bracket.champion, groups: bracket.groups, playoffMatches: bracket.playoffMatches },
          userId
        )
      : { stageRank: 0, stageLabel: 'Entered', wins: 0, losses: 0, bestSplitMs: null };
    const prevSplit =
      this.sql
        .exec<{ best_split_ms: number | null }>(`SELECT best_split_ms FROM cup_entrants WHERE user_id = ?`, userId)
        .toArray()[0]?.best_split_ms ?? null;
    const candidates = [stats.bestSplitMs, prevSplit, extraSplitMs ?? null].filter(
      (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
    );
    const bestSplitMs = candidates.length > 0 ? Math.min(...candidates) : null;
    const isChamp = bracket?.champion?.userId === userId ? 1 : 0;

    this.sql.exec(
      `INSERT INTO cup_entrants
        (user_id, player_json, joined_at, is_champ, rating, stage_rank, stage_label, wins, losses, best_split_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
        player_json = excluded.player_json,
        is_champ = excluded.is_champ,
        rating = excluded.rating,
        stage_rank = excluded.stage_rank,
        stage_label = excluded.stage_label,
        wins = excluded.wins,
        losses = excluded.losses,
        best_split_ms = COALESCE(excluded.best_split_ms, cup_entrants.best_split_ms)`,
      userId,
      JSON.stringify(player),
      joinedAt,
      isChamp,
      player.rating,
      stats.stageRank,
      stats.stageLabel,
      stats.wins,
      stats.losses,
      bestSplitMs
    );
  }

  private resolveOffViewerMatchIfReady(
    match: CupMatch,
    viewerUserId: string,
    sittingsMap: Map<string, StoredHumanSittings>,
    sittingsScratch: Record<string, CupSittingRecord>
  ): CupMatch {
    if (match.status === 'finished' || !match.p1 || !match.p2) return match;
    if (match.p1.userId === viewerUserId || match.p2.userId === viewerUserId) {
      return match;
    }

    const getSitting = (p: CupParticipant): CupSittingRecord | null => {
      if (p.isBot) {
        const key = `${match.matchId}:${p.userId}`;
        if (!sittingsScratch[key]) {
          sittingsScratch[key] = buildBotCupSitting({
            botUserId: p.userId,
            matchId: `${this.dayKey}:${match.matchId}`,
            roundKind: match.roundKind,
            seriesFormat: match.seriesFormat,
            bestHumanMsToday: this.bestHumanMsToday,
            limitMs: match.limitMs,
          });
        }
        return sittingsScratch[key]!;
      }
      return this.getContenderSittingForMatch(sittingsMap, p.userId, match.roundKind);
    };

    const s1 = getSitting(match.p1);
    const s2 = getSitting(match.p2);
    if (!s1 || !s2) return match;

    const resolved = resolveCupSeriesMatch({ match, p1Sitting: s1, p2Sitting: s2 });
    return {
      ...match,
      status: 'finished',
      scores: resolved.scores,
      winnerUserId: resolved.winnerUserId,
      playedBy: [match.p1.userId, match.p2.userId],
      rounds: resolved.rounds,
      canWatch: true,
    };
  }

  private advancePlayerBracket(viewerUserId: string, bracket: PlayerCupBracketState): void {
    const humanIds = collectBracketHumanIds(bracket).filter((id) => id !== viewerUserId);
    const sittingsMap = this.loadSittingsMapForUsers(humanIds);
    const sittingsScratch: Record<string, CupSittingRecord> = {};

    for (const grp of bracket.groups) {
      for (let i = 0; i < grp.matches.length; i++) {
        grp.matches[i] = this.resolveOffViewerMatchIfReady(
          grp.matches[i]!,
          viewerUserId,
          sittingsMap,
          sittingsScratch
        );
      }
      const step1 = resolveGslGroupStep({
        group: grp,
        forceCloseForfeits: false,
        bestHumanMsToday: this.bestHumanMsToday,
        sittings: sittingsScratch,
      });
      Object.assign(grp, step1);

      for (let i = 0; i < grp.matches.length; i++) {
        grp.matches[i] = this.resolveOffViewerMatchIfReady(
          grp.matches[i]!,
          viewerUserId,
          sittingsMap,
          sittingsScratch
        );
      }
      const step2 = resolveGslGroupStep({
        group: grp,
        forceCloseForfeits: false,
        bestHumanMsToday: this.bestHumanMsToday,
        sittings: sittingsScratch,
      });
      Object.assign(grp, step2);

      for (let i = 0; i < grp.matches.length; i++) {
        grp.matches[i] = this.resolveOffViewerMatchIfReady(
          grp.matches[i]!,
          viewerUserId,
          sittingsMap,
          sittingsScratch
        );
      }
      const step3 = resolveGslGroupStep({
        group: grp,
        forceCloseForfeits: false,
        bestHumanMsToday: this.bestHumanMsToday,
        sittings: sittingsScratch,
      });
      Object.assign(grp, step3);
    }

    const allGroupsDone =
      bracket.groups.length > 0 &&
      bracket.groups.every((g) => Boolean(g.firstSeedUserId && g.secondSeedUserId));

    if (allGroupsDone && bracket.playoffMatches.length === 0) {
      bracket.playoffMatches = createPlayoffScaffold(this.dayKey, bracket.bracketSize);
    }

    if (bracket.playoffMatches.length > 0) {
      for (let pass = 0; pass < 5; pass++) {
        const pfStep = resolvePlayoffBracketStep({
          groups: bracket.groups,
          playoffMatches: bracket.playoffMatches,
          bracketSize: bracket.bracketSize,
          nowMs: Date.now(),
          bestHumanMsToday: this.bestHumanMsToday,
          sittings: sittingsScratch,
          forceCloseForfeits: false,
        });
        bracket.playoffMatches = pfStep.playoffMatches.map((m) =>
          this.resolveOffViewerMatchIfReady(m, viewerUserId, sittingsMap, sittingsScratch)
        );
      }
      const finalStep = resolvePlayoffBracketStep({
        groups: bracket.groups,
        playoffMatches: bracket.playoffMatches,
        bracketSize: bracket.bracketSize,
        nowMs: Date.now(),
        bestHumanMsToday: this.bestHumanMsToday,
        sittings: sittingsScratch,
        forceCloseForfeits: false,
      });
      bracket.playoffMatches = finalStep.playoffMatches;
      if (finalStep.champion) {
        bracket.champion = finalStep.champion;
      }
    }
  }

  private getGhostContenderCount(excludeUserId?: string | null): number {
    if (excludeUserId) {
      return (
        this.sql
          .exec<{ cnt: number }>(
            `SELECT COUNT(DISTINCT user_id) AS cnt FROM cup_sittings WHERE is_latest = 1 AND user_id != ?`,
            excludeUserId
          )
          .toArray()[0]?.cnt ?? 0
      );
    }
    return (
      this.sql
        .exec<{ cnt: number }>(`SELECT COUNT(DISTINCT user_id) AS cnt FROM cup_sittings WHERE is_latest = 1`)
        .toArray()[0]?.cnt ?? 0
    );
  }

  private selectContendersForBracket(callerId: string): CupParticipant[] {
    const maxOthers = MAX_CUP_BRACKET_HUMANS - 1; // 31 peers + caller = 32-player GSL+R16 cap per bracket
    // 1. Always reserve top up to 15 ranked contenders with completed ghosts (champions + best split + top Elo)
    const topRows = this.sql
      .exec<{ user_id: string; player_json: string }>(
        `SELECT e.user_id, e.player_json
         FROM cup_entrants e
         WHERE e.user_id != ?
           AND EXISTS (SELECT 1 FROM cup_sittings s WHERE s.user_id = e.user_id AND s.is_latest = 1)
         ORDER BY e.is_champ DESC, e.stage_rank DESC,
                  CASE WHEN e.best_split_ms IS NULL THEN 1 ELSE 0 END ASC,
                  e.best_split_ms ASC, e.rating DESC, e.joined_at ASC
         LIMIT 15`,
        callerId
      )
      .toArray();

    const selected: CupParticipant[] = [];
    const seen = new Set<string>([callerId]);
    for (const row of topRows) {
      if (seen.has(row.user_id)) continue;
      seen.add(row.user_id);
      try {
        selected.push(JSON.parse(row.player_json) as CupParticipant);
      } catch {
        // ignore malformed row
      }
    }

    if (selected.length < maxOthers) {
      // 2. Pull a wider pool of recent contenders and deterministically pick remaining up to 31
      const poolRows = this.sql
        .exec<{ user_id: string; player_json: string }>(
          `SELECT e.user_id, e.player_json
           FROM cup_entrants e
           JOIN cup_sittings s ON s.user_id = e.user_id AND s.is_latest = 1
           WHERE e.user_id != ?
           GROUP BY e.user_id
           ORDER BY MAX(s.submitted_at) DESC
           LIMIT 96`,
          callerId
        )
        .toArray();

      const extraPool: CupParticipant[] = [];
      for (const row of poolRows) {
        if (seen.has(row.user_id)) continue;
        seen.add(row.user_id);
        try {
          extraPool.push(JSON.parse(row.player_json) as CupParticipant);
        } catch {
          // ignore malformed row
        }
      }
      const rng = mulberry32(hash32(`${this.dayKey}:${callerId}:contenders`));
      for (let i = extraPool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const a = extraPool[i];
        const b = extraPool[j];
        if (a && b) {
          extraPool[i] = b;
          extraPool[j] = a;
        }
      }
      for (const p of extraPool) {
        if (selected.length >= maxOthers) break;
        selected.push(p);
      }
    }

    return selected;
  }

  private computeDailyStandings(viewerUserId: string | null): CupDailyStandingRow[] {
    const topRows = this.sql
      .exec<{
        user_id: string;
        player_json: string;
        is_champ: number;
        rating: number;
        stage_rank: number;
        stage_label: string;
        wins: number;
        losses: number;
        best_split_ms: number | null;
      }>(
        `SELECT user_id, player_json, is_champ, rating, stage_rank, stage_label, wins, losses, best_split_ms
         FROM cup_entrants
         ORDER BY stage_rank DESC, wins DESC,
                  CASE WHEN best_split_ms IS NULL THEN 1 ELSE 0 END ASC,
                  best_split_ms ASC, rating DESC, joined_at ASC
         LIMIT 50`
      )
      .toArray();

    const toStandingRow = (
      r: (typeof topRows)[number],
      rank: number
    ): CupDailyStandingRow | null => {
      let player: CupParticipant;
      try {
        player = JSON.parse(r.player_json) as CupParticipant;
      } catch {
        return null;
      }
      return {
        rank,
        userId: r.user_id,
        username: player.username,
        avatarUrl: player.avatarUrl ?? null,
        countryCode: player.countryCode,
        rating: r.rating,
        stageLabel: r.stage_label,
        stageRank: r.stage_rank,
        wins: r.wins,
        losses: r.losses,
        bestSplitMs: r.best_split_ms,
        isChampion: r.is_champ === 1,
        isBot: false,
        isCurrentUser: Boolean(viewerUserId && r.user_id === viewerUserId),
      };
    };

    const result: CupDailyStandingRow[] = [];
    let viewerInTop = false;
    topRows.forEach((r, idx) => {
      const mapped = toStandingRow(r, idx + 1);
      if (!mapped) return;
      if (mapped.isCurrentUser) viewerInTop = true;
      result.push(mapped);
    });

    if (viewerUserId && !viewerInTop) {
      const selfRow = this.sql
        .exec<{
          user_id: string;
          player_json: string;
          joined_at: number;
          is_champ: number;
          rating: number;
          stage_rank: number;
          stage_label: string;
          wins: number;
          losses: number;
          best_split_ms: number | null;
        }>(
          `SELECT user_id, player_json, joined_at, is_champ, rating, stage_rank, stage_label, wins, losses, best_split_ms
           FROM cup_entrants WHERE user_id = ?`,
          viewerUserId
        )
        .toArray()[0];

      if (selfRow) {
        const selfSplitKey = selfRow.best_split_ms ?? 999_999_999;
        const ahead =
          this.sql
            .exec<{ c: number }>(
              `SELECT COUNT(*) AS c FROM cup_entrants
               WHERE stage_rank > ?
                  OR (stage_rank = ? AND wins > ?)
                  OR (stage_rank = ? AND wins = ? AND COALESCE(best_split_ms, 999999999) < ?)
                  OR (stage_rank = ? AND wins = ? AND COALESCE(best_split_ms, 999999999) = ? AND rating > ?)
                  OR (stage_rank = ? AND wins = ? AND COALESCE(best_split_ms, 999999999) = ? AND rating = ? AND joined_at < ?)`,
              selfRow.stage_rank,
              selfRow.stage_rank,
              selfRow.wins,
              selfRow.stage_rank,
              selfRow.wins,
              selfSplitKey,
              selfRow.stage_rank,
              selfRow.wins,
              selfSplitKey,
              selfRow.rating,
              selfRow.stage_rank,
              selfRow.wins,
              selfSplitKey,
              selfRow.rating,
              selfRow.joined_at
            )
            .toArray()[0]?.c ?? 0;
        const mappedSelf = toStandingRow(selfRow, ahead + 1);
        if (mappedSelf) result.push(mappedSelf);
      }
    }

    return result;
  }

  private getHumanEntrantCount(): number {
    return (
      this.sql.exec<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM cup_entrants`).toArray()[0]?.cnt ?? 0
    );
  }

  private buildTournamentView(
    viewerUserId: string | null,
    yesterdayChampion: CupTournamentView['yesterdayChampion'] = null
  ): CupTournamentView {
    const viewerBracket = viewerUserId ? this.getBracket(viewerUserId) : null;
    const dailyStandings = this.computeDailyStandings(viewerUserId);
    const champRow = dailyStandings.find((r) => r.isChampion) ?? null;
    const defendingChampion = champRow
      ? {
          userId: champRow.userId,
          username: champRow.username,
          avatarUrl: champRow.avatarUrl,
          countryCode: champRow.countryCode,
          bestSplitMs: champRow.bestSplitMs,
        }
      : null;

    const joined = Boolean(viewerBracket);
    const ghostPeersCount = this.getGhostContenderCount(viewerUserId);
    const bracketSize: CupBracketSize =
      viewerBracket?.bracketSize ?? computeCupBracketSizeForField(1 + ghostPeersCount);
    const groups = viewerBracket?.groups ?? [];
    const playoffMatches = viewerBracket?.playoffMatches ?? [];
    const champion = viewerBracket?.champion ?? null;
    const viewerActiveMatch =
      viewerBracket && viewerUserId ? findViewerActiveMatch(viewerBracket, viewerUserId) : null;

    const { phase, phaseLabel } = computeRealCupPhase({
      joined,
      champion,
      viewerActiveMatch,
      groups,
      playoffMatches,
      bracketSize,
    });

    const viewerEliminated = Boolean(
      joined &&
        viewerUserId &&
        !viewerActiveMatch &&
        champion?.userId !== viewerUserId &&
        (groups.some((g) => g.eliminatedUserIds.includes(viewerUserId)) ||
          playoffMatches.some(
            (m) =>
              m.status === 'finished' &&
              m.winnerUserId &&
              m.winnerUserId !== viewerUserId &&
              (m.p1?.userId === viewerUserId || m.p2?.userId === viewerUserId)
          ))
    );

    const gf = playoffMatches.find((m) => m.roundKind === 'final') ?? null;

    let entrants: CupParticipant[];
    if (viewerBracket) {
      entrants = viewerBracket.entrants;
    } else {
      const previewRows = this.sql
        .exec<{ player_json: string }>(
          `SELECT player_json FROM cup_entrants
           ORDER BY is_champ DESC, stage_rank DESC, rating DESC, joined_at ASC
           LIMIT 32`
        )
        .toArray();
      entrants = previewRows
        .map((r, idx) => {
          try {
            return { ...(JSON.parse(r.player_json) as CupParticipant), seed: idx + 1 };
          } catch {
            return null;
          }
        })
        .filter((p): p is CupParticipant => Boolean(p));
    }

    return {
      dayKey: this.dayKey,
      serverNow: Date.now(),
      phase,
      phaseLabel,
      bracketSize,
      entrants,
      groups,
      playoffMatches,
      windows: getCupWindowSchedule(this.dayKey, bracketSize),
      joined,
      canJoin: !joined,
      viewerActiveMatch,
      viewerEliminated,
      champion,
      yesterdayChampion,
      grandFinalReadyToWatch: Boolean(gf && gf.status === 'finished'),
      grandFinalMatchId: gf?.status === 'finished' ? gf.matchId : null,
      source: 'server',
      humanEntrantCount: this.getHumanEntrantCount(),
      defendingChampion,
      dailyStandings,
    };
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const dayKeyHint = url.searchParams.get('dayKey') ?? undefined;
    await this.ensureInitialized(dayKeyHint);
    const callerId = request.headers.get('X-Verified-User');

    if (url.pathname === '/summary' && request.method === 'GET') {
      const topRow = this.computeDailyStandings(null)[0] ?? null;
      return internalJson({
        dayKey: this.dayKey,
        champion: topRow
          ? {
              dayKey: this.dayKey,
              username: topRow.username,
              isBot: false,
            }
          : null,
        humanCount: this.getHumanEntrantCount(),
        bestHumanMsToday: this.bestHumanMsToday,
      });
    }

    if (url.pathname === '/state' && request.method === 'GET') {
      const existingBracket = callerId ? this.getBracket(callerId) : null;
      if (callerId && existingBracket && !existingBracket.champion) {
        const before = JSON.stringify(existingBracket);
        this.advancePlayerBracket(callerId, existingBracket);
        if (JSON.stringify(existingBracket) !== before) {
          this.saveBracket(callerId, existingBracket);
          const entrantRow = this.sql
            .exec<{ player_json: string; joined_at: number }>(
              `SELECT player_json, joined_at FROM cup_entrants WHERE user_id = ?`,
              callerId
            )
            .toArray()[0];
          if (entrantRow) {
            this.upsertEntrantStats(
              callerId,
              JSON.parse(entrantRow.player_json) as CupParticipant,
              entrantRow.joined_at,
              existingBracket
            );
          }
        }
      }
      return internalJson({
        cup: this.buildTournamentView(callerId),
        serverNow: Date.now(),
      });
    }

    if (!callerId) {
      return internalJson({ error: 'Authentication required.' }, 401);
    }

    if (url.pathname === '/join' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ player?: PlayerClaim }>(request, 4096);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const claim = parsed.data.player;
      if (!claim || claim.userId !== callerId) {
        return internalJson({ error: 'Invalid player claim.' }, 403);
      }

      const viewerPlayer = participantFromClaim(claim);
      const existingEntrant = this.sql
        .exec<{ joined_at: number }>(`SELECT joined_at FROM cup_entrants WHERE user_id = ?`, callerId)
        .toArray()[0];
      const joinedAt = existingEntrant?.joined_at ?? Date.now();
      let bracket = this.getBracket(callerId);

      if (!bracket) {
        const contendersWithGhosts = this.selectContendersForBracket(callerId);
        const built = buildInitialCupGroups({
          dayKey: this.dayKey,
          humans: [viewerPlayer, ...contendersWithGhosts],
        });
        bracket = {
          bracketSize: built.bracketSize,
          entrants: built.groups.flatMap((g) => g.participants),
          groups: built.groups,
          playoffMatches: [],
          champion: null,
          joinedAt,
        };
        this.advancePlayerBracket(callerId, bracket);
        this.saveBracket(callerId, bracket);
      }

      this.upsertEntrantStats(callerId, viewerPlayer, joinedAt, bracket);

      return internalJson({
        cup: this.buildTournamentView(callerId),
        serverNow: Date.now(),
      });
    }

    if (url.pathname === '/match/start' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ matchId?: string }>(request, 1024);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const matchId = parsed.data.matchId?.trim();
      if (!matchId) return internalJson({ error: 'matchId is required.' }, 400);

      const bracket = this.getBracket(callerId);
      if (!bracket) return internalJson({ error: 'Join the Daily Cup first.' }, 404);
      const match =
        bracket.groups.flatMap((g) => g.matches).find((m) => m.matchId === matchId) ??
        bracket.playoffMatches.find((m) => m.matchId === matchId);
      if (!match || !match.p1 || !match.p2) {
        return internalJson({ error: 'Cup match is not ready yet.' }, 404);
      }
      if (match.p1.userId !== callerId && match.p2.userId !== callerId) {
        return internalJson({ error: 'You are not a participant in this match.' }, 403);
      }
      if (match.status === 'finished' || match.playedBy.includes(callerId)) {
        return internalJson({ error: 'This Cup match has already finished.' }, 409);
      }

      // Return existing active session instead of resetting mid-series (prevents save-scumming)
      const existingSession = this.getSession(callerId, matchId);
      if (existingSession && existingSession.sessionStatus !== 'finished') {
        return internalJson(existingSession);
      }

      const role: 'p1' | 'p2' = match.p1.userId === callerId ? 'p1' : 'p2';
      const opponent = role === 'p1' ? match.p2 : match.p1;
      const oppSitting = !opponent.isBot
        ? this.getDirectSittingForMatch(opponent.userId, match.roundKind)
        : null;
      const { seriesFormat, opponentSource, opponentTargetMs, roundsData } = buildCupMatchRoundsData({
        dayKey: this.dayKey,
        match,
        opponent,
        bestHumanMsToday: this.bestHumanMsToday,
        opponentSitting: oppSitting,
      });

      const session: CupStartMatchResponse = {
        cupDayKey: this.dayKey,
        match,
        role,
        opponent,
        againstPacer: false,
        opponentSource,
        ...(opponentTargetMs !== undefined ? { opponentTargetMs } : {}),
        roundsData,
        limitMs: GAME_CONFIG.rankedRoundLimitMs,
        seriesFormat,
        sessionStatus: 'ready',
        currentRound: 1,
        playerScore: 0,
        opponentScore: 0,
        readyBy: { [callerId]: false, [opponent.userId]: false },
        botReadyAt: 0,
        roundStartAt: 0,
        roundResults: [],
        completedRounds: [],
      };
      this.saveSession(callerId, matchId, session);
      return internalJson(session);
    }

    if (url.pathname === '/match/state' && request.method === 'GET') {
      const matchId = url.searchParams.get('matchId')?.trim() ?? '';
      const session = this.getSession(callerId, matchId);
      if (!session) return internalJson({ error: 'Cup session not found.' }, 404);

      const now = Date.now();
      let changed = false;
      if (session.sessionStatus === 'round-break') {
        const readyBy = { ...(session.readyBy ?? {}) };
        if (session.botReadyAt && now >= session.botReadyAt && !readyBy[session.opponent.userId]) {
          readyBy[session.opponent.userId] = true;
          changed = true;
        }
        session.readyBy = readyBy;
        const allReady = Boolean(readyBy[callerId] && readyBy[session.opponent.userId]);
        if (allReady || (session.breakDeadlineAt && now >= session.breakDeadlineAt)) {
          session.sessionStatus = 'countdown';
          session.roundStartAt = now + LIVE_MATCH_CONFIG.readyCountdownMs;
          changed = true;
        }
      } else if (
        session.sessionStatus === 'countdown' &&
        session.roundStartAt &&
        now >= session.roundStartAt
      ) {
        session.sessionStatus = 'racing';
        changed = true;
      }
      if (changed) this.saveSession(callerId, matchId, session);
      return internalJson({ session, serverNow: now });
    }

    if (url.pathname === '/match/ready' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ matchId?: string }>(request, 1024);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const matchId = parsed.data.matchId?.trim() ?? '';
      const session = this.getSession(callerId, matchId);
      if (!session) return internalJson({ error: 'Cup session not found.' }, 404);

      const now = Date.now();
      const readyBy = { ...(session.readyBy ?? {}) };
      readyBy[callerId] = true;
      if (session.botReadyAt && now >= session.botReadyAt) {
        readyBy[session.opponent.userId] = true;
      }
      session.readyBy = readyBy;
      const allReady = Boolean(readyBy[callerId] && readyBy[session.opponent.userId]);
      if (allReady || (session.breakDeadlineAt && now >= session.breakDeadlineAt)) {
        session.sessionStatus = 'countdown';
        session.roundStartAt = now + LIVE_MATCH_CONFIG.readyCountdownMs;
      }
      this.saveSession(callerId, matchId, session);
      return internalJson({ session, serverNow: now });
    }

    if (url.pathname === '/match/start-round' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ matchId?: string; round?: number }>(request, 1024);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const matchId = parsed.data.matchId?.trim() ?? '';
      const round = Number(parsed.data.round ?? 1);
      const session = this.getSession(callerId, matchId);
      if (!session) return internalJson({ error: 'Cup session not found.' }, 404);

      const now = Date.now();
      const expectedRound = session.currentRound ?? 1;
      if (!Number.isInteger(round) || round !== expectedRound) {
        return internalJson({ error: `Expected round ${expectedRound}.` }, 409);
      }
      if (session.sessionStatus === 'finished') {
        return internalJson({ error: 'Cup match already finished.' }, 409);
      }
      // Do not allow resetting roundStartAt once countdown/racing has begun for this round
      if (
        (session.sessionStatus === 'racing' || session.sessionStatus === 'countdown') &&
        session.roundStartAt &&
        session.roundStartAt > 0
      ) {
        return internalJson({ session, serverNow: now });
      }

      session.currentRound = expectedRound;
      session.sessionStatus = 'countdown';
      session.roundStartAt =
        now + (expectedRound > 1 ? LIVE_MATCH_CONFIG.readyCountdownMs : LIVE_MATCH_CONFIG.countdownMs);
      this.saveSession(callerId, matchId, session);
      return internalJson({ session, serverNow: now });
    }

    if (url.pathname === '/match/finish-round' && request.method === 'POST') {
      const parsed = await readBoundedJson<{
        matchId?: string;
        round?: number;
        keyLog?: KeyLogEntry[];
        falseStarted?: boolean;
        timedOut?: boolean;
        practiceGuideUsed?: boolean;
        inputMode?: 'keyboard' | 'pointer' | 'mixed';
        inputIntegrity?: unknown;
      }>(request, 32768);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);

      const matchId = parsed.data.matchId?.trim() ?? '';
      const round = Number(parsed.data.round ?? 1);
      const session = this.getSession(callerId, matchId);
      const bracket = this.getBracket(callerId);
      const existingBracketMatch = bracket
        ? (bracket.groups.flatMap((g) => g.matches).find((m) => m.matchId === matchId) ??
            bracket.playoffMatches.find((m) => m.matchId === matchId) ??
            null)
        : null;

      if (
        !session &&
        bracket &&
        existingBracketMatch?.status === 'finished' &&
        existingBracketMatch.playedBy.includes(callerId)
      ) {
        const cupView = this.buildTournamentView(callerId);
        const myScore = existingBracketMatch.scores[callerId] ?? 0;
        const opp =
          existingBracketMatch.p1?.userId === callerId
            ? existingBracketMatch.p2!
            : existingBracketMatch.p1!;
        const oppScore = existingBracketMatch.scores[opp.userId] ?? 0;
        return internalJson({
          finished: true,
          session: {
            cupDayKey: this.dayKey,
            match: existingBracketMatch,
            role: existingBracketMatch.p1?.userId === callerId ? 'p1' : 'p2',
            opponent: opp,
            againstPacer: false,
            roundsData: [],
            limitMs: existingBracketMatch.limitMs,
            seriesFormat: existingBracketMatch.seriesFormat,
            sessionStatus: 'finished',
            playerScore: myScore,
            opponentScore: oppScore,
            roundResults: existingBracketMatch.rounds.map((rr) => {
              const pSelf = rr.p1.userId === callerId ? rr.p1 : rr.p2;
              const pOpp = rr.p1.userId === callerId ? rr.p2 : rr.p1;
              return {
                roundNumber: rr.roundNumber,
                playerTimeMs: pSelf.timeMs,
                ghostTimeMs: pOpp.completed ? pOpp.timeMs : null,
                ghostCompleted: pOpp.completed,
                won: rr.winnerUserId === callerId,
                playerAccuracyPct: pSelf.accuracyPct,
                playerCursor: pSelf.cursor,
                oppCursor: pOpp.cursor,
              };
            }),
          },
          finishResponse: {
            cup: cupView,
            match: existingBracketMatch,
            playedFirst: false,
            seriesWon: existingBracketMatch.winnerUserId === callerId,
            isChampion: cupView.champion?.userId === callerId,
            botTookCup: Boolean(cupView.champion?.isBot),
          },
          serverNow: Date.now(),
        });
      }
      if (!session || !bracket) {
        return internalJson({ error: 'Cup match session not found.' }, 404);
      }

      const alreadySubmittedRound = (session.completedRounds ?? []).some(
        (r) => r.roundNumber === round
      );
      if (session.sessionStatus === 'finished' || alreadySubmittedRound) {
        const cupView = this.buildTournamentView(callerId);
        const pScoreNow = session.playerScore ?? 0;
        const oScoreNow = session.opponentScore ?? 0;
        return internalJson({
          finished: session.sessionStatus === 'finished',
          session,
          ...(session.sessionStatus === 'finished' && existingBracketMatch
            ? {
                finishResponse: {
                  cup: cupView,
                  match: existingBracketMatch,
                  playedFirst: false,
                  seriesWon: pScoreNow > oScoreNow,
                  isChampion: cupView.champion?.userId === callerId,
                  botTookCup: Boolean(cupView.champion?.isBot),
                },
              }
            : {}),
          serverNow: Date.now(),
        });
      }

      const expectedRound = session.currentRound ?? 1;
      if (!Number.isInteger(round) || round !== expectedRound) {
        return internalJson({ error: `Expected round ${expectedRound}.` }, 409);
      }

      const roundData =
        session.roundsData.find((r) => r.roundNumber === round) ?? session.roundsData[0]!;
      const now = Date.now();
      if (!session.roundStartAt || session.roundStartAt <= 0 || now < session.roundStartAt) {
        return internalJson({ error: 'Round has not started yet.' }, 409);
      }

      const keyLog = Array.isArray(parsed.data.keyLog) ? parsed.data.keyLog : [];
      const falseStarted = Boolean(parsed.data.falseStarted);
      const timedOut = Boolean(parsed.data.timedOut);
      const practiceGuideUsed = Boolean(parsed.data.practiceGuideUsed);

      const startedAtMs = session.roundStartAt;

      const cleanIntegrity = sanitizeInputIntegrity(parsed.data.inputIntegrity);
      const val = validateKeyLog({
        keyLog,
        expectedLength: roundData.sequence.length,
        startedAtMs,
        serverNowMs: now,
        falseStarted,
        ...(parsed.data.inputMode ? { inputMode: parsed.data.inputMode } : {}),
        allowIncomplete: true,
        wallClockToleranceMs: 2500,
        maxWallClockLagMs: Math.max(45_000, (session.limitMs || 30_000) + 15_000),
        ...(cleanIntegrity ? { inputIntegrity: cleanIntegrity } : {}),
        strictBotHeuristics: true,
      });

      const playerTimeMs =
        !practiceGuideUsed &&
        val.valid &&
        val.completed &&
        val.timeMs !== null &&
        !val.flaggedUnverified
          ? val.timeMs
          : null;
      const reachedIndex = val.valid && !val.flaggedUnverified ? val.reachedIndex : 0;
      const mistakes = val.valid ? val.mistakesInLog : 0;
      const accuracyPct = val.valid ? val.accuracyPct : 0;
      const offsetsMs = val.valid && !val.flaggedUnverified ? extractOffsetsFromKeyLog(keyLog) : [];

      this.maybeUpdateBestHumanMs(playerTimeMs);

      const ghostCompleted = roundData.ghost.completed !== false;
      const ghostTimeMs = ghostCompleted ? roundData.ghost.totalMs : null;
      const ghostCursor = ghostCompleted
        ? roundData.sequence.length
        : Math.min(
            roundData.sequence.length,
            roundData.ghost.cursor ?? roundData.ghost.offsetsMs.length
          );
      const p1Participant = session.match.p1!;
      const p2Participant = session.match.p2!;
      const selfLog: CupRoundPlayerLog = {
        userId: callerId,
        timeMs: playerTimeMs,
        completed: playerTimeMs !== null,
        cursor: reachedIndex,
        mistakes,
        accuracyPct,
        offsetsMs,
      };
      const oppLog: CupRoundPlayerLog = {
        userId: session.opponent.userId,
        timeMs: ghostTimeMs,
        completed: ghostCompleted,
        cursor: ghostCursor,
        mistakes: roundData.ghost.mistakes ?? 0,
        accuracyPct: roundData.ghost.accuracyPct ?? 100,
        offsetsMs: roundData.ghost.offsetsMs,
      };

      const roundWinnerId = resolveCupRoundWinner(
        p1Participant,
        p2Participant,
        session.role === 'p1' ? selfLog : oppLog,
        session.role === 'p2' ? selfLog : oppLog
      );
      const won = roundWinnerId === callerId;

      const rSummary: CupRoundResultSummary = {
        roundNumber: round,
        playerTimeMs,
        ghostTimeMs,
        ghostCompleted,
        won,
        playerAccuracyPct: accuracyPct,
        playerCursor: reachedIndex,
        oppCursor: ghostCursor,
      };
      session.roundResults = [...(session.roundResults ?? []), rSummary];
      session.completedRounds = [
        ...(session.completedRounds ?? []),
        {
          roundNumber: round,
          keyLog,
          falseStarted,
          timedOut,
        },
      ];
      if (won) session.playerScore = (session.playerScore ?? 0) + 1;
      else session.opponentScore = (session.opponentScore ?? 0) + 1;

      const needed = getCupWinsNeeded(session.seriesFormat);
      const pScore = session.playerScore ?? 0;
      const oScore = session.opponentScore ?? 0;
      const finished =
        pScore >= needed || oScore >= needed || round >= session.seriesFormat;

      if (!finished) {
        session.sessionStatus = 'round-break';
        session.currentRound = round + 1;
        session.breakDeadlineAt = now + LIVE_MATCH_CONFIG.interRoundBreakMs;
        session.roundStartAt = 0;
        session.readyBy = {
          [callerId]: false,
          [session.opponent.userId]: false,
        };
        session.botReadyAt = now + pickBotReadyDelayMs();
        this.saveSession(callerId, matchId, session);
        return internalJson({ finished: false, session, serverNow: now });
      }

      session.sessionStatus = 'finished';
      const matchWon = pScore > oScore;
      const replayRounds: CupMatchRoundReplay[] = (session.roundResults ?? []).map((rr, idx) => {
        const rd = session.roundsData[idx] ?? roundData;
        const completedRec = session.completedRounds?.[idx];
        const extractedOffsets = completedRec?.keyLog
          ? extractOffsetsFromKeyLog(completedRec.keyLog)
          : [];
        const selfCursor =
          rr.playerTimeMs !== null
            ? rd.sequence.length
            : Math.min(rd.sequence.length, extractedOffsets.length);
        const selfMistakes = completedRec?.keyLog
          ? Math.max(0, completedRec.keyLog.length - selfCursor)
          : 0;
        const wId = rr.won ? callerId : session.opponent.userId;
        const pSelf: CupRoundPlayerLog = {
          userId: callerId,
          timeMs: rr.playerTimeMs,
          completed: rr.playerTimeMs !== null,
          cursor: selfCursor,
          mistakes: selfMistakes,
          accuracyPct: rr.playerAccuracyPct,
          offsetsMs: extractedOffsets,
        };
        const rdGhostCompleted = rd.ghost.completed !== false;
        const rdGhostCursor = rdGhostCompleted
          ? rd.sequence.length
          : Math.min(rd.sequence.length, rd.ghost.cursor ?? rd.ghost.offsetsMs.length);
        const pOpp: CupRoundPlayerLog = {
          userId: session.opponent.userId,
          timeMs: rdGhostCompleted ? (rr.ghostTimeMs ?? rd.ghost.totalMs) : null,
          completed: rdGhostCompleted,
          cursor: rdGhostCursor,
          mistakes: rd.ghost.mistakes ?? 0,
          accuracyPct: rd.ghost.accuracyPct ?? 100,
          offsetsMs: rd.ghost.offsetsMs,
        };
        return {
          roundNumber: rr.roundNumber,
          sequence: rd.sequence,
          winnerUserId: wId,
          p1: session.role === 'p1' ? pSelf : pOpp,
          p2: session.role === 'p2' ? pSelf : pOpp,
        };
      });

      const updatedMatch: CupMatch = {
        ...session.match,
        status: 'finished',
        winnerUserId: matchWon ? callerId : session.opponent.userId,
        scores: {
          [session.match.p1!.userId]: session.role === 'p1' ? pScore : oScore,
          [session.match.p2!.userId]: session.role === 'p2' ? pScore : oScore,
        },
        playedBy: [callerId, session.opponent.userId],
        rounds: replayRounds,
        canWatch: true,
      };

      const sittingRecord: CupSittingRecord = {
        userId: callerId,
        submittedAt: now,
        rounds: replayRounds.map((rr, idx) => {
          const myLog = rr.p1.userId === callerId ? rr.p1 : rr.p2;
          return {
            roundNumber: rr.roundNumber,
            timeMs: myLog.timeMs,
            completed: myLog.completed,
            cursor: myLog.cursor,
            mistakes: myLog.mistakes,
            accuracyPct: myLog.accuracyPct,
            offsetsMs: myLog.offsetsMs,
            keyLog: session.completedRounds?.[idx]?.keyLog ?? [],
          };
        }),
      };

      let matchBestSplitMs: number | null = null;
      for (const r of sittingRecord.rounds) {
        if (r.completed && r.timeMs !== null && r.timeMs > 0) {
          if (matchBestSplitMs === null || r.timeMs < matchBestSplitMs) {
            matchBestSplitMs = r.timeMs;
          }
        }
      }

      for (const grp of bracket.groups) {
        const gIdx = grp.matches.findIndex((m) => m.matchId === updatedMatch.matchId);
        if (gIdx >= 0) grp.matches[gIdx] = updatedMatch;
      }
      const pIdx = bracket.playoffMatches.findIndex((m) => m.matchId === updatedMatch.matchId);
      if (pIdx >= 0) bracket.playoffMatches[pIdx] = updatedMatch;

      const entrantRow = this.sql
        .exec<{ player_json: string; joined_at: number; is_champ: number }>(
          `SELECT player_json, joined_at, is_champ FROM cup_entrants WHERE user_id = ?`,
          callerId
        )
        .toArray()[0];
      const wasAlreadyChamp = entrantRow?.is_champ === 1;
      const selfParticipant =
        session.role === 'p1' ? session.match.p1! : session.match.p2!;
      const entrantPlayer = entrantRow
        ? (JSON.parse(entrantRow.player_json) as CupParticipant)
        : selfParticipant;

      this.ctx.storage.transactionSync(() => {
        this.saveContenderSitting(callerId, updatedMatch.roundKind, sittingRecord);
        this.advancePlayerBracket(callerId, bracket);
        this.saveBracket(callerId, bracket);
        this.deleteSession(callerId, matchId);
        this.upsertEntrantStats(
          callerId,
          entrantPlayer,
          entrantRow?.joined_at ?? bracket.joinedAt,
          bracket,
          matchBestSplitMs
        );
      });

      const cupView = this.buildTournamentView(callerId);
      const isNewChampion = !wasAlreadyChamp && cupView.champion?.userId === callerId;
      if (isNewChampion && this.env.DB) {
        await incrementCupWinD1(this.env.DB, {
          userId: callerId,
          username: entrantPlayer.username,
          countryCode: entrantPlayer.countryCode,
        }).catch(() => undefined);
      }

      return internalJson({
        finished: true,
        session,
        finishResponse: {
          cup: cupView,
          match: updatedMatch,
          playedFirst: false,
          seriesWon: matchWon,
          isChampion: cupView.champion?.userId === callerId,
          botTookCup: Boolean(cupView.champion?.isBot),
        },
        serverNow: now,
      });
    }

    if (url.pathname === '/match/abandon' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ matchId?: string }>(request, 1024);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const matchId = parsed.data.matchId?.trim();
      const session = matchId ? this.getSession(callerId, matchId) : null;
      const hasStartedMatch = Boolean(
        session &&
          session.sessionStatus !== 'finished' &&
          (session.sessionStatus === 'racing' ||
            session.sessionStatus === 'countdown' ||
            session.sessionStatus === 'round-break' ||
            (session.completedRounds?.length ?? 0) > 0)
      );

      if (session && matchId && hasStartedMatch) {
        const bracket = this.getBracket(callerId);
        if (bracket) {
          const needed = getCupWinsNeeded(session.seriesFormat);
          const pScore = session.playerScore ?? 0;
          const forfeitMatch: CupMatch = {
            ...session.match,
            status: 'finished',
            winnerUserId: session.opponent.userId,
            scores: {
              [session.match.p1!.userId]: session.role === 'p1' ? pScore : needed,
              [session.match.p2!.userId]: session.role === 'p2' ? pScore : needed,
            },
            playedBy: [callerId, session.opponent.userId],
            rounds: session.match.rounds ?? [],
            canWatch: false,
          };
          for (const grp of bracket.groups) {
            const gIdx = grp.matches.findIndex((m) => m.matchId === matchId);
            if (gIdx >= 0) grp.matches[gIdx] = forfeitMatch;
          }
          const pIdx = bracket.playoffMatches.findIndex((m) => m.matchId === matchId);
          if (pIdx >= 0) bracket.playoffMatches[pIdx] = forfeitMatch;

          const entrantRow = this.sql
            .exec<{ player_json: string; joined_at: number }>(
              `SELECT player_json, joined_at FROM cup_entrants WHERE user_id = ?`,
              callerId
            )
            .toArray()[0];
          const selfParticipant =
            session.role === 'p1' ? session.match.p1! : session.match.p2!;
          this.ctx.storage.transactionSync(() => {
            this.advancePlayerBracket(callerId, bracket);
            this.saveBracket(callerId, bracket);
            this.deleteSession(callerId, matchId);
            this.upsertEntrantStats(
              callerId,
              entrantRow ? (JSON.parse(entrantRow.player_json) as CupParticipant) : selfParticipant,
              entrantRow?.joined_at ?? bracket.joinedAt,
              bracket
            );
          });
          return internalJson({ ok: true, forfeited: true, cup: this.buildTournamentView(callerId) });
        }
      }

      this.deleteSession(callerId, matchId || undefined);
      return internalJson({ ok: true, forfeited: false });
    }

    if (url.pathname === '/watch' && request.method === 'GET') {
      const matchId = url.searchParams.get('matchId')?.trim() ?? '';
      const selfBracket = this.getBracket(callerId);
      const findInBracket = (b: PlayerCupBracketState): CupMatch | undefined =>
        b.playoffMatches.find((m) => m.matchId === matchId) ??
        b.groups.flatMap((g) => g.matches).find((m) => m.matchId === matchId);

      if (selfBracket) {
        const hit = findInBracket(selfBracket);
        if (hit) {
          return internalJson({
            ok: true,
            match: hit,
            champion: selfBracket.champion,
            serverNow: Date.now(),
          });
        }
      }

      const safeNeedle = matchId.replace(/[%_\\]/g, '').slice(0, 64);
      const fallbackRows = safeNeedle
        ? this.sql
            .exec<{ bracket_json: string }>(
              `SELECT bracket_json FROM cup_brackets WHERE bracket_json LIKE ? LIMIT 16`,
              `%"matchId":"${safeNeedle}"%`
            )
            .toArray()
        : [];
      for (const row of fallbackRows) {
        try {
          const candidate = JSON.parse(row.bracket_json) as PlayerCupBracketState;
          const hit = findInBracket(candidate);
          if (hit) {
            return internalJson({
              ok: true,
              match: hit,
              champion: candidate.champion,
              serverNow: Date.now(),
            });
          }
        } catch {
          // ignore malformed bracket row
        }
      }
      return internalJson({ error: 'Match not found.' }, 404);
    }

    return internalJson({ error: 'Cup route not found.' }, 404);
  }
}
