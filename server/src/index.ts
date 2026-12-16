import { getUtcDayKey, isValidDayKey } from '../../src/shared/calendar';
import { APP_VERSION, FRIEND_ROOM_CONFIG, GAME_CONFIG } from '../../src/shared/config';
import {
  generateChallengeJoinCode,
  isValidChallengeJoinCode,
  normalizeChallengeJoinCode,
} from '../../src/shared/shareLinks';
import { sanitizeFriendTauntConfig } from '../../src/shared/taunts';
import type {
  CupTournamentView,
  FriendRoomCreateRequest,
  KeyLogEntry,
  QueueType,
  RaceInputMode,
} from '../../src/shared/types';
import {
  describeValidationRejection,
  sanitizeInputIntegrity,
  validateKeyLog,
} from '../../src/shared/validation';
import {
  createRaceStartReceiptD1,
  fetchGlobalBoards,
  fetchLivePulseAndWeeklyLeagueD1,
  fetchMetricsSummaryD1,
  getAuthoritativePlayerStats,
  getCustomChallengeD1,
  listCustomChallengesForUserD1,
  recordDailyMetricEventD1,
  registerOrVerifyDeviceSession,
  restoreSyncProfileD1,
  saveCustomChallengeD1,
  saveSyncProfileD1,
  submitGlobalScore,
  upsertPlayerProfile,
  type PlayerSyncPayload,
  type ScoreSubmitPayload,
} from './d1Store';
import { CupDO } from './CupDO';
import { MatchDO } from './MatchDO';
import { MatchmakerDO } from './MatchmakerDO';
import { RoomDO } from './RoomDO';
import { playerClaimToParticipant } from './matchHelpers';
import {
  MAX_HTTP_BODY_BYTES,
  buildCorsHeaders,
  checkIsolateRateLimit,
  extractBearerToken,
  getClientIp,
  isOriginPermitted,
  issuePlayerToken,
  jsonResponse,
  readBoundedJson,
  readBoundedText,
  safeDecodeURIComponent,
  sanitizePlayerClaim,
  sha256Hex,
  timingSafeEqualStrings,
  verifyPlayerToken,
} from './security';
import type { Env, PlayerClaim, RoomInitPayload } from './types';

export { CupDO, MatchDO, MatchmakerDO, RoomDO };

const VALID_SUBMIT_BOARDS = new Set<ScoreSubmitPayload['boardId']>([
  'today-solo',
  'today-1v1',
  'today-twist',
  'today-troll',
  'sprint',
]);

function sanitizeDayKey(raw: string | null | undefined): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  return isValidDayKey(clean) ? clean : getUtcDayKey(Date.now(), null);
}

function getPreviousDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) return getUtcDayKey(Date.now() - 86_400_000, null);
  return new Date(Date.UTC(y, m - 1, d) - 86_400_000).toISOString().slice(0, 10);
}

function sanitizeCupDayKey(raw: string | null | undefined): string {
  const today = getUtcDayKey(Date.now(), null);
  const yesterday = getPreviousDayKey(today);
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (clean === today || clean === yesterday) return clean;
  return today;
}

async function enrichClaimFromD1(env: Env, claim: PlayerClaim): Promise<PlayerClaim> {
  if (!env.DB) {
    return { ...claim, rating: GAME_CONFIG.defaultElo };
  }
  try {
    const stats = await getAuthoritativePlayerStats(env.DB, claim.userId);
    if (stats) {
      return {
        ...claim,
        rating: stats.rating,
      };
    }
  } catch {
    // Fall back to default Elo on transient read failure
  }
  return { ...claim, rating: GAME_CONFIG.defaultElo };
}

function rateLimitResponse(
  retryAfterSec: number,
  request: Request,
  env: Env
): Response {
  const res = jsonResponse(
    { error: 'Too many requests. Please slow down and try again.' },
    429,
    request,
    env
  );
  res.headers.set('Retry-After', String(retryAfterSec));
  return res;
}

function sanitizeRoomCode(raw: string): string | null {
  const clean = normalizeChallengeJoinCode(raw);
  if (clean.length !== FRIEND_ROOM_CONFIG.codeLength || !/^[A-Z0-9]+$/.test(clean)) {
    return null;
  }
  return clean;
}

function sanitizeMatchId(raw: string): string | null {
  const clean = raw.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(clean)) return null;
  return clean;
}

async function forwardJson(
  res: Response,
  request: Request,
  env: Env
): Promise<Response> {
  const data = await res.json().catch(() => ({ error: 'Invalid upstream JSON' }));
  return jsonResponse(data, res.status, request, env);
}

