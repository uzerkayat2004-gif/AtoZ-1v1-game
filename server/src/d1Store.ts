import {
  getDuelChallengeForDay,
  getSoloChallengeForDay,
  getUtcDayKey,
  getYesterdayDayKey,
  isValidDayKey,
} from '../../src/shared/calendar';
import { GAME_CONFIG } from '../../src/shared/config';
import { getContinentNameFromCode, isValidCountryCode } from '../../src/shared/countries';
import { formatMs } from '../../src/shared/formatTime';
import { formatChallengeScore } from '../../src/shared/scoring';
import { normalizeChallengeJoinCode } from '../../src/shared/shareLinks';
import {
  TROLL_LIMIT_MS,
  getDailyTrollPranks,
  getDailyTrollVariant,
  validateTrollKeyLog,
} from '../../src/shared/troll';
import { getTwistForDay } from '../../src/shared/twists';
import type {
  BoardTabId,
  CustomChallenge,
  InputIntegrityTelemetry,
  KeyLogEntry,
  LeaderboardResponse,
  LeaderboardRow,
  RaceInputMode,
} from '../../src/shared/types';
import {
  describeValidationRejection,
  sanitizeInputIntegrity,
  validateKeyLog,
} from '../../src/shared/validation';
import { timingSafeEqualStrings } from './security';

export type BoardScope = LeaderboardResponse['scope'];

export type PlayerSyncPayload = {
  userId: string;
  username: string;
  countryCode?: string | undefined;
};

export type RaceStartReceipt = {
  raceId: string;
  userId: string;
  boardId: 'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll' | 'sprint';
  dayKey: string;
  ruleId: string;
  expectedLength: number;
  startedAt: number;
  expiresAt: number;
};

export type ScoreSubmitPayload = {
  userId: string;
  username: string;
  countryCode?: string | undefined;
  raceId: string;
  boardId: 'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll' | 'sprint';
  dayKey: string;
  monthKey: string;
  keyLog?: KeyLogEntry[] | undefined;
  inputMode?: RaceInputMode | undefined;
  inputIntegrity?: InputIntegrityTelemetry | undefined;
  falseStarted?: boolean | undefined;
};

const VALID_MONTH_KEY = /^\d{4}-\d{2}$/;
const RACE_START_TTL_MS = 10 * 60_000;
const DAY_ROLLOVER_GRACE_MS = 5 * 60_000;
const MAX_CHALLENGE_TTL_MS = 30 * 86_400_000;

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

function isAllowedSubmissionDayKey(dayKey: string, nowMs: number): boolean {
  if (!isValidDayKey(dayKey)) return false;
  const today = getUtcDayKey(nowMs, null);
  if (dayKey === today) return true;
  const yesterday = getYesterdayDayKey(today);
  if (dayKey === yesterday) {
    const startOfTodayUtc = Date.parse(`${today}T00:00:00Z`);
    return nowMs - startOfTodayUtc <= DAY_ROLLOVER_GRACE_MS;
  }
  return false;
}

export async function registerOrVerifyDeviceSession(
  db: D1Database,
  params: {
    userId: string;
    username: string;
    countryCode?: string | undefined;
    deviceSecretHash: string;
  }
): Promise<{ ok: true; isNew: boolean } | { ok: false; status: number; error: string }> {
  const now = Date.now();
  const username = cleanUsername(params.username);
  const countryCode = cleanCountry(params.countryCode);
  const continentName = getContinentNameFromCode(countryCode);

  const existing = await db
    .prepare('SELECT user_id, device_secret_hash FROM players WHERE user_id = ? LIMIT 1')
    .bind(params.userId)
    .first<{ user_id: string; device_secret_hash: string | null }>();

  if (existing) {
    const storedHash = existing.device_secret_hash ?? '';
    if (!storedHash || !timingSafeEqualStrings(storedHash, params.deviceSecretHash)) {
      return {
        ok: false,
        status: 403,
        error: 'This player ID is bound to another device. Please start a fresh session.',
      };
    }
    await db
      .prepare(
        `UPDATE players
         SET username = ?, country_code = ?, continent_name = ?, updated_at = ?
         WHERE user_id = ?`
      )
      .bind(username, countryCode, continentName, now, params.userId)
      .run();
    return { ok: true, isNew: false };
  }

  await db
    .prepare(
      `INSERT INTO players (
        user_id, username, country_code, continent_name, rating,
        ranked_wins, ranked_losses, sprint_pb_ms, cup_wins,
        device_secret_hash, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, 0, NULL, 0, ?, ?, ?)`
    )
    .bind(
      params.userId,
      username,
      countryCode,
      continentName,
      GAME_CONFIG.defaultElo,
      params.deviceSecretHash,
      now,
      now
    )
    .run();

  return { ok: true, isNew: true };
}

