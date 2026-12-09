import { GAME_CONFIG } from '../../src/shared/config';
import { getContinentNameFromCode, isValidCountryCode } from '../../src/shared/countries';
import { formatMs } from '../../src/shared/formatTime';
import { normalizeChallengeJoinCode } from '../../src/shared/shareLinks';
import type {
  BoardTabId,
  CustomChallenge,
  KeyLogEntry,
  LeaderboardResponse,
  LeaderboardRow,
} from '../../src/shared/types';
import { describeValidationRejection, validateKeyLog } from '../../src/shared/validation';

export type BoardScope = LeaderboardResponse['scope'];

export type PlayerSyncPayload = {
  userId: string;
  username: string;
  countryCode?: string | undefined;
  rating?: number | undefined;
  rankedWins?: number | undefined;
  rankedLosses?: number | undefined;
  sprintPbMs?: number | null | undefined;
  cupWins?: number | undefined;
};

export type ScoreSubmitPayload = {
  userId: string;
  username: string;
  countryCode?: string | undefined;
  raceId: string;
  boardId: 'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll' | 'sprint' | 'cup-win';
  dayKey: string;
  monthKey: string;
  timeMs?: number | undefined;
  accuracyPct?: number | undefined;
  sprintCandidateMs?: number | null | undefined;
  won?: boolean | undefined;
  cupChampion?: boolean | undefined;
  rating?: number | undefined;
  rankedWins?: number | undefined;
  rankedLosses?: number | undefined;
  sequence?: string[] | undefined;
  keyLog?: KeyLogEntry[] | undefined;
  clickOnly?: boolean | undefined;
};

const VALID_DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const VALID_MONTH_KEY = /^\d{4}-\d{2}$/;

function cleanUsername(raw: string | undefined): string {
  const clean = (raw ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 20);
  return clean.length > 0 ? clean : 'Player';
}