async function requireAuthUser(request: Request, env: Env): Promise<string | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  const claims = await verifyPlayerToken(token, env, request.url);
  return claims?.userId ?? null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handleRequest(request, env);
    } catch {
      return jsonResponse({ error: 'Internal server error.' }, 500, request, env);
    }
  },
};

async function handleRequest(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const isWs = request.headers.get('Upgrade') === 'websocket';
    const clientIp = getClientIp(request);

    if (!isOriginPermitted(request, env, isWs)) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, request, env);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: buildCorsHeaders(request, env),
      });
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      return jsonResponse(
        {
          ok: true,
          service: 'atoz-web-api',
          version: APP_VERSION,
          d1Bound: Boolean(env.DB),
          serverNow: Date.now(),
        },
        200,
        request,
        env
      );
    }

    // D1 Global Profile Sync (cosmetic fields only — never trusts rating/wins/cupWins/PB)
    if (url.pathname === '/api/profile/sync' && request.method === 'POST') {
      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);
      const rl = checkIsolateRateLimit(`profile:${userId}`, 30, 60_000);
      if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, request, env);
      if (!env.DB) return jsonResponse({ ok: false, skipped: true }, 200, request, env);
      const parsed = await readBoundedJson<Partial<PlayerSyncPayload>>(request, 4096);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
      const res = await upsertPlayerProfile(env.DB, {
        userId,
        username: parsed.data.username ?? 'Player',
        countryCode: parsed.data.countryCode,
      });
      return jsonResponse(res, 200, request, env);
    }

    // D1 Server-Anchored Race Start Receipt
    if (url.pathname === '/api/races/start' && request.method === 'POST') {
      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);
      const rl = checkIsolateRateLimit(`race-start:${userId}`, 60, 60_000);
      if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, request, env);
      if (!env.DB) return jsonResponse({ ok: false, skipped: true }, 200, request, env);
      const parsed = await readBoundedJson<{
        raceId?: string;
        boardId?: ScoreSubmitPayload['boardId'];
        dayKey?: string;
      }>(request, 2048);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
      if (!parsed.data.boardId || !VALID_SUBMIT_BOARDS.has(parsed.data.boardId)) {
        return jsonResponse({ error: 'Invalid boardId.' }, 400, request, env);
      }
      const receipt = await createRaceStartReceiptD1(env.DB, {
        userId,
        raceId: parsed.data.raceId,
        boardId: parsed.data.boardId,
        dayKey: parsed.data.dayKey,
      });
      return jsonResponse(receipt, 200, request, env);
    }

    // D1 Global Verified Score Submission
    if (url.pathname === '/api/scores/submit' && request.method === 'POST') {
      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);
      const rl = checkIsolateRateLimit(`score:${userId}`, 30, 60_000);
      if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, request, env);
      if (!env.DB) return jsonResponse({ ok: false, skipped: true }, 200, request, env);
      const parsed = await readBoundedJson<Partial<ScoreSubmitPayload>>(request, 16384);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
      if (!parsed.data.raceId || !parsed.data.boardId) {
        return jsonResponse({ error: 'Missing raceId or boardId.' }, 400, request, env);
      }
      if (!VALID_SUBMIT_BOARDS.has(parsed.data.boardId)) {
        return jsonResponse({ error: 'Invalid boardId.' }, 400, request, env);
      }
      const res = await submitGlobalScore(env.DB, {
        userId,
        username: parsed.data.username ?? 'Player',
        countryCode: parsed.data.countryCode,
        raceId: parsed.data.raceId,
        boardId: parsed.data.boardId,
        dayKey: parsed.data.dayKey ?? getUtcDayKey(Date.now(), null),
        monthKey: parsed.data.monthKey ?? getUtcDayKey(Date.now(), null).slice(0, 7),
        keyLog: parsed.data.keyLog,
        inputMode: parsed.data.inputMode,
        inputIntegrity: sanitizeInputIntegrity(parsed.data.inputIntegrity),
        falseStarted: parsed.data.falseStarted,
      });
      return jsonResponse(res, res.ok ? 200 : 400, request, env);
    }

    // D1 Global Leaderboards (all 9 tabs, world/continent/country scope)
    if (url.pathname === '/api/boards' && request.method === 'GET') {
      if (!env.DB) return jsonResponse({ error: 'Database unavailable.' }, 503, request, env);
      const authedUser = await requireAuthUser(request, env);
      const viewerUserId = authedUser ?? url.searchParams.get('userId');
      const dayKey = url.searchParams.get('dayKey') ?? new Date().toISOString().slice(0, 10);
      const monthKey = url.searchParams.get('monthKey') ?? dayKey.slice(0, 7);
      const scopeRaw = url.searchParams.get('scope') ?? 'world';
      const scope =
        scopeRaw === 'country' || scopeRaw === 'continent' ? scopeRaw : 'world';
      const countryCode = url.searchParams.get('countryCode') ?? undefined;
      const boards = await fetchGlobalBoards(env.DB, {
        dayKey,
        monthKey,
        scope,
        countryCode,
        viewerUserId,
      });
      return jsonResponse({ boards, serverNow: Date.now() }, 200, request, env);
    }

    // D1 Live Pulse, Yesterday's Champions & Weekly Speed League
    if (url.pathname === '/api/pulse' && request.method === 'GET') {
      if (!env.DB) return jsonResponse({ error: 'Database unavailable.' }, 503, request, env);
      const authedUser = await requireAuthUser(request, env);
      const viewerUserId = authedUser ?? url.searchParams.get('userId');
      const dayKey = url.searchParams.get('dayKey') ?? new Date().toISOString().slice(0, 10);
      const pulse = await fetchLivePulseAndWeeklyLeagueD1(env.DB, { dayKey, viewerUserId });
      return jsonResponse({ pulse, serverNow: Date.now() }, 200, request, env);
    }

    // D1 Cross-Device Sync Code Save & Restore
    if (url.pathname === '/api/sync/save' && request.method === 'POST') {
      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);
      const rl = checkIsolateRateLimit(`sync-save:${userId}`, 10, 60_000);
      if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, request, env);
      if (!env.DB) return jsonResponse({ error: 'Database unavailable.' }, 503, request, env);
      const parsed = await readBoundedJson<{
        profile?: Record<string, unknown>;
        settings?: Record<string, unknown>;
      }>(request, 32768);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
      if (!parsed.data.profile || typeof parsed.data.profile !== 'object' || Array.isArray(parsed.data.profile)) {
        return jsonResponse({ error: 'Missing profile payload.' }, 400, request, env);
      }
      if (
        parsed.data.settings !== undefined &&
        (!parsed.data.settings || typeof parsed.data.settings !== 'object' || Array.isArray(parsed.data.settings))
      ) {
        return jsonResponse({ error: 'Invalid settings payload.' }, 400, request, env);
      }
      const res = await saveSyncProfileD1(env.DB, userId, {
        profile: parsed.data.profile,
        settings: parsed.data.settings,
      });
      void recordDailyMetricEventD1(env.DB, 'sync_saved').catch(() => undefined);
      return jsonResponse(res, 200, request, env);
    }

    if (url.pathname === '/api/sync/restore' && request.method === 'POST') {
      const rl = checkIsolateRateLimit(`sync-restore:${clientIp}`, 10, 60_000);
      if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, request, env);
      if (!env.DB) return jsonResponse({ error: 'Database unavailable.' }, 503, request, env);
      const parsed = await readBoundedJson<{ syncCode?: string }>(request, 1024);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
      const res = await restoreSyncProfileD1(env.DB, parsed.data.syncCode ?? '');
      if (res.ok) {
        void recordDailyMetricEventD1(env.DB, 'sync_restored').catch(() => undefined);
      }
      return jsonResponse(res, res.ok ? 200 : 404, request, env);
    }

    // Privacy-first Anonymous Funnel Metrics
    if (url.pathname === '/api/metrics/event' && request.method === 'POST') {
      const rl = checkIsolateRateLimit(`metrics:${clientIp}`, 60, 60_000);
      if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, request, env);
      if (!env.DB) return jsonResponse({ ok: false }, 200, request, env);
      const parsed = await readBoundedJson<{ event?: string }>(request, 512);
      if (!parsed.ok || !parsed.data.event) {
        return jsonResponse({ ok: false }, 400, request, env);
      }
      const recorded = await recordDailyMetricEventD1(env.DB, parsed.data.event);
      return jsonResponse({ ok: recorded }, 200, request, env);
    }

    if (url.pathname === '/api/metrics/summary' && request.method === 'GET') {
      const expectedAdmin = env.ADMIN_SECRET?.trim() ?? '';
      const providedAdmin = request.headers.get('X-Admin-Secret')?.trim() ?? '';
      if (
        expectedAdmin.length < 16 ||
        !providedAdmin ||
        !timingSafeEqualStrings(expectedAdmin, providedAdmin)
      ) {
        return jsonResponse({ error: 'Route not found.' }, 404, request, env);
      }
      if (!env.DB) return jsonResponse({ days: [] }, 200, request, env);
      const daysParam = Number(url.searchParams.get('days') ?? '7');
      const days = Number.isFinite(daysParam) ? Math.max(1, Math.min(30, Math.round(daysParam))) : 7;
      const summary = await fetchMetricsSummaryD1(env.DB, days);
      return jsonResponse({ days: summary, serverNow: Date.now() }, 200, request, env);
    }

    // D1 Cross-Device Custom Challenges
    if (url.pathname === '/api/challenges' && request.method === 'POST') {
      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);
      const rl = checkIsolateRateLimit(`challenges:${userId}`, 20, 60_000);
      if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, request, env);
      if (!env.DB) return jsonResponse({ error: 'Database unavailable.' }, 503, request, env);
      const parsed = await readBoundedJson<{ challenge?: import('../../src/shared/types').CustomChallenge }>(
        request,
        32768
      );
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
      const ch = parsed.data.challenge;
      if (!ch || !ch.id || !ch.joinCode || ch.hostUserId !== userId) {
        return jsonResponse({ error: 'Invalid challenge payload.' }, 400, request, env);
      }
      const saved = await saveCustomChallengeD1(env.DB, ch, userId);
      if (!saved.ok) {
        return jsonResponse({ error: saved.error }, saved.status, request, env);
      }
      return jsonResponse({ challenge: saved.challenge }, 201, request, env);
    }

    if (url.pathname === '/api/challenges/mine' && request.method === 'GET') {
      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);
      if (!env.DB) return jsonResponse({ challenges: [] }, 200, request, env);
      const challenges = await listCustomChallengesForUserD1(env.DB, userId);
      return jsonResponse({ challenges }, 200, request, env);
    }

    const challengeRoute = /^\/api\/challenges\/([^/]+)(\/attempt)?$/.exec(url.pathname);
    if (challengeRoute) {
      if (!env.DB) return jsonResponse({ error: 'Database unavailable.' }, 503, request, env);
      const decodedKey = safeDecodeURIComponent(challengeRoute[1]!);
      if (!decodedKey) return jsonResponse({ error: 'Invalid challenge key.' }, 400, request, env);
      const key = decodedKey.trim();
      const sub = challengeRoute[2] ?? '';

      if (!sub && request.method === 'GET') {
        const challenge = await getCustomChallengeD1(env.DB, key);
        if (!challenge) return jsonResponse({ error: 'Challenge not found.' }, 404, request, env);
        return jsonResponse({ challenge }, 200, request, env);
      }

      if (sub === '/attempt' && request.method === 'POST') {
        const userId = await requireAuthUser(request, env);
        if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);
        const rl = checkIsolateRateLimit(`challenge-attempt:${userId}`, 30, 60_000);
        if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, request, env);
        const existing = await getCustomChallengeD1(env.DB, key);
        if (!existing) return jsonResponse({ error: 'Challenge not found.' }, 404, request, env);
        const parsed = await readBoundedJson<{
          entry?: import('../../src/shared/types').CustomChallengeEntry;
          participant?: import('../../src/shared/types').CustomChallengeParticipant;
          keyLog?: KeyLogEntry[];
          inputMode?: RaceInputMode;
          inputIntegrity?: unknown;
          falseStarted?: boolean;
        }>(request, 32768);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);

        const updated: import('../../src/shared/types').CustomChallenge = { ...existing };
        const now = Date.now();
        let validatedMs: number | null = null;
        let validatedAccuracy = 100;

        if (parsed.data.entry) {
          const ent = parsed.data.entry;
          if (ent.userId !== userId) {
            return jsonResponse({ error: 'Entry user does not match token.' }, 403, request, env);
          }
          if (ent.bestTimeMs !== null) {
            const effectiveKeyLog =
              Array.isArray(parsed.data.keyLog) && parsed.data.keyLog.length > 0
                ? parsed.data.keyLog
                : Array.isArray(ent.keyLog) && ent.keyLog.length > 0
                  ? ent.keyLog
                  : null;
            if (!effectiveKeyLog) {
              return jsonResponse(
                { error: 'Verified keystroke log is required for completed challenge attempts.' },
                400,
                request,
                env
              );
            }
            const lastT = effectiveKeyLog[effectiveKeyLog.length - 1]?.[1] ?? 0;
            const firstT = effectiveKeyLog[0]?.[1] ?? 0;
            const cleanIntegrity = sanitizeInputIntegrity(parsed.data.inputIntegrity);
            const check = validateKeyLog({
              keyLog: effectiveKeyLog,
              expectedLength: existing.sequence.length,
              startedAtMs: Math.max(0, now - Math.max(lastT, firstT)),
              serverNowMs: now,
              falseStarted: Boolean(parsed.data.falseStarted),
              clickOnly: Boolean(existing.clickOnly || existing.mirrored),
              ...(parsed.data.inputMode ? { inputMode: parsed.data.inputMode } : {}),
              ...(cleanIntegrity ? { inputIntegrity: cleanIntegrity } : {}),
              strictBotHeuristics: true,
            });
            if (!check.valid) {
              return jsonResponse(
                { error: describeValidationRejection(check.reason) },
                400,
                request,
                env
              );
            }
            if (check.flaggedUnverified) {
              return jsonResponse(
                { error: 'Attempt flagged for anti-cheat review and not posted.' },
                400,
                request,
                env
              );
            }
            if (existing.suddenDeath && check.mistakesInLog > 0) {
              return jsonResponse(
                { error: 'Sudden Death challenge requires zero mistakes.' },
                400,
                request,
                env
              );
            }
            if (check.timeMs === null || check.timeMs > existing.limitMs + 1500) {
              return jsonResponse(
                { error: 'Attempt exceeded the challenge time limit.' },
                400,
                request,
                env
              );
            }
            validatedMs = check.timeMs;
            validatedAccuracy = check.accuracyPct;
          }

          const cleanEntry: import('../../src/shared/types').CustomChallengeEntry = {
            ...ent,
            userId,
            avatarUrl: null,
            bestTimeMs: validatedMs,
            completed: validatedMs !== null,
            beatHost: Boolean(
              validatedMs !== null &&
                existing.hostTimeMs !== null &&
                validatedMs < existing.hostTimeMs
            ),
            accuracyPct: validatedMs !== null ? validatedAccuracy : ent.accuracyPct,
            updatedAt: now,
          };

          const prevList = updated.entries ?? [];
          const others = prevList.filter((e) => e.userId !== userId);
          const prevMine = prevList.find((e) => e.userId === userId);
          const bestMine =
            prevMine &&
            prevMine.bestTimeMs !== null &&
            (cleanEntry.bestTimeMs === null || prevMine.bestTimeMs <= cleanEntry.bestTimeMs)
              ? {
                  ...prevMine,
                  updatedAt: now,
                }
              : cleanEntry;
          updated.entries = [...others, bestMine].slice(-200);
          if (existing.hostUserId === userId && bestMine.bestTimeMs !== null) {
            if (updated.hostTimeMs === null || bestMine.bestTimeMs < updated.hostTimeMs) {
              updated.hostTimeMs = bestMine.bestTimeMs;
            }
          }
        }

        if (parsed.data.participant && parsed.data.participant.userId === userId) {
          updated.participants = {
            ...(updated.participants ?? {}),
            [userId]: {
              ...parsed.data.participant,
              userId,
              avatarUrl: null,
            },
          };
        }

        const saved = await saveCustomChallengeD1(env.DB, updated, existing.hostUserId);
        if (!saved.ok) {
          return jsonResponse({ error: saved.error }, saved.status, request, env);
        }
        return jsonResponse({ challenge: saved.challenge }, 200, request, env);
      }
    }

    // Session token minting (device-secret bound via D1 so existing userIds cannot be hijacked)
    if (url.pathname === '/api/session' && request.method === 'POST') {
      const rl = checkIsolateRateLimit(`session:${clientIp}`, 20, 60_000);
      if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec, request, env);
      const parsed = await readBoundedJson<{ player?: unknown; deviceSecret?: unknown }>(request, 4096);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
      const claim = sanitizePlayerClaim(parsed.data.player ?? parsed.data);
      if (!claim) return jsonResponse({ error: 'Invalid player claim.' }, 400, request, env);

      const rawSecret =
        typeof parsed.data.deviceSecret === 'string' ? parsed.data.deviceSecret.trim() : '';
      if (rawSecret.length < 16 || rawSecret.length > 128) {
        return jsonResponse({ error: 'Valid deviceSecret is required.' }, 400, request, env);
      }

      if (env.DB) {
        const secretHash = await sha256Hex(`${claim.userId}:${rawSecret}`);
        const reg = await registerOrVerifyDeviceSession(env.DB, {
          userId: claim.userId,
          username: claim.username,
          countryCode: claim.countryCode,
          deviceSecretHash: secretHash,
        });
        if (!reg.ok) {
          return jsonResponse({ error: reg.error }, reg.status, request, env);
        }
      }

      const token = await issuePlayerToken(claim.userId, env, request.url);
      return jsonResponse({ token, userId: claim.userId, serverNow: Date.now() }, 200, request, env);
    }

    // Matchmaker routes
    if (url.pathname.startsWith('/api/queue/')) {
      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);
      const stub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global'));

      if (url.pathname === '/api/queue/join' && request.method === 'POST') {
        const parsed = await readBoundedJson<{ queue?: QueueType; player?: unknown; away?: boolean }>(request, 4096);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
        const claim = sanitizePlayerClaim(parsed.data.player);
        if (!claim || claim.userId !== userId) {
          return jsonResponse({ error: 'Player claim does not match token.' }, 403, request, env);
        }
        const authClaim = await enrichClaimFromD1(env, claim);
        const doRes = await stub.fetch('http://do/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            queue: parsed.data.queue,
            participant: playerClaimToParticipant(authClaim),
            ...(typeof parsed.data.away === 'boolean' ? { away: parsed.data.away } : {}),
          }),
        });
        return forwardJson(doRes, request, env);
      }

      if (url.pathname === '/api/queue/status' && request.method === 'GET') {
        const away = url.searchParams.get('away');
        const targetUrl = away !== null ? `http://do/status?away=${encodeURIComponent(away)}` : 'http://do/status';
        const doRes = await stub.fetch(targetUrl, {
          method: 'GET',
          headers: { 'X-Verified-User': userId },
        });
        return forwardJson(doRes, request, env);
      }

      if (url.pathname === '/api/queue/accept-bot' && request.method === 'POST') {
        const parsed = await readBoundedJson<{ queue?: QueueType; player?: unknown }>(request, 4096);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
        const claim = parsed.data.player ? sanitizePlayerClaim(parsed.data.player) : null;
        if (claim && claim.userId !== userId) {
          return jsonResponse({ error: 'Player claim does not match token.' }, 403, request, env);
        }
        const authClaim = claim ? await enrichClaimFromD1(env, claim) : null;
        const doRes = await stub.fetch('http://do/accept-bot', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Verified-User': userId,
          },
          body: JSON.stringify({
            queue: parsed.data.queue,
            ...(authClaim ? { participant: playerClaimToParticipant(authClaim) } : {}),
          }),
        });
        return forwardJson(doRes, request, env);
      }

      if (url.pathname === '/api/queue/leave' && request.method === 'POST') {
        const doRes = await stub.fetch('http://do/leave', {
          method: 'POST',
          headers: { 'X-Verified-User': userId },
        });
        return forwardJson(doRes, request, env);
      }
    }

    // Friend room creation
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);

      const parsed = await readBoundedJson<FriendRoomCreateRequest & { player?: unknown }>(request, 4096);
      if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
      const claim = sanitizePlayerClaim(parsed.data.player);
      if (!claim || claim.userId !== userId) {
        return jsonResponse({ error: 'Player claim does not match token.' }, 403, request, env);
      }
      const authClaim = await enrichClaimFromD1(env, claim);

      const sequenceMode =
        parsed.data.sequenceMode === 'reverse' || parsed.data.sequenceMode === 'shuffled'
          ? parsed.data.sequenceMode
          : 'classic';
      const seriesFormat: 3 | 5 = parsed.data.seriesFormat === 5 ? 5 : 3;
      const tauntRes = sanitizeFriendTauntConfig(parsed.data.taunts);
      if (!tauntRes.ok) {
        return jsonResponse({ error: tauntRes.error }, 400, request, env);
      }

      for (let attempt = 0; attempt < 4; attempt++) {
        const fullCode = generateChallengeJoinCode();
        const code = fullCode.slice(0, FRIEND_ROOM_CONFIG.codeLength);
        if (!isValidChallengeJoinCode(fullCode)) continue;
        const payload: RoomInitPayload = {
          code,
          host: playerClaimToParticipant(authClaim),
          sequenceMode,
          seriesFormat,
          taunts: tauntRes.value,
        };
        const stub = env.ROOM.get(env.ROOM.idFromName(code));
        const res = await stub.fetch('http://do/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.status === 409) continue;
        const body = (await res.json()) as { room?: unknown; error?: string };
        return jsonResponse(body.room ?? body, res.status, request, env);
      }
      return jsonResponse({ error: 'Unable to allocate room code.' }, 503, request, env);
    }

    // Room sub-routes: /api/rooms/:code(/join|/leave|/ghost|/ws)
    const roomMatch = /^\/api\/rooms\/([^/]+)(\/join|\/leave|\/ghost|\/ws)?$/.exec(url.pathname);
    if (roomMatch) {
      const decodedRoom = safeDecodeURIComponent(roomMatch[1]!);
      const code = decodedRoom ? sanitizeRoomCode(decodedRoom) : null;
      if (!code) return jsonResponse({ error: 'Invalid room code.' }, 400, request, env);
      const sub = roomMatch[2] ?? '';
      const stub = env.ROOM.get(env.ROOM.idFromName(code));

      if (sub === '/ws' && isWs) {
        return stub.fetch(new Request('http://do/ws', request));
      }

      if (!sub && request.method === 'GET') {
        const authedViewer = await requireAuthUser(request, env);
        const headers: Record<string, string> = {};
        if (authedViewer) headers['X-Verified-User'] = authedViewer;
        const doRes = await stub.fetch('http://do/status', { headers });
        return forwardJson(doRes, request, env);
      }

      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);

      if (sub === '/leave' && request.method === 'POST') {
        const doRes = await stub.fetch('http://do/leave', {
          method: 'POST',
          headers: { 'X-Verified-User': userId },
        });
        return forwardJson(doRes, request, env);
      }

      if (sub === '/ghost' && request.method === 'POST') {
        const bodyRes = await readBoundedText(request, MAX_HTTP_BODY_BYTES);
        if (!bodyRes.ok) return jsonResponse({ error: bodyRes.error }, bodyRes.status, request, env);
        const doRes = await stub.fetch('http://do/ghost', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Verified-User': userId,
          },
          body: bodyRes.text || '{}',
        });
        return forwardJson(doRes, request, env);
      }

      if (sub === '/join' && request.method === 'POST') {
        const parsed = await readBoundedJson<{ player?: unknown }>(request, 4096);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
        const claim = sanitizePlayerClaim(parsed.data.player);
        if (!claim || claim.userId !== userId) {
          return jsonResponse({ error: 'Player claim does not match token.' }, 403, request, env);
        }
        const authClaim = await enrichClaimFromD1(env, claim);
        const doRes = await stub.fetch('http://do/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ guest: playerClaimToParticipant(authClaim) }),
        });
        return forwardJson(doRes, request, env);
      }
    }

    // Match sub-routes: /api/matches/:matchId(/*)
    const matchRoute = /^\/api\/matches\/([^/]+)(\/[a-z-]+)?$/.exec(url.pathname);
    if (matchRoute) {
      const decodedMatch = safeDecodeURIComponent(matchRoute[1]!);
      const matchId = decodedMatch ? sanitizeMatchId(decodedMatch) : null;
      if (!matchId) return jsonResponse({ error: 'Invalid match ID.' }, 400, request, env);
      const action = matchRoute[2] ?? '';
      const stub = env.MATCH.get(env.MATCH.idFromName(matchId));

      if (action === '/ws' && isWs) {
        return stub.fetch(new Request('http://do/ws', request));
      }

      const userId = await requireAuthUser(request, env);
      if (!userId) return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);

      if (!action && request.method === 'GET') {
        const doRes = await stub.fetch('http://do/state', {
          headers: { 'X-Verified-User': userId },
        });
        return forwardJson(doRes, request, env);
      }

      const allowedActions = new Set([
        '/ready',
        '/presence',
        '/progress',
        '/heartbeat',
        '/finish-round',
        '/forfeit',
        '/emote',
        '/rematch',
      ]);
      if (allowedActions.has(action) && request.method === 'POST') {
        const bodyRes = await readBoundedText(request, MAX_HTTP_BODY_BYTES);
        if (!bodyRes.ok) return jsonResponse({ error: bodyRes.error }, bodyRes.status, request, env);
        const doRes = await stub.fetch(`http://do${action}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Verified-User': userId,
          },
          body: bodyRes.text || '{}',
        });
        return forwardJson(doRes, request, env);
      }
    }

    // Daily Cup routes (/api/cup/*) backed by SQLite Durable Object per dayKey
    if (url.pathname.startsWith('/api/cup/')) {
      const authToken = extractBearerToken(request);
      const claims = authToken ? await verifyPlayerToken(authToken, env, request.url) : null;
      const verifiedUserId = claims?.userId ?? null;

      const attachYesterdayChamp = async (
        dk: string,
        cup: CupTournamentView | undefined
      ): Promise<void> => {
        if (!cup || cup.yesterdayChampion) return;
        try {
          const yKey = getPreviousDayKey(dk);
          const yStub = env.CUP.get(env.CUP.idFromName(yKey));
          const yRes = await yStub.fetch(`http://do/summary?dayKey=${encodeURIComponent(yKey)}`);
          if (yRes.ok) {
            const yBody = (await yRes.json()) as {
              champion?: CupTournamentView['yesterdayChampion'];
            };
            if (yBody?.champion) {
              cup.yesterdayChampion = yBody.champion;
            }
          }
        } catch {
          // Optional yesterday lookup
        }
      };

      if (url.pathname === '/api/cup/state' && request.method === 'GET') {
        const dk = sanitizeCupDayKey(url.searchParams.get('dayKey'));
        const stub = env.CUP.get(env.CUP.idFromName(dk));
        const headers: Record<string, string> = {};
        if (verifiedUserId) headers['X-Verified-User'] = verifiedUserId;
        const doRes = await stub.fetch(`http://do/state?dayKey=${encodeURIComponent(dk)}`, {
          headers,
        });
        const data = (await doRes.json().catch(() => null)) as {
          cup?: CupTournamentView;
          serverNow?: number;
          error?: string;
        } | null;
        if (doRes.ok && data?.cup) {
          await attachYesterdayChamp(dk, data.cup);
        }
        return jsonResponse(data ?? { error: 'Cup unavailable.' }, doRes.status, request, env);
      }

      if (!verifiedUserId) {
        return jsonResponse({ error: 'Bearer token required.' }, 401, request, env);
      }

      if (url.pathname === '/api/cup/join' && request.method === 'POST') {
        const parsed = await readBoundedJson<{ dayKey?: string; player?: unknown }>(request, 4096);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
        const dk = sanitizeCupDayKey(parsed.data.dayKey);
        const claim = sanitizePlayerClaim(parsed.data.player);
        if (!claim || claim.userId !== verifiedUserId) {
          return jsonResponse({ error: 'Player claim does not match token.' }, 403, request, env);
        }
        const authClaim = await enrichClaimFromD1(env, claim);
        const stub = env.CUP.get(env.CUP.idFromName(dk));
        const doRes = await stub.fetch(`http://do/join?dayKey=${encodeURIComponent(dk)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Verified-User': verifiedUserId,
          },
          body: JSON.stringify({ player: authClaim }),
        });
        const data = (await doRes.json().catch(() => null)) as {
          cup?: CupTournamentView;
          serverNow?: number;
          error?: string;
        } | null;
        if (doRes.ok && data?.cup) {
          await attachYesterdayChamp(dk, data.cup);
        }
        return jsonResponse(data ?? { error: 'Cup unavailable.' }, doRes.status, request, env);
      }

      if (url.pathname === '/api/cup/match/start' && request.method === 'POST') {
        const parsed = await readBoundedJson<{ dayKey?: string; matchId?: string }>(request, 1024);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
        const dk = sanitizeCupDayKey(parsed.data.dayKey);
        const stub = env.CUP.get(env.CUP.idFromName(dk));
        const doRes = await stub.fetch(`http://do/match/start?dayKey=${encodeURIComponent(dk)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Verified-User': verifiedUserId,
          },
          body: JSON.stringify({ matchId: parsed.data.matchId }),
        });
        return forwardJson(doRes, request, env);
      }

      if (url.pathname === '/api/cup/match/state' && request.method === 'GET') {
        const dk = sanitizeCupDayKey(url.searchParams.get('dayKey'));
        const matchId = url.searchParams.get('matchId') ?? '';
        const stub = env.CUP.get(env.CUP.idFromName(dk));
        const doRes = await stub.fetch(
          `http://do/match/state?dayKey=${encodeURIComponent(dk)}&matchId=${encodeURIComponent(matchId)}`,
          { headers: { 'X-Verified-User': verifiedUserId } }
        );
        return forwardJson(doRes, request, env);
      }

      if (
        (url.pathname === '/api/cup/match/ready' ||
          url.pathname === '/api/cup/match/start-round' ||
          url.pathname === '/api/cup/match/finish-round' ||
          url.pathname === '/api/cup/match/abandon') &&
        request.method === 'POST'
      ) {
        const parsed = await readBoundedJson<Record<string, unknown>>(request, 32768);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status, request, env);
        const dk = sanitizeCupDayKey(parsed.data.dayKey as string | undefined);
        const subAction = url.pathname.replace('/api/cup', '');
        const stub = env.CUP.get(env.CUP.idFromName(dk));
        const doRes = await stub.fetch(`http://do${subAction}?dayKey=${encodeURIComponent(dk)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Verified-User': verifiedUserId,
          },
          body: JSON.stringify(parsed.data),
        });
        if (url.pathname === '/api/cup/match/finish-round' && doRes.ok) {
          const data = (await doRes.json().catch(() => null)) as {
            finishResponse?: { cup?: CupTournamentView };
          } | null;
          if (data?.finishResponse?.cup) {
            await attachYesterdayChamp(dk, data.finishResponse.cup);
          }
          return jsonResponse(data ?? { error: 'Cup unavailable.' }, doRes.status, request, env);
        }
        return forwardJson(doRes, request, env);
      }

      if (url.pathname === '/api/cup/watch' && request.method === 'GET') {
        const dk = sanitizeCupDayKey(url.searchParams.get('dayKey'));
        const matchId = url.searchParams.get('matchId') ?? '';
        const stub = env.CUP.get(env.CUP.idFromName(dk));
        const doRes = await stub.fetch(
          `http://do/watch?dayKey=${encodeURIComponent(dk)}&matchId=${encodeURIComponent(matchId)}`,
          { headers: { 'X-Verified-User': verifiedUserId } }
        );
        return forwardJson(doRes, request, env);
      }
    }

    return jsonResponse({ error: 'Route not found.' }, 404, request, env);
}