export async function getAuthoritativePlayerStats(
  db: D1Database,
  userId: string
): Promise<{
  rating: number;
  rankedWins: number;
  rankedLosses: number;
  username: string;
  countryCode: string;
} | null> {
  const row = await db
    .prepare(
      `SELECT rating, ranked_wins, ranked_losses, username, country_code
       FROM players WHERE user_id = ? LIMIT 1`
    )
    .bind(userId)
    .first<{
      rating: number;
      ranked_wins: number;
      ranked_losses: number;
      username: string;
      country_code: string;
    }>();
  if (!row) return null;
  return {
    rating: clampInt(row.rating, 100, 4000, GAME_CONFIG.defaultElo),
    rankedWins: clampInt(row.ranked_wins, 0, 100000, 0),
    rankedLosses: clampInt(row.ranked_losses, 0, 100000, 0),
    username: cleanUsername(row.username),
    countryCode: cleanCountry(row.country_code),
  };
}

export async function upsertPlayerProfile(
  db: D1Database,
  payload: PlayerSyncPayload
): Promise<{ ok: boolean; updatedAt: number }> {
  const now = Date.now();
  const username = cleanUsername(payload.username);
  const countryCode = cleanCountry(payload.countryCode);
  const continentName = getContinentNameFromCode(countryCode);

  await db
    .prepare(
      `INSERT INTO players (
        user_id, username, country_code, continent_name, rating,
        ranked_wins, ranked_losses, sprint_pb_ms, cup_wins, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, 0, NULL, 0, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        username = excluded.username,
        country_code = excluded.country_code,
        continent_name = excluded.continent_name,
        updated_at = excluded.updated_at`
    )
    .bind(
      payload.userId,
      username,
      countryCode,
      continentName,
      GAME_CONFIG.defaultElo,
      now,
      now
    )
    .run();

  return { ok: true, updatedAt: now };
}

export async function applyServerMatchOutcomeD1(
  db: D1Database,
  params: {
    userId: string;
    username: string;
    countryCode?: string | undefined;
    newRating?: number | undefined;
    won: boolean;
    isRanked: boolean;
    recordDailyWin: boolean;
    nowMs?: number | undefined;
  }
): Promise<void> {
  const now = params.nowMs ?? Date.now();
  const dayKey = getUtcDayKey(now, null);
  const monthKey = dayKey.slice(0, 7);

  await upsertPlayerProfile(db, {
    userId: params.userId,
    username: params.username,
    countryCode: params.countryCode,
  });

  if (params.isRanked && typeof params.newRating === 'number' && Number.isFinite(params.newRating)) {
    const safeRating = clampInt(params.newRating, 100, 4000, GAME_CONFIG.defaultElo);
    await db
      .prepare(
        `UPDATE players
         SET rating = ?,
             ranked_wins = ranked_wins + ?,
             ranked_losses = ranked_losses + ?,
             updated_at = ?
         WHERE user_id = ?`
      )
      .bind(safeRating, params.won ? 1 : 0, params.won ? 0 : 1, now, params.userId)
      .run();
  }

  if (params.won && params.recordDailyWin) {
    await db
      .prepare(
        `INSERT INTO daily_wins (day_key, month_key, user_id, wins, updated_at)
         VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(day_key, user_id) DO UPDATE SET
           wins = daily_wins.wins + 1,
           updated_at = excluded.updated_at`
      )
      .bind(dayKey, monthKey, params.userId, now)
      .run();
  }
}

export async function recordVerifiedDailyScoreD1(
  db: D1Database,
  params: {
    userId: string;
    username: string;
    countryCode?: string | undefined;
    boardId: 'today-1v1';
    dayKey: string;
    bestMs: number;
    accuracyPct: number;
    nowMs?: number | undefined;
  }
): Promise<void> {
  const now = params.nowMs ?? Date.now();
  if (!isValidDayKey(params.dayKey) || params.bestMs < 1500 || params.bestMs > 120_000) return;
  await upsertPlayerProfile(db, {
    userId: params.userId,
    username: params.username,
    countryCode: params.countryCode,
  });
  await db
    .prepare(
      `INSERT INTO daily_scores (day_key, board_id, user_id, best_ms, accuracy_pct, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(day_key, board_id, user_id) DO UPDATE SET
         best_ms = MIN(daily_scores.best_ms, excluded.best_ms),
         accuracy_pct = CASE WHEN excluded.best_ms <= daily_scores.best_ms THEN excluded.accuracy_pct ELSE daily_scores.accuracy_pct END,
         updated_at = CASE WHEN excluded.best_ms <= daily_scores.best_ms THEN excluded.updated_at ELSE daily_scores.updated_at END`
    )
    .bind(
      params.dayKey,
      params.boardId,
      params.userId,
      Math.round(params.bestMs),
      clampInt(params.accuracyPct, 0, 100, 100),
      now
    )
    .run();
}