function cleanCountry(raw: string | undefined): string {
  const up = (raw ?? '').trim().toUpperCase();
  return isValidCountryCode(up) ? up : 'US';
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export async function upsertPlayerProfile(
  db: D1Database,
  payload: PlayerSyncPayload
): Promise<{ ok: boolean; updatedAt: number }> {
  const now = Date.now();
  const username = cleanUsername(payload.username);
  const countryCode = cleanCountry(payload.countryCode);
  const continentName = getContinentNameFromCode(countryCode);
  const rating = clampInt(payload.rating, 100, 4000, GAME_CONFIG.defaultElo);
  const rankedWins = clampInt(payload.rankedWins, 0, 100000, 0);
  const rankedLosses = clampInt(payload.rankedLosses, 0, 100000, 0);
  const sprintPbMs =
    typeof payload.sprintPbMs === 'number' &&
    Number.isFinite(payload.sprintPbMs) &&
    payload.sprintPbMs >= 1500 &&
    payload.sprintPbMs <= 120000
      ? Math.round(payload.sprintPbMs)
      : null;
  const cupWins = clampInt(payload.cupWins, 0, 10000, 0);

  await db
    .prepare(
      `INSERT INTO players (
        user_id, username, country_code, continent_name, rating,
        ranked_wins, ranked_losses, sprint_pb_ms, cup_wins, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        username = excluded.username,
        country_code = excluded.country_code,
        continent_name = excluded.continent_name,
        rating = CASE WHEN excluded.ranked_wins + excluded.ranked_losses > 0 THEN excluded.rating ELSE players.rating END,
        ranked_wins = MAX(players.ranked_wins, excluded.ranked_wins),
        ranked_losses = MAX(players.ranked_losses, excluded.ranked_losses),
        sprint_pb_ms = CASE
          WHEN excluded.sprint_pb_ms IS NULL THEN players.sprint_pb_ms
          WHEN players.sprint_pb_ms IS NULL THEN excluded.sprint_pb_ms
          ELSE MIN(players.sprint_pb_ms, excluded.sprint_pb_ms)
        END,
        cup_wins = MAX(players.cup_wins, excluded.cup_wins),
        updated_at = excluded.updated_at`
    )
    .bind(
      payload.userId,
      username,
      countryCode,
      continentName,
      rating,
      rankedWins,
      rankedLosses,
      sprintPbMs,
      cupWins,
      now,
      now
    )
    .run();

  return { ok: true, updatedAt: now };
}

export async function submitGlobalScore(
  db: D1Database,
  payload: ScoreSubmitPayload
): Promise<{ ok: boolean; duplicate?: boolean; error?: string }> {
  const now = Date.now();
  const raceId = payload.raceId.trim().slice(0, 80);
  if (raceId.length < 4) {
    return { ok: false, error: 'Invalid raceId.' };
  }
  const dayKey = VALID_DAY_KEY.test(payload.dayKey) ? payload.dayKey : new Date(now).toISOString().slice(0, 10);
  const monthKey = VALID_MONTH_KEY.test(payload.monthKey) ? payload.monthKey : dayKey.slice(0, 7);

  // Idempotency guard via race_receipts
  const existing = await db
    .prepare('SELECT race_id FROM race_receipts WHERE race_id = ?')
    .bind(raceId)
    .first<{ race_id: string }>();
  if (existing) {
    return { ok: true, duplicate: true };
  }

  // Server-side keystroke validation whenever sequence + keyLog are supplied
  let verifiedMs =
    typeof payload.timeMs === 'number' && Number.isFinite(payload.timeMs)
      ? Math.round(payload.timeMs)
      : null;
  let verifiedAccuracy = clampInt(payload.accuracyPct, 0, 100, 100);

  if (Array.isArray(payload.sequence) && payload.sequence.length > 0 && Array.isArray(payload.keyLog)) {
    const firstT = payload.keyLog[0]?.[1] ?? 0;
    const lastT = payload.keyLog[payload.keyLog.length - 1]?.[1] ?? 0;
    const inferredStart = Math.max(0, now - Math.max(lastT, firstT));
    const check = validateKeyLog({
      keyLog: payload.keyLog,
      expectedLength: payload.sequence.length,
      startedAtMs: inferredStart,
      serverNowMs: now,
      falseStarted: false,
      ...(payload.clickOnly ? { clickOnly: true } : {}),
    });
    if (!check.valid) {
      return { ok: false, error: describeValidationRejection(check.reason) };
    }
    if (check.timeMs !== null) {
      verifiedMs = check.timeMs;
    }
    verifiedAccuracy = check.accuracyPct;
  } else if (verifiedMs !== null && (verifiedMs < 1500 || verifiedMs > 120000)) {
    return { ok: false, error: 'Score time out of valid bounds.' };
  }

  // Ensure player row exists / stays fresh
  await upsertPlayerProfile(db, {
    userId: payload.userId,
    username: payload.username,
    countryCode: payload.countryCode,
    rating: payload.rating,
    rankedWins: payload.rankedWins,
    rankedLosses: payload.rankedLosses,
    sprintPbMs:
      payload.boardId === 'sprint'
        ? verifiedMs
        : typeof payload.sprintCandidateMs === 'number'
          ? payload.sprintCandidateMs
          : null,
  });

  // Record receipt
  await db
    .prepare('INSERT OR IGNORE INTO race_receipts (race_id, user_id, board_id, created_at) VALUES (?, ?, ?, ?)')
    .bind(raceId, payload.userId, payload.boardId, now)
    .run();

  // Save daily timed board score (keep fastest best_ms)
  if (
    verifiedMs !== null &&
    (payload.boardId === 'today-solo' ||
      payload.boardId === 'today-1v1' ||
      payload.boardId === 'today-twist' ||
      payload.boardId === 'today-troll')
  ) {
    await db
      .prepare(
        `INSERT INTO daily_scores (day_key, board_id, user_id, best_ms, accuracy_pct, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(day_key, board_id, user_id) DO UPDATE SET
           best_ms = MIN(daily_scores.best_ms, excluded.best_ms),
           accuracy_pct = CASE WHEN excluded.best_ms <= daily_scores.best_ms THEN excluded.accuracy_pct ELSE daily_scores.accuracy_pct END,
           updated_at = CASE WHEN excluded.best_ms <= daily_scores.best_ms THEN excluded.updated_at ELSE daily_scores.updated_at END`
      )
      .bind(dayKey, payload.boardId, payload.userId, verifiedMs, verifiedAccuracy, now)
      .run();
  }

  if (payload.won) {
    await db
      .prepare(
        `INSERT INTO daily_wins (day_key, month_key, user_id, wins, updated_at)
         VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(day_key, user_id) DO UPDATE SET
           wins = daily_wins.wins + 1,
           updated_at = excluded.updated_at`
      )
      .bind(dayKey, monthKey, payload.userId, now)
      .run();
  }

  if (payload.cupChampion || payload.boardId === 'cup-win') {
    await db
      .prepare('UPDATE players SET cup_wins = cup_wins + 1, updated_at = ? WHERE user_id = ?')
      .bind(now, payload.userId)
      .run();
  }

  return { ok: true };
}

type RawTimedRow = {
  user_id: string;
  username: string;
  country_code: string;
  rating: number;
  score: number;
};

function buildLeaderboardResponse(params: {
  tab: BoardTabId;
  dayKey: string;
  monthKey: string;
  scope: BoardScope;
  scopeValue?: string | undefined;
  rawRows: RawTimedRow[];
  totalPlayers: number;
  viewerUserId: string | null;
  formatDisplay: (score: number) => string;
}): LeaderboardResponse {
  const rows: LeaderboardRow[] = params.rawRows.map((r, idx) => ({
    rank: idx + 1,
    userId: r.user_id,
    username: r.username,
    avatarUrl: null,
    countryCode: r.country_code,
    score: r.score,
    displayValue: params.formatDisplay(r.score),
    rating: r.rating,
    isCurrentUser: Boolean(params.viewerUserId && r.user_id === params.viewerUserId),
  }));
  const currentUserRow = rows.find((r) => r.isCurrentUser) ?? null;
  return {
    tab: params.tab,
    dayKey: params.dayKey,
    monthKey: params.monthKey,
    scope: params.scope,
    ...(params.scopeValue ? { scopeValue: params.scopeValue } : {}),
    rows,
    totalPlayers: Math.max(params.totalPlayers, rows.length),
    currentUserRow,
  };
}

export async function fetchGlobalBoards(
  db: D1Database,
  opts: {
    dayKey: string;
    monthKey: string;
    scope: BoardScope;
    countryCode?: string | undefined;
    viewerUserId?: string | null | undefined;
    limit?: number | undefined;
  }
): Promise<Record<BoardTabId, LeaderboardResponse>> {
  const dayKey = VALID_DAY_KEY.test(opts.dayKey) ? opts.dayKey : new Date().toISOString().slice(0, 10);
  const monthKey = VALID_MONTH_KEY.test(opts.monthKey) ? opts.monthKey : dayKey.slice(0, 7);
  const scope: BoardScope =
    opts.scope === 'country' || opts.scope === 'continent' ? opts.scope : 'world';
  const countryCode = cleanCountry(opts.countryCode);
  const continentName = getContinentNameFromCode(countryCode);
  const viewerUserId = opts.viewerUserId ?? null;
  const limit = clampInt(opts.limit, 5, 50, 25);

  const scopeFilterSql =
    scope === 'country'
      ? 'AND p.country_code = ?'
      : scope === 'continent'
        ? 'AND p.continent_name = ?'
        : '';
  const scopeParam = scope === 'country' ? [countryCode] : scope === 'continent' ? [continentName] : [];
  const scopeValue = scope === 'country' ? countryCode : scope === 'continent' ? continentName : undefined;

  const queryDailyTimed = async (boardId: 'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll') => {
    const res = await db
      .prepare(
        `SELECT s.user_id, p.username, p.country_code, p.rating, s.best_ms AS score
         FROM daily_scores s
         INNER JOIN players p ON p.user_id = s.user_id
         WHERE s.day_key = ? AND s.board_id = ? ${scopeFilterSql}
         ORDER BY s.best_ms ASC, s.updated_at ASC
         LIMIT ?`
      )
      .bind(dayKey, boardId, ...scopeParam, limit)
      .all<RawTimedRow>();
    const countRes = await db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM daily_scores s
         INNER JOIN players p ON p.user_id = s.user_id
         WHERE s.day_key = ? AND s.board_id = ? ${scopeFilterSql}`
      )
      .bind(dayKey, boardId, ...scopeParam)
      .first<{ cnt: number }>();
    return buildLeaderboardResponse({
      tab: boardId,
      dayKey,
      monthKey,
      scope,
      scopeValue,
      rawRows: res.results ?? [],
      totalPlayers: countRes?.cnt ?? 0,
      viewerUserId,
      formatDisplay: (ms) => formatMs(ms),
    });
  };

  const queryWinsToday = async () => {
    const res = await db
      .prepare(
        `SELECT w.user_id, p.username, p.country_code, p.rating, w.wins AS score
         FROM daily_wins w
         INNER JOIN players p ON p.user_id = w.user_id
         WHERE w.day_key = ? AND w.wins > 0 ${scopeFilterSql}
         ORDER BY w.wins DESC, w.updated_at ASC
         LIMIT ?`
      )
      .bind(dayKey, ...scopeParam, limit)
      .all<RawTimedRow>();
    const countRes = await db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM daily_wins w
         INNER JOIN players p ON p.user_id = w.user_id
         WHERE w.day_key = ? AND w.wins > 0 ${scopeFilterSql}`
      )
      .bind(dayKey, ...scopeParam)
      .first<{ cnt: number }>();
    return buildLeaderboardResponse({
      tab: 'wins-today',
      dayKey,
      monthKey,
      scope,
      scopeValue,
      rawRows: res.results ?? [],
      totalPlayers: countRes?.cnt ?? 0,
      viewerUserId,
      formatDisplay: (w) => `${w} ${w === 1 ? 'win' : 'wins'}`,
    });
  };

  const queryWinsMonth = async () => {
    const res = await db
      .prepare(
        `SELECT w.user_id, p.username, p.country_code, p.rating, SUM(w.wins) AS score
         FROM daily_wins w
         INNER JOIN players p ON p.user_id = w.user_id
         WHERE w.month_key = ? ${scopeFilterSql}
         GROUP BY w.user_id
         HAVING SUM(w.wins) > 0
         ORDER BY score DESC
         LIMIT ?`
      )
      .bind(monthKey, ...scopeParam, limit)
      .all<RawTimedRow>();
    const countRes = await db
      .prepare(
        `SELECT COUNT(DISTINCT w.user_id) AS cnt
         FROM daily_wins w
         INNER JOIN players p ON p.user_id = w.user_id
         WHERE w.month_key = ? AND w.wins > 0 ${scopeFilterSql}`
      )
      .bind(monthKey, ...scopeParam)
      .first<{ cnt: number }>();
    return buildLeaderboardResponse({
      tab: 'wins-month',
      dayKey,
      monthKey,
      scope,
      scopeValue,
      rawRows: res.results ?? [],
      totalPlayers: countRes?.cnt ?? 0,
      viewerUserId,
      formatDisplay: (w) => `${w} ${w === 1 ? 'win' : 'wins'}`,
    });
  };

  const queryCupWins = async () => {
    const res = await db
      .prepare(
        `SELECT p.user_id, p.username, p.country_code, p.rating, p.cup_wins AS score
         FROM players p
         WHERE p.cup_wins > 0 ${scopeFilterSql}
         ORDER BY p.cup_wins DESC, p.rating DESC
         LIMIT ?`
      )
      .bind(...scopeParam, limit)
      .all<RawTimedRow>();
    const countRes = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM players p WHERE p.cup_wins > 0 ${scopeFilterSql}`)
      .bind(...scopeParam)
      .first<{ cnt: number }>();
    return buildLeaderboardResponse({
      tab: 'cup-wins',
      dayKey,
      monthKey,
      scope,
      scopeValue,
      rawRows: res.results ?? [],
      totalPlayers: countRes?.cnt ?? 0,
      viewerUserId,
      formatDisplay: (c) => `${c} ${c === 1 ? 'Cup' : 'Cups'}`,
    });
  };

  const queryRanked = async () => {
    const res = await db
      .prepare(
        `SELECT p.user_id, p.username, p.country_code, p.rating, p.rating AS score
         FROM players p
         WHERE (p.ranked_wins + p.ranked_losses) > 0 ${scopeFilterSql}
         ORDER BY p.rating DESC, p.ranked_wins DESC
         LIMIT ?`
      )
      .bind(...scopeParam, limit)
      .all<RawTimedRow>();
    const countRes = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM players p WHERE (p.ranked_wins + p.ranked_losses) > 0 ${scopeFilterSql}`
      )
      .bind(...scopeParam)
      .first<{ cnt: number }>();
    return buildLeaderboardResponse({
      tab: 'ranked',
      dayKey,
      monthKey,
      scope,
      scopeValue,
      rawRows: res.results ?? [],
      totalPlayers: countRes?.cnt ?? 0,
      viewerUserId,
      formatDisplay: (elo) => `${elo} Elo`,
    });
  };

  const querySprint = async () => {
    const res = await db
      .prepare(
        `SELECT p.user_id, p.username, p.country_code, p.rating, p.sprint_pb_ms AS score
         FROM players p
         WHERE p.sprint_pb_ms IS NOT NULL AND p.sprint_pb_ms >= 1500 ${scopeFilterSql}
         ORDER BY p.sprint_pb_ms ASC, p.updated_at ASC
         LIMIT ?`
      )
      .bind(...scopeParam, limit)
      .all<RawTimedRow>();
    const countRes = await db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM players p WHERE p.sprint_pb_ms IS NOT NULL AND p.sprint_pb_ms >= 1500 ${scopeFilterSql}`
      )
      .bind(...scopeParam)
      .first<{ cnt: number }>();
    return buildLeaderboardResponse({
      tab: 'sprint',
      dayKey,
      monthKey,
      scope,
      scopeValue,
      rawRows: res.results ?? [],
      totalPlayers: countRes?.cnt ?? 0,
      viewerUserId,
      formatDisplay: (ms) => formatMs(ms),
    });
  };

  const [todaySolo, today1v1, todayTwist, todayTroll, winsToday, winsMonth, cupWins, ranked, sprint] =
    await Promise.all([
      queryDailyTimed('today-solo'),
      queryDailyTimed('today-1v1'),
      queryDailyTimed('today-twist'),
      queryDailyTimed('today-troll'),
      queryWinsToday(),
      queryWinsMonth(),
      queryCupWins(),
      queryRanked(),
      querySprint(),
    ]);

  return {
    'today-solo': todaySolo,
    'today-1v1': today1v1,
    'today-twist': todayTwist,
    'today-troll': todayTroll,
    'wins-today': winsToday,
    'wins-month': winsMonth,
    'cup-wins': cupWins,
    ranked,
    sprint,
  };
}

export async function saveCustomChallengeD1(
  db: D1Database,
  challenge: CustomChallenge
): Promise<CustomChallenge> {
  const joinCode = normalizeChallengeJoinCode(challenge.joinCode ?? '');
  if (!joinCode || joinCode.length < 4) {
    throw new Error('Invalid joinCode.');
  }
  const createdAt =
    typeof challenge.createdAt === 'number' && Number.isFinite(challenge.createdAt)
      ? challenge.createdAt
      : Date.now();
  const dayKey =
    typeof challenge.dayKey === 'string' && VALID_DAY_KEY.test(challenge.dayKey)
      ? challenge.dayKey
      : new Date(createdAt).toISOString().slice(0, 10);
  const normalized: CustomChallenge = {
    ...challenge,
    joinCode,
    dayKey,
    createdAt,
  };
  const expiresAt =
    typeof normalized.expiresAt === 'number' && Number.isFinite(normalized.expiresAt)
      ? normalized.expiresAt
      : createdAt + 7 * 24 * 60 * 60 * 1000;
  await db
    .prepare(
      `INSERT INTO custom_challenges (id, join_code, host_user_id, day_key, payload_json, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         payload_json = excluded.payload_json,
         expires_at = excluded.expires_at`
    )
    .bind(
      normalized.id,
      joinCode,
      normalized.hostUserId,
      dayKey,
      JSON.stringify(normalized),
      createdAt,
      expiresAt
    )
    .run();
  return normalized;
}

export async function getCustomChallengeD1(
  db: D1Database,
  codeOrId: string
): Promise<CustomChallenge | null> {
  const raw = codeOrId.trim();
  if (!raw) return null;
  const code = normalizeChallengeJoinCode(raw);
  const row = await db
    .prepare('SELECT payload_json FROM custom_challenges WHERE id = ? OR join_code = ? LIMIT 1')
    .bind(raw, code)
    .first<{ payload_json: string }>();
  if (!row?.payload_json) return null;
  try {
    return JSON.parse(row.payload_json) as CustomChallenge;
  } catch {
    return null;
  }
}

export async function listCustomChallengesForUserD1(
  db: D1Database,
  userId: string
): Promise<CustomChallenge[]> {
  const res = await db
    .prepare(
      `SELECT payload_json FROM custom_challenges
       WHERE host_user_id = ?
       ORDER BY created_at DESC
       LIMIT 30`
    )
    .bind(userId)
    .all<{ payload_json: string }>();
  const out: CustomChallenge[] = [];
  for (const row of res.results ?? []) {
    try {
      out.push(JSON.parse(row.payload_json) as CustomChallenge);
    } catch {
      // Ignore malformed rows
    }
  }
  return out;
}
