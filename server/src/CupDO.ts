import { DurableObject } from 'cloudflare:workers';
import { getUtcDayKey } from '../../src/shared/calendar';
import { GAME_CONFIG, LIVE_MATCH_CONFIG } from '../../src/shared/config';
import {
  buildBotCupSitting,
  buildCupMatchRoundsData,
  buildInitialCupGroups,
  computeRealCupPhase,
  createPlayoffScaffold,
  DEFAULT_INITIAL_CUP_BRACKET_SIZE,
  getCupParticipantTournamentStats,
  getCupWindowSchedule,
  getCupWinsNeeded,
  resolveCupRoundWinner,
  resolveCupSeriesMatch,
  resolveGslGroupStep,
  resolvePlayoffBracketStep,
} from '../../src/shared/cup';
import { extractOffsetsFromKeyLog } from '../../src/shared/ghosts';
import { pickBotReadyDelayMs } from '../../src/shared/readyStateMachine';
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
import { validateKeyLog } from '../../src/shared/validation';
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

type CupDayStorage = {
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

export class CupDO extends DurableObject<Env> {
  private loaded = false;
  private dayState: CupDayStorage | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async ensureLoaded(dayKeyHint?: string): Promise<CupDayStorage> {
    if (this.loaded && this.dayState) {
      if (dayKeyHint && !this.dayState.dayKey) {
        this.dayState.dayKey = dayKeyHint;
      }
      return this.dayState;
    }
    const stored = await this.ctx.storage.get<CupDayStorage>('cup_day');
    if (stored) {
      this.dayState = stored;
      this.loaded = true;
      return stored;
    }
    const fresh: CupDayStorage = {
      dayKey: dayKeyHint ?? getUtcDayKey(),
      entrants: {},
      contenderSittings: {},
      bracketsByUser: {},
      activeSessions: {},
      bestHumanMsToday: null,
    };
    this.dayState = fresh;
    this.loaded = true;
    await this.ctx.storage.put('cup_day', fresh);
    return fresh;
  }

  private async persist(): Promise<void> {
    if (!this.dayState) return;
    await this.ctx.storage.put('cup_day', this.dayState);
  }

  private getContenderSittingForMatch(
    day: CupDayStorage,
    userId: string,
    roundKind: CupRoundKind
  ): CupSittingRecord | null {
    const rec = day.contenderSittings[userId];
    if (!rec) return null;
    return rec.byRound[roundKind] ?? rec.latest ?? null;
  }

  private resolveOffViewerMatchIfReady(
    day: CupDayStorage,
    match: CupMatch,
    viewerUserId: string,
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
            matchId: `${day.dayKey}:${match.matchId}`,
            roundKind: match.roundKind,
            seriesFormat: match.seriesFormat,
            bestHumanMsToday: day.bestHumanMsToday,
            limitMs: match.limitMs,
          });
        }
        return sittingsScratch[key]!;
      }
      return this.getContenderSittingForMatch(day, p.userId, match.roundKind);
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

  private advancePlayerBracket(
    day: CupDayStorage,
    viewerUserId: string,
    bracket: PlayerCupBracketState
  ): void {
    const sittingsScratch: Record<string, CupSittingRecord> = {};

    for (const grp of bracket.groups) {
      // Pass 1: resolve opening off-viewer matches & propagate GSL
      for (let i = 0; i < grp.matches.length; i++) {
        grp.matches[i] = this.resolveOffViewerMatchIfReady(
          day,
          grp.matches[i]!,
          viewerUserId,
          sittingsScratch
        );
      }
      const step1 = resolveGslGroupStep({
        group: grp,
        forceCloseForfeits: false,
        bestHumanMsToday: day.bestHumanMsToday,
        sittings: sittingsScratch,
      });
      Object.assign(grp, step1);

      // Pass 2: resolve newly populated M3/M4/M5 off-viewer matches & re-step GSL
      for (let i = 0; i < grp.matches.length; i++) {
        grp.matches[i] = this.resolveOffViewerMatchIfReady(
          day,
          grp.matches[i]!,
          viewerUserId,
          sittingsScratch
        );
      }
      const step2 = resolveGslGroupStep({
        group: grp,
        forceCloseForfeits: false,
        bestHumanMsToday: day.bestHumanMsToday,
        sittings: sittingsScratch,
      });
      Object.assign(grp, step2);

      // Pass 3: decider match check after M3/M4 resolved
      for (let i = 0; i < grp.matches.length; i++) {
        grp.matches[i] = this.resolveOffViewerMatchIfReady(
          day,
          grp.matches[i]!,
          viewerUserId,
          sittingsScratch
        );
      }
      const step3 = resolveGslGroupStep({
        group: grp,
        forceCloseForfeits: false,
        bestHumanMsToday: day.bestHumanMsToday,
        sittings: sittingsScratch,
      });
      Object.assign(grp, step3);
    }

    const allGroupsDone =
      bracket.groups.length > 0 &&
      bracket.groups.every((g) => Boolean(g.firstSeedUserId && g.secondSeedUserId));

    if (allGroupsDone && bracket.playoffMatches.length === 0) {
      bracket.playoffMatches = createPlayoffScaffold(day.dayKey, bracket.bracketSize);
    }

    if (bracket.playoffMatches.length > 0) {
      for (let pass = 0; pass < 4; pass++) {
        const pfStep = resolvePlayoffBracketStep({
          groups: bracket.groups,
          playoffMatches: bracket.playoffMatches,
          bracketSize: bracket.bracketSize,
          nowMs: Date.now(),
          bestHumanMsToday: day.bestHumanMsToday,
          sittings: sittingsScratch,
          forceCloseForfeits: false,
        });
        bracket.playoffMatches = pfStep.playoffMatches.map((m) =>
          this.resolveOffViewerMatchIfReady(day, m, viewerUserId, sittingsScratch)
        );
      }
      const finalStep = resolvePlayoffBracketStep({
        groups: bracket.groups,
        playoffMatches: bracket.playoffMatches,
        bracketSize: bracket.bracketSize,
        nowMs: Date.now(),
        bestHumanMsToday: day.bestHumanMsToday,
        sittings: sittingsScratch,
        forceCloseForfeits: false,
      });
      bracket.playoffMatches = finalStep.playoffMatches;
      if (finalStep.champion) {
        bracket.champion = finalStep.champion;
      }
    }
  }

  private computeDailyStandings(
    day: CupDayStorage,
    viewerUserId: string | null
  ): CupDailyStandingRow[] {
    const rows: CupDailyStandingRow[] = [];
    for (const [uid, rec] of Object.entries(day.entrants)) {
      const bracket = day.bracketsByUser[uid];
      const stats = bracket
        ? getCupParticipantTournamentStats(
            {
              champion: bracket.champion,
              groups: bracket.groups,
              playoffMatches: bracket.playoffMatches,
            },
            uid
          )
        : { stageRank: 0, stageLabel: 'Entered', wins: 0, losses: 0, bestSplitMs: null };

      // Check sittings for bestSplitMs if bracket hasn't recorded one
      let bestSplitMs = stats.bestSplitMs;
      const sitting = day.contenderSittings[uid]?.latest;
      if (sitting) {
        for (const r of sitting.rounds) {
          if (r.completed && typeof r.timeMs === 'number' && r.timeMs > 0) {
            if (bestSplitMs === null || r.timeMs < bestSplitMs) {
              bestSplitMs = r.timeMs;
            }
          }
        }
      }

      rows.push({
        rank: 1,
        userId: uid,
        username: rec.player.username,
        avatarUrl: rec.player.avatarUrl ?? null,
        countryCode: rec.player.countryCode,
        rating: rec.player.rating,
        stageLabel: stats.stageLabel,
        stageRank: stats.stageRank,
        wins: stats.wins,
        losses: stats.losses,
        bestSplitMs,
        isChampion: Boolean(bracket?.champion?.userId === uid),
        isBot: false,
        isCurrentUser: Boolean(viewerUserId && uid === viewerUserId),
      });
    }

    rows.sort((a, b) => {
      if (b.stageRank !== a.stageRank) return b.stageRank - a.stageRank;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (a.bestSplitMs !== null && b.bestSplitMs !== null) {
        return a.bestSplitMs - b.bestSplitMs;
      }
      if (a.bestSplitMs !== null) return -1;
      if (b.bestSplitMs !== null) return 1;
      return b.rating - a.rating;
    });

    return rows.map((row, idx) => ({ ...row, rank: idx + 1 }));
  }

  private buildTournamentView(
    day: CupDayStorage,
    viewerUserId: string | null,
    yesterdayChampion: CupTournamentView['yesterdayChampion'] = null
  ): CupTournamentView {
    const viewerBracket = viewerUserId ? day.bracketsByUser[viewerUserId] ?? null : null;
    const dailyStandings = this.computeDailyStandings(day, viewerUserId);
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
    const bracketSize: CupBracketSize =
      viewerBracket?.bracketSize ?? DEFAULT_INITIAL_CUP_BRACKET_SIZE;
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

    const entrants: CupParticipant[] = viewerBracket
      ? viewerBracket.entrants
      : Object.values(day.entrants)
          .sort((a, b) => a.joinedAt - b.joinedAt)
          .map((e, idx) => ({ ...e.player, seed: idx + 1 }));

    return {
      dayKey: day.dayKey,
      serverNow: Date.now(),
      phase,
      phaseLabel,
      bracketSize,
      entrants,
      groups,
      playoffMatches,
      windows: getCupWindowSchedule(day.dayKey, bracketSize),
      joined,
      canJoin: !joined,
      viewerActiveMatch,
      viewerEliminated,
      champion,
      yesterdayChampion,
      grandFinalReadyToWatch: Boolean(gf && gf.status === 'finished'),
      grandFinalMatchId: gf?.status === 'finished' ? gf.matchId : null,
      source: 'server',
      humanEntrantCount: Object.keys(day.entrants).length,
      defendingChampion,
      dailyStandings,
    };
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const dayKeyHint = url.searchParams.get('dayKey') ?? undefined;
    const day = await this.ensureLoaded(dayKeyHint);
    const callerId = request.headers.get('X-Verified-User');

    if (url.pathname === '/summary' && request.method === 'GET') {
      const standings = this.computeDailyStandings(day, null);
      const champRow = standings.find((r) => r.isChampion) ?? standings[0] ?? null;
      return internalJson({
        dayKey: day.dayKey,
        champion: champRow
          ? {
              dayKey: day.dayKey,
              username: champRow.username,
              isBot: false,
            }
          : null,
        humanCount: Object.keys(day.entrants).length,
        bestHumanMsToday: day.bestHumanMsToday,
      });
    }

    if (url.pathname === '/state' && request.method === 'GET') {
      const existingBracket = callerId ? day.bracketsByUser[callerId] ?? null : null;
      if (callerId && existingBracket && !existingBracket.champion) {
        const before = JSON.stringify(existingBracket);
        this.advancePlayerBracket(day, callerId, existingBracket);
        if (JSON.stringify(existingBracket) !== before) {
          await this.persist();
        }
      }
      return internalJson({
        cup: this.buildTournamentView(day, callerId),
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
      if (!day.entrants[callerId]) {
        day.entrants[callerId] = {
          player: viewerPlayer,
          joinedAt: Date.now(),
        };
      } else {
        day.entrants[callerId]!.player = viewerPlayer;
      }

      if (!day.bracketsByUser[callerId]) {
        // Select up to 7 real human contenders who have already recorded at least 1 sitting today
        const contendersWithGhosts = Object.entries(day.entrants)
          .filter(([uid]) => uid !== callerId && Boolean(day.contenderSittings[uid]?.latest))
          .sort((a, b) => {
            const aChamp = day.bracketsByUser[a[0]]?.champion?.userId === a[0] ? 1 : 0;
            const bChamp = day.bracketsByUser[b[0]]?.champion?.userId === b[0] ? 1 : 0;
            if (bChamp !== aChamp) return bChamp - aChamp;
            return b[1].player.rating - a[1].player.rating;
          })
          .slice(0, 7)
          .map(([, rec]) => rec.player);

        const built = buildInitialCupGroups({
          dayKey: day.dayKey,
          humans: [viewerPlayer, ...contendersWithGhosts],
        });
        const bracket: PlayerCupBracketState = {
          bracketSize: built.bracketSize,
          entrants: built.groups.flatMap((g) => g.participants),
          groups: built.groups,
          playoffMatches: [],
          champion: null,
          joinedAt: Date.now(),
        };
        this.advancePlayerBracket(day, callerId, bracket);
        day.bracketsByUser[callerId] = bracket;
        await this.persist();
      }

      return internalJson({
        cup: this.buildTournamentView(day, callerId),
        serverNow: Date.now(),
      });
    }

    if (url.pathname === '/match/start' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ matchId?: string }>(request, 1024);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const matchId = parsed.data.matchId?.trim();
      if (!matchId) return internalJson({ error: 'matchId is required.' }, 400);

      const bracket = day.bracketsByUser[callerId];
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

      const role: 'p1' | 'p2' = match.p1.userId === callerId ? 'p1' : 'p2';
      const opponent = role === 'p1' ? match.p2 : match.p1;
      const oppSitting = !opponent.isBot
        ? this.getContenderSittingForMatch(day, opponent.userId, match.roundKind)
        : null;
      const { seriesFormat, opponentSource, opponentTargetMs, roundsData } = buildCupMatchRoundsData({
        dayKey: day.dayKey,
        match,
        opponent,
        bestHumanMsToday: day.bestHumanMsToday,
        opponentSitting: oppSitting,
      });

      const session: CupStartMatchResponse = {
        cupDayKey: day.dayKey,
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
      day.activeSessions[`${callerId}:${matchId}`] = session;
      await this.persist();
      return internalJson(session);
    }

    if (url.pathname === '/match/state' && request.method === 'GET') {
      const matchId = url.searchParams.get('matchId')?.trim() ?? '';
      const session = day.activeSessions[`${callerId}:${matchId}`];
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
      if (changed) await this.persist();
      return internalJson({ session, serverNow: now });
    }

    if (url.pathname === '/match/ready' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ matchId?: string }>(request, 1024);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const matchId = parsed.data.matchId?.trim() ?? '';
      const session = day.activeSessions[`${callerId}:${matchId}`];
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
      await this.persist();
      return internalJson({ session, serverNow: now });
    }

    if (url.pathname === '/match/start-round' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ matchId?: string; round?: number }>(request, 1024);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const matchId = parsed.data.matchId?.trim() ?? '';
      const round = Number(parsed.data.round ?? 1);
      const session = day.activeSessions[`${callerId}:${matchId}`];
      if (!session) return internalJson({ error: 'Cup session not found.' }, 404);

      const now = Date.now();
      session.currentRound = round;
      session.sessionStatus = 'countdown';
      session.roundStartAt =
        now + (round > 1 ? LIVE_MATCH_CONFIG.readyCountdownMs : LIVE_MATCH_CONFIG.countdownMs);
      await this.persist();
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
      }>(request, 32768);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);

      const matchId = parsed.data.matchId?.trim() ?? '';
      const round = Number(parsed.data.round ?? 1);
      const session = day.activeSessions[`${callerId}:${matchId}`];
      const bracket = day.bracketsByUser[callerId];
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
        const cupView = this.buildTournamentView(day, callerId);
        const myScore = existingBracketMatch.scores[callerId] ?? 0;
        const opp =
          existingBracketMatch.p1?.userId === callerId
            ? existingBracketMatch.p2!
            : existingBracketMatch.p1!;
        const oppScore = existingBracketMatch.scores[opp.userId] ?? 0;
        return internalJson({
          finished: true,
          session: {
            cupDayKey: day.dayKey,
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
        const cupView = this.buildTournamentView(day, callerId);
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

      const roundData =
        session.roundsData.find((r) => r.roundNumber === round) ?? session.roundsData[0]!;
      const now = Date.now();
      const keyLog = Array.isArray(parsed.data.keyLog) ? parsed.data.keyLog : [];
      const falseStarted = Boolean(parsed.data.falseStarted);
      const timedOut = Boolean(parsed.data.timedOut);

      const startedAtMs =
        session.roundStartAt && session.roundStartAt > 0 && session.roundStartAt <= now
          ? session.roundStartAt
          : Math.max(0, now - 60_000);

      const val = validateKeyLog({
        keyLog,
        expectedLength: roundData.sequence.length,
        startedAtMs,
        serverNowMs: now,
        falseStarted,
        allowIncomplete: true,
        wallClockToleranceMs: 2500,
      });

      const playerTimeMs =
        val.valid && val.completed && val.timeMs !== null && !val.flaggedUnverified
          ? val.timeMs
          : null;
      const reachedIndex = val.valid ? val.reachedIndex : 0;
      const mistakes = val.valid ? val.mistakesInLog : keyLog.filter((k) => !k[2]).length;
      const accuracyPct = val.valid ? val.accuracyPct : 100;
      const offsetsMs = val.valid ? extractOffsetsFromKeyLog(keyLog) : [];

      if (playerTimeMs !== null) {
        if (day.bestHumanMsToday === null || playerTimeMs < day.bestHumanMsToday) {
          day.bestHumanMsToday = playerTimeMs;
        }
      }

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
        await this.persist();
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

      // Save viewer's authentic Cup sitting into shared contenderSittings so later entrants can race their real ghost!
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
      if (!day.contenderSittings[callerId]) {
        day.contenderSittings[callerId] = { byRound: {} };
      }
      day.contenderSittings[callerId]!.byRound[updatedMatch.roundKind] = sittingRecord;
      if (sittingRecord.rounds.some((r) => r.completed && r.timeMs !== null)) {
        day.contenderSittings[callerId]!.latest = sittingRecord;
      }

      // Apply finished match to viewer's bracket & propagate GSL/Playoffs
      for (const grp of bracket.groups) {
        const gIdx = grp.matches.findIndex((m) => m.matchId === updatedMatch.matchId);
        if (gIdx >= 0) grp.matches[gIdx] = updatedMatch;
      }
      const pIdx = bracket.playoffMatches.findIndex((m) => m.matchId === updatedMatch.matchId);
      if (pIdx >= 0) bracket.playoffMatches[pIdx] = updatedMatch;

      this.advancePlayerBracket(day, callerId, bracket);
      delete day.activeSessions[`${callerId}:${matchId}`];
      await this.persist();

      const cupView = this.buildTournamentView(day, callerId);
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
      let deleted = false;
      if (matchId) {
        const key = `${callerId}:${matchId}`;
        if (day.activeSessions[key]) {
          delete day.activeSessions[key];
          deleted = true;
        }
      } else {
        for (const key of Object.keys(day.activeSessions)) {
          if (key.startsWith(`${callerId}:`)) {
            delete day.activeSessions[key];
            deleted = true;
          }
        }
      }
      if (deleted) await this.persist();
      return internalJson({ ok: true });
    }

    if (url.pathname === '/watch' && request.method === 'GET') {
      const matchId = url.searchParams.get('matchId')?.trim() ?? '';
      const bracket = day.bracketsByUser[callerId];
      const candidates = bracket ? [bracket] : Object.values(day.bracketsByUser);
      for (const candidate of candidates) {
        const match =
          candidate.playoffMatches.find((m) => m.matchId === matchId) ??
          candidate.groups.flatMap((g) => g.matches).find((m) => m.matchId === matchId);
        if (match) {
          return internalJson({
            ok: true,
            match,
            champion: candidate.champion,
            serverNow: Date.now(),
          });
        }
      }
      return internalJson({ error: 'Match not found.' }, 404);
    }

    return internalJson({ error: 'Cup route not found.' }, 404);
  }
}