export async function incrementCupWinD1(
  db: D1Database,
  params: { userId: string; username: string; countryCode?: string | undefined }
): Promise<void> {
  const now = Date.now();
  await upsertPlayerProfile(db, {
    userId: params.userId,
    username: params.username,
    countryCode: params.countryCode,
  });
  await db
    .prepare('UPDATE players SET cup_wins = cup_wins + 1, updated_at = ? WHERE user_id = ?')
    .bind(now, params.userId)
    .run();
}

export function resolveServerBoardRules(
  boardId: 'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll' | 'sprint',
  dayKey: string
): {
  ruleId: string;
  expectedLength: number;
  clickOnly: boolean;
  suddenDeath: boolean;
  mistakeStunMs?: number;
  typoTaxMs: number;
  countdownSprint: boolean;
  limitMs: number;
  eligibleForSprintPb: boolean;
} {
  if (boardId === 'today-solo') {
    const solo = getSoloChallengeForDay(dayKey);
    return {
      ruleId: solo.ruleId,
      expectedLength: solo.letterCount,
      clickOnly: Boolean(solo.clickOnly || solo.mirrored),
      suddenDeath: Boolean(solo.suddenDeath),
      ...(typeof solo.typoTaxMs === 'number' && solo.typoTaxMs > 0 ? { mistakeStunMs: 0 } : {}),
      typoTaxMs: typeof solo.typoTaxMs === 'number' ? solo.typoTaxMs : 0,
      countdownSprint: Boolean(solo.countdownSprint),
      limitMs: solo.limitMs,
      eligibleForSprintPb:
        !solo.countdownSprint && solo.letterCount === GAME_CONFIG.alphabetLength && solo.kind === 'classic-sprint',
    };
  }
  if (boardId === 'today-1v1') {
    const duel = getDuelChallengeForDay(dayKey);
    return {
      ruleId: duel.ruleId,
      expectedLength: duel.letterCount,
      clickOnly: Boolean(duel.clickOnly || duel.mirrored),
      suddenDeath: Boolean(duel.suddenDeath),
      typoTaxMs: 0,
      countdownSprint: false,
      limitMs: duel.roundLimitMs,
      eligibleForSprintPb: false,
    };
  }
  if (boardId === 'today-twist') {
    const twist = getTwistForDay(dayKey);
    return {
      ruleId: twist.ruleId,
      expectedLength: twist.letterCount,
      clickOnly: Boolean(twist.clickOnly || twist.mirrored),
      suddenDeath: Boolean(twist.suddenDeath),
      typoTaxMs: 0,
      countdownSprint: false,
      limitMs: twist.limitMs,
      eligibleForSprintPb: false,
    };
  }
  if (boardId === 'today-troll') {
    const trollVariant = getDailyTrollVariant(dayKey);
    return {
      ruleId: 'troll:gremlin',
      expectedLength: GAME_CONFIG.alphabetLength,
      clickOnly: trollVariant.clickOnly,
      suddenDeath: false,
      typoTaxMs: 0,
      countdownSprint: false,
      limitMs: TROLL_LIMIT_MS,
      eligibleForSprintPb: false,
    };
  }
  return {
    ruleId: 'sprint:classic',
    expectedLength: GAME_CONFIG.alphabetLength,
    clickOnly: false,
    suddenDeath: false,
    typoTaxMs: 0,
    countdownSprint: false,
    limitMs: 60_000,
    eligibleForSprintPb: true,
  };
}

export async function createRaceStartReceiptD1(
  db: D1Database,
  params: {
    userId: string;
    raceId?: string | undefined;
    boardId: 'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll' | 'sprint';
    dayKey?: string | undefined;
    nowMs?: number | undefined;
  }
): Promise<RaceStartReceipt> {
  const now = params.nowMs ?? Date.now();
  const today = getUtcDayKey(now, null);
  const dayKey =
    params.dayKey && isAllowedSubmissionDayKey(params.dayKey, now) ? params.dayKey : today;
  const rules = resolveServerBoardRules(params.boardId, dayKey);
  const cleanRequested = (params.raceId ?? '')
    .trim()
    .replace(/[^A-Za-z0-9:_-]/g, '')
    .slice(0, 80);
  const raceId =
    cleanRequested.length >= 8
      ? cleanRequested
      : `r_${now.toString(36)}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const expiresAt = now + RACE_START_TTL_MS;

  await db
    .prepare(
      `INSERT OR REPLACE INTO race_starts
       (race_id, user_id, board_id, day_key, rule_id, expected_length, started_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      raceId,
      params.userId,
      params.boardId,
      dayKey,
      rules.ruleId,
      rules.expectedLength,
      now,
      expiresAt
    )
    .run();

  // Opportunistic prune of expired race start receipts
  await db.prepare('DELETE FROM race_starts WHERE expires_at < ?').bind(now - 60_000).run();

  return {
    raceId,
    userId: params.userId,
    boardId: params.boardId,
    dayKey,
    ruleId: rules.ruleId,
    expectedLength: rules.expectedLength,
    startedAt: now,
    expiresAt,
  };
}

export async function submitGlobalScore(
  db: D1Database,
  payload: ScoreSubmitPayload,
  nowMs?: number
): Promise<{ ok: boolean; duplicate?: boolean; error?: string }> {
  const now = nowMs ?? Date.now();
  const raceId = payload.raceId.trim().slice(0, 80);
  if (raceId.length < 4) {
    return { ok: false, error: 'Invalid raceId.' };
  }

  if (!Array.isArray(payload.keyLog) || payload.keyLog.length === 0) {
    return { ok: false, error: 'Verified keystroke log is required.' };
  }

  // Require server-issued race start receipt for wall-clock anchoring
  const startRow = await db
    .prepare(
      `SELECT race_id, user_id, board_id, day_key, rule_id, expected_length, started_at, expires_at
       FROM race_starts
       WHERE race_id = ? AND user_id = ?
       LIMIT 1`
    )
    .bind(raceId, payload.userId)
    .first<{
      race_id: string;
      user_id: string;
      board_id: string;
      day_key: string;
      rule_id: string;
      expected_length: number;
      started_at: number;
      expires_at: number;
    }>();

  if (!startRow || startRow.board_id !== payload.boardId || startRow.expires_at < now) {
    return {
      ok: false,
      error: 'Missing or expired race start receipt. Please start a fresh run.',
    };
  }

  const dayKey = startRow.day_key;
  if (!isValidDayKey(dayKey)) {
    return { ok: false, error: 'Invalid race dayKey.' };
  }
  const monthKey = VALID_MONTH_KEY.test(dayKey.slice(0, 7)) ? dayKey.slice(0, 7) : dayKey.slice(0, 7);

  // Derive ALL rules server-side — never trust client-supplied rule overrides
  const rules = resolveServerBoardRules(payload.boardId, dayKey);
  const isCountBoard = rules.countdownSprint;

  let verifiedScore: number | null = null;
  let verifiedAccuracy = 100;

  if (payload.boardId === 'today-troll') {
    if (rules.clickOnly && payload.inputMode !== 'pointer') {
      return { ok: false, error: describeValidationRejection('keyboard-not-allowed') };
    }
    const trollPranks = getDailyTrollPranks(dayKey);
    const cleanIntegrity = sanitizeInputIntegrity(payload.inputIntegrity);
    const trollCheck = validateTrollKeyLog({
      pranks: trollPranks,
      keyLog: payload.keyLog,
      startedAtMs: startRow.started_at,
      serverNowMs: now,
      maxWallClockLagMs: 60_000,
      clickOnly: rules.clickOnly,
      ...(payload.inputMode ? { inputMode: payload.inputMode } : {}),
      ...(cleanIntegrity ? { inputIntegrity: cleanIntegrity } : {}),
      strictBotHeuristics: true,
    });
    if (!trollCheck.valid) {
      return { ok: false, error: describeValidationRejection(trollCheck.reason ?? 'invalid-log-shape') };
    }
    if (trollCheck.flaggedUnverified) {
      return { ok: false, error: 'Run flagged for anti-cheat review and not posted.' };
    }
    if (!trollCheck.completed || trollCheck.totalTimeMs === null) {
      return { ok: false, error: 'Incomplete score cannot be submitted.' };
    }
    if (rules.limitMs > 0 && trollCheck.totalTimeMs > rules.limitMs + 1500) {
      return { ok: false, error: 'Run exceeded the challenge time limit.' };
    }
    verifiedScore = trollCheck.totalTimeMs;
    verifiedAccuracy = trollCheck.accuracyPct;
  } else {
    const cleanIntegrity = sanitizeInputIntegrity(payload.inputIntegrity);
    const check = validateKeyLog({
      keyLog: payload.keyLog,
      expectedLength: rules.expectedLength,
      startedAtMs: startRow.started_at,
      serverNowMs: now,
      falseStarted: Boolean(payload.falseStarted),
      allowIncomplete: isCountBoard,
      countdownSprint: isCountBoard,
      maxWallClockLagMs: isCountBoard ? undefined : 60_000,
      ...(isCountBoard && rules.limitMs ? { maxKeyTimestampMs: rules.limitMs + 1500 } : {}),
      ...(rules.clickOnly ? { clickOnly: true } : {}),
      ...(payload.inputMode ? { inputMode: payload.inputMode } : {}),
      ...(typeof rules.mistakeStunMs === 'number' ? { mistakeStunMs: rules.mistakeStunMs } : {}),
      ...(cleanIntegrity ? { inputIntegrity: cleanIntegrity } : {}),
      strictBotHeuristics: true,
    });

    if (!check.valid) {
      return { ok: false, error: describeValidationRejection(check.reason) };
    }
    if (check.flaggedUnverified) {
      return { ok: false, error: 'Run flagged for anti-cheat review and not posted.' };
    }
    if (rules.suddenDeath && check.mistakesInLog > 0) {
      return { ok: false, error: 'Sudden Death run failed: zero mistakes required.' };
    }

    if (isCountBoard) {
      verifiedScore = check.reachedIndex >= 1 ? check.reachedIndex : null;
    } else if (check.timeMs !== null) {
      verifiedScore = check.timeMs + check.mistakesInLog * rules.typoTaxMs;
      if (rules.limitMs > 0 && verifiedScore > rules.limitMs + 1500) {
        return { ok: false, error: 'Run exceeded the challenge time limit.' };
      }
    }
    if (verifiedScore === null) {
      return { ok: false, error: 'Incomplete score cannot be submitted.' };
    }
    verifiedAccuracy = check.accuracyPct;
  }

  // Atomic idempotency guard: claim race_receipts FIRST before mutating any score/PB
  const receiptRes = await db
    .prepare('INSERT OR IGNORE INTO race_receipts (race_id, user_id, board_id, created_at) VALUES (?, ?, ?, ?)')
    .bind(raceId, payload.userId, payload.boardId, now)
    .run();
  if ((receiptRes.meta?.changes ?? 0) === 0) {
    return { ok: true, duplicate: true };
  }

  // Consume one-use start receipt
  await db.prepare('DELETE FROM race_starts WHERE race_id = ?').bind(raceId).run();

  // Keep player cosmetic profile fresh (never overwrites rating/wins/cupWins/sprintPb)
  await upsertPlayerProfile(db, {
    userId: payload.userId,
    username: payload.username,
    countryCode: payload.countryCode,
  });

  // Update sprint PB ONLY for verified 26-letter classic sprint runs
  if (rules.eligibleForSprintPb && verifiedScore >= 1500 && verifiedScore <= 120_000) {
    await db
      .prepare(
        `UPDATE players
         SET sprint_pb_ms = CASE
               WHEN sprint_pb_ms IS NULL THEN ?
               ELSE MIN(sprint_pb_ms, ?)
             END,
             updated_at = ?
         WHERE user_id = ?`
      )
      .bind(verifiedScore, verifiedScore, now, payload.userId)
      .run();
  }

  // Save daily board score (highest letter count for Countdown Sprint, fastest best_ms for timed boards)
  if (
    payload.boardId === 'today-solo' ||
    payload.boardId === 'today-1v1' ||
    payload.boardId === 'today-twist' ||
    payload.boardId === 'today-troll'
  ) {
    const scoreUpsertSql = isCountBoard
      ? `INSERT INTO daily_scores (day_key, board_id, user_id, best_ms, accuracy_pct, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(day_key, board_id, user_id) DO UPDATE SET
           best_ms = MAX(daily_scores.best_ms, excluded.best_ms),
           accuracy_pct = CASE WHEN excluded.best_ms >= daily_scores.best_ms THEN excluded.accuracy_pct ELSE daily_scores.accuracy_pct END,
           updated_at = CASE WHEN excluded.best_ms >= daily_scores.best_ms THEN excluded.updated_at ELSE daily_scores.updated_at END`
      : `INSERT INTO daily_scores (day_key, board_id, user_id, best_ms, accuracy_pct, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(day_key, board_id, user_id) DO UPDATE SET
           best_ms = MIN(daily_scores.best_ms, excluded.best_ms),
           accuracy_pct = CASE WHEN excluded.best_ms <= daily_scores.best_ms THEN excluded.accuracy_pct ELSE daily_scores.accuracy_pct END,
           updated_at = CASE WHEN excluded.best_ms <= daily_scores.best_ms THEN excluded.updated_at ELSE daily_scores.updated_at END`;
    await db
      .prepare(scoreUpsertSql)
      .bind(dayKey, payload.boardId, payload.userId, verifiedScore, verifiedAccuracy, now)
      .run();
  }

  void monthKey;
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
  scoreUnit?: 'ms' | 'letters' | undefined;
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
    ...(params.scoreUnit ? { scoreUnit: params.scoreUnit } : {}),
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
  const dayKey = isValidDayKey(opts.dayKey) ? opts.dayKey : getUtcDayKey(Date.now(), null);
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
    const isCountBoard =
      boardId === 'today-solo' && Boolean(getSoloChallengeForDay(dayKey).countdownSprint);
    const orderClause = isCountBoard ? 's.best_ms DESC, s.updated_at ASC' : 's.best_ms ASC, s.updated_at ASC';
    const res = await db
      .prepare(
        `SELECT s.user_id, p.username, p.country_code, p.rating, s.best_ms AS score
         FROM daily_scores s
         INNER JOIN players p ON p.user_id = s.user_id
         WHERE s.day_key = ? AND s.board_id = ? ${scopeFilterSql}
         ORDER BY ${orderClause}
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
      ...(isCountBoard ? { scoreUnit: 'letters' as const } : {}),
      scope,
      scopeValue,
      rawRows: res.results ?? [],
      totalPlayers: countRes?.cnt ?? 0,
      viewerUserId,
      formatDisplay: (val) => formatChallengeScore(val, isCountBoard ? 'letters' : 'ms'),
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

function sanitizePlainText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

export async function saveCustomChallengeD1(
  db: D1Database,
  challenge: CustomChallenge,
  authedUserId?: string
): Promise<
  | { ok: true; challenge: CustomChallenge }
  | { ok: false; status: number; error: string }
> {
  const joinCode = normalizeChallengeJoinCode(challenge.joinCode ?? '');
  if (!joinCode || joinCode.length < 4) {
    return { ok: false, status: 400, error: 'Invalid joinCode.' };
  }
  const now = Date.now();
  const ownerId = authedUserId || challenge.hostUserId;
  if (!ownerId) {
    return { ok: false, status: 401, error: 'Missing challenge owner.' };
  }
  const cleanId = sanitizePlainText(challenge.id, 80);
  if (cleanId.length < 4) {
    return { ok: false, status: 400, error: 'Invalid challenge id.' };
  }

  // Ownership check on existing challenge id or join_code (prevent IDOR overwrite!)
  const existing = await db
    .prepare('SELECT id, join_code, host_user_id FROM custom_challenges WHERE id = ? OR join_code = ? LIMIT 1')
    .bind(cleanId, joinCode)
    .first<{ id: string; join_code: string; host_user_id: string }>();
  if (existing) {
    if (existing.host_user_id !== ownerId) {
      return { ok: false, status: 403, error: 'You cannot overwrite another player’s challenge.' };
    }
    if (existing.id !== cleanId) {
      return { ok: false, status: 409, error: 'That challenge join code is already in use.' };
    }
  }

  const createdAt =
    typeof challenge.createdAt === 'number' &&
    Number.isFinite(challenge.createdAt) &&
    challenge.createdAt > now - 365 * 86_400_000 &&
    challenge.createdAt <= now + 60_000
      ? Math.round(challenge.createdAt)
      : now;
  const dayKey =
    typeof challenge.dayKey === 'string' && isValidDayKey(challenge.dayKey)
      ? challenge.dayKey
      : getUtcDayKey(createdAt, null);
  const rawExpires =
    typeof challenge.expiresAt === 'number' && Number.isFinite(challenge.expiresAt)
      ? Math.round(challenge.expiresAt)
      : createdAt + 7 * 86_400_000;
  const expiresAt = Math.min(createdAt + MAX_CHALLENGE_TTL_MS, Math.max(now + 60_000, rawExpires));

  const safeSeq = Array.isArray(challenge.sequence)
    ? challenge.sequence
        .filter((ch): ch is string => typeof ch === 'string' && /^[A-Z]$/.test(ch))
        .slice(0, 120)
    : [];
  if (safeSeq.length === 0) {
    return { ok: false, status: 400, error: 'Challenge sequence is required.' };
  }

  const safePostUrl =
    typeof challenge.postUrl === 'string' && /^https:\/\//i.test(challenge.postUrl.trim())
      ? challenge.postUrl.trim().slice(0, 300)
      : null;

  const normalized: CustomChallenge = {
    ...challenge,
    id: cleanId,
    hostUserId: ownerId,
    hostUsername: cleanUsername(challenge.hostUsername),
    hostAvatarUrl: null,
    postUrl: safePostUrl,
    joinCode,
    dayKey,
    createdAt,
    expiresAt,
    ruleLabel: sanitizePlainText(challenge.ruleLabel, 60, 'Custom Sprint'),
    ruleDescription: sanitizePlainText(challenge.ruleDescription, 180, ''),
    ...(challenge.customTitle ? { customTitle: sanitizePlainText(challenge.customTitle, 80) } : {}),
    ...(challenge.customDescription
      ? { customDescription: sanitizePlainText(challenge.customDescription, 220) }
      : {}),
    sequence: safeSeq,
    limitMs: clampInt(challenge.limitMs, 3000, 120_000, 30_000),
  };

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
  return { ok: true, challenge: normalized };
}

export async function getCustomChallengeD1(
  db: D1Database,
  codeOrId: string,
  includeExpired = false
): Promise<CustomChallenge | null> {
  const raw = codeOrId.trim();
  if (!raw) return null;
  const code = normalizeChallengeJoinCode(raw);
  const now = Date.now();
  const row = includeExpired
    ? await db
        .prepare('SELECT payload_json FROM custom_challenges WHERE id = ? OR join_code = ? LIMIT 1')
        .bind(raw, code)
        .first<{ payload_json: string }>()
    : await db
        .prepare(
          'SELECT payload_json FROM custom_challenges WHERE (id = ? OR join_code = ?) AND expires_at > ? LIMIT 1'
        )
        .bind(raw, code, now)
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

const SYNC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateSyncCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += SYNC_ALPHABET[bytes[i]! % SYNC_ALPHABET.length];
    if (i === 3) out += '-';
  }
  return out;
}

export function normalizeSyncCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length !== 8) return '';
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}

export async function saveSyncProfileD1(
  db: D1Database,
  userId: string,
  payload: { profile: Record<string, unknown>; settings?: Record<string, unknown> | undefined }
): Promise<{ ok: boolean; syncCode: string; updatedAt: number }> {
  const now = Date.now();
  const existing = await db
    .prepare('SELECT sync_code FROM sync_profiles WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first<{ sync_code: string }>();
  const syncCode = existing?.sync_code || generateSyncCode();
  // Always pin profile.userId to the authenticated userId
  const safeProfile: Record<string, unknown> = {
    ...payload.profile,
    userId,
    username: cleanUsername(
      typeof payload.profile.username === 'string' ? payload.profile.username : undefined
    ),
  };
  const serialized = JSON.stringify({
    profile: safeProfile,
    ...(payload.settings ? { settings: payload.settings } : {}),
  });
  await db
    .prepare(
      `INSERT INTO sync_profiles (sync_code, user_id, payload_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(sync_code) DO UPDATE SET
         payload_json = excluded.payload_json,
         updated_at = excluded.updated_at`
    )
    .bind(syncCode, userId, serialized, now)
    .run();
  return { ok: true, syncCode, updatedAt: now };
}

export async function restoreSyncProfileD1(
  db: D1Database,
  rawCode: string
): Promise<{
  ok: boolean;
  profile?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  updatedAt?: number;
  error?: string;
}> {
  const code = normalizeSyncCode(rawCode);
  if (!code) return { ok: false, error: 'Enter a valid 8-character sync code (XXXX-XXXX).' };
  const row = await db
    .prepare('SELECT payload_json, updated_at FROM sync_profiles WHERE sync_code = ? LIMIT 1')
    .bind(code)
    .first<{ payload_json: string; updated_at: number }>();
  if (!row?.payload_json) {
    return { ok: false, error: 'No saved profile found for that sync code.' };
  }
  try {
    const parsed = JSON.parse(row.payload_json) as {
      profile?: Record<string, unknown>;
      settings?: Record<string, unknown>;
    };
    if (!parsed.profile || typeof parsed.profile !== 'object') {
      return { ok: false, error: 'Saved profile data is invalid.' };
    }
    return {
      ok: true,
      profile: parsed.profile,
      ...(parsed.settings ? { settings: parsed.settings } : {}),
      updatedAt: row.updated_at,
    };
  } catch {
    return { ok: false, error: 'Failed to decode saved profile.' };
  }
}

export type WeeklyLeagueEntry = {
  rank: number;
  userId: string;
  username: string;
  countryCode: string;
  rating: number;
  bestMs: number;
  displayBest: string;
  runs: number;
  isCurrentUser: boolean;
};

export type LivePulseResponse = {
  dayKey: string;
  yesterdayDayKey: string;
  weekKey: string;
  runsToday: number;
  yesterdaySoloTop3: LeaderboardRow[];
  yesterdayDuelTop3: LeaderboardRow[];
  weeklyLeagueTop10: WeeklyLeagueEntry[];
};

function getUtcDateOffsetKey(dayKey: string, deltaDays: number): string {
  const ms = Date.parse(`${dayKey}T00:00:00Z`);
  if (!Number.isFinite(ms)) return dayKey;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function getIsoWeekStartDayKey(dayKey: string): string {
  const ms = Date.parse(`${dayKey}T00:00:00Z`);
  if (!Number.isFinite(ms)) return dayKey;
  const d = new Date(ms);
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = day === 0 ? -6 : 1 - day;
  return new Date(ms + offsetToMonday * 86_400_000).toISOString().slice(0, 10);
}

export async function fetchLivePulseAndWeeklyLeagueD1(
  db: D1Database,
  opts: { dayKey: string; viewerUserId?: string | null | undefined }
): Promise<LivePulseResponse> {
  const dayKey = isValidDayKey(opts.dayKey) ? opts.dayKey : getUtcDayKey(Date.now(), null);
  const yesterdayDayKey = getUtcDateOffsetKey(dayKey, -1);
  const weekStartKey = getIsoWeekStartDayKey(dayKey);
  const viewerUserId = opts.viewerUserId ?? null;

  const queryTop3 = async (targetDay: string, boardId: 'today-solo' | 'today-1v1') => {
    const isCountBoard =
      boardId === 'today-solo' && Boolean(getSoloChallengeForDay(targetDay).countdownSprint);
    const orderClause = isCountBoard ? 's.best_ms DESC, s.updated_at ASC' : 's.best_ms ASC, s.updated_at ASC';
    const res = await db
      .prepare(
        `SELECT s.user_id, p.username, p.country_code, p.rating, s.best_ms AS score
         FROM daily_scores s
         INNER JOIN players p ON p.user_id = s.user_id
         WHERE s.day_key = ? AND s.board_id = ?
         ORDER BY ${orderClause}
         LIMIT 3`
      )
      .bind(targetDay, boardId)
      .all<RawTimedRow>();
    return (res.results ?? []).map((r, idx): LeaderboardRow => ({
      rank: idx + 1,
      userId: r.user_id,
      username: r.username,
      avatarUrl: null,
      countryCode: r.country_code,
      score: r.score,
      displayValue: formatChallengeScore(r.score, isCountBoard ? 'letters' : 'ms'),
      rating: r.rating,
      isCurrentUser: Boolean(viewerUserId && r.user_id === viewerUserId),
    }));
  };

  const [todayCountRow, ySolo, yDuel, weeklyRes] = await Promise.all([
    db
      .prepare('SELECT COUNT(*) AS cnt FROM daily_scores WHERE day_key = ?')
      .bind(dayKey)
      .first<{ cnt: number }>(),
    queryTop3(yesterdayDayKey, 'today-solo'),
    queryTop3(yesterdayDayKey, 'today-1v1'),
    db
      .prepare(
        `SELECT s.user_id, p.username, p.country_code, p.rating,
                MIN(CASE WHEN s.best_ms >= 1500 THEN s.best_ms ELSE NULL END) AS best_ms,
                COUNT(*) AS runs
         FROM daily_scores s
         INNER JOIN players p ON p.user_id = s.user_id
         WHERE s.day_key >= ? AND s.day_key <= ?
         GROUP BY s.user_id
         ORDER BY runs DESC, COALESCE(best_ms, 999999) ASC
         LIMIT 10`
      )
      .bind(weekStartKey, dayKey)
      .all<{
        user_id: string;
        username: string;
        country_code: string;
        rating: number;
        best_ms: number | null;
        runs: number;
      }>(),
  ]);

  const weeklyLeagueTop10: WeeklyLeagueEntry[] = (weeklyRes.results ?? []).map((r, idx) => ({
    rank: idx + 1,
    userId: r.user_id,
    username: r.username,
    countryCode: r.country_code,
    rating: r.rating,
    bestMs: r.best_ms ?? 0,
    displayBest: r.best_ms !== null ? formatMs(r.best_ms) : '—',
    runs: r.runs,
    isCurrentUser: Boolean(viewerUserId && r.user_id === viewerUserId),
  }));

  return {
    dayKey,
    yesterdayDayKey,
    weekKey: `Week of ${weekStartKey}`,
    runsToday: todayCountRow?.cnt ?? 0,
    yesterdaySoloTop3: ySolo,
    yesterdayDuelTop3: yDuel,
    weeklyLeagueTop10,
  };
}

const ALLOWED_METRIC_EVENTS = new Set([
  'page_view',
  'warmup_start',
  'warmup_finish',
  'enter_play',
  'race_finish',
  'beat_link_created',
  'beat_link_opened',
  'share_clicked',
  'sync_saved',
  'sync_restored',
]);

export async function recordDailyMetricEventD1(
  db: D1Database,
  eventName: string
): Promise<boolean> {
  if (!ALLOWED_METRIC_EVENTS.has(eventName)) return false;
  const now = Date.now();
  const dayKey = getUtcDayKey(now, null);
  await db
    .prepare(
      `INSERT INTO daily_metrics (day_key, event_name, count, updated_at)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(day_key, event_name) DO UPDATE SET
         count = daily_metrics.count + 1,
         updated_at = excluded.updated_at`
    )
    .bind(dayKey, eventName, now)
    .run();
  return true;
}

export async function fetchMetricsSummaryD1(
  db: D1Database,
  days = 7
): Promise<Array<{ dayKey: string; events: Record<string, number> }>> {
  const res = await db
    .prepare(
      `SELECT day_key, event_name, count
       FROM daily_metrics
       ORDER BY day_key DESC, event_name ASC
       LIMIT ?`
    )
    .bind(Math.min(200, Math.max(10, days * 12)))
    .all<{ day_key: string; event_name: string; count: number }>();

  const byDay = new Map<string, Record<string, number>>();
  for (const row of res.results ?? []) {
    const bucket = byDay.get(row.day_key) ?? {};
    bucket[row.event_name] = row.count;
    byDay.set(row.day_key, bucket);
  }
  return Array.from(byDay.entries())
    .slice(0, days)
    .map(([dayKey, events]) => ({ dayKey, events }));
}
