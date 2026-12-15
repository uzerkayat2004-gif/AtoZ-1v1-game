import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateKeyLog } from '../src/shared/validation';
import { localStore } from '../src/client/engine/localStore';
import {
  checkIsolateRateLimit,
  issuePlayerToken,
  safeDecodeURIComponent,
  sha256Hex,
  timingSafeEqualStrings,
  verifyPlayerToken,
} from '../server/src/security';
import { validateMatchRoundSubmission } from '../server/src/matchHelpers';
import { resolveServerBoardRules } from '../server/src/d1Store';
import type { Env } from '../server/src/types';
import type { KeyLogEntry, MatchState } from '../src/shared/types';

function makeValidLog(len: number, stepMs = 180): KeyLogEntry[] {
  return Array.from({ length: len }, (_, i) => [i, (i + 1) * stepMs, true] as const);
}

describe('Pre-Release Security & Hardening Suite', () => {
  it('P0-2: fails closed when TOKEN_SECRET is missing or short on non-localhost URLs', async () => {
    const prodEnv = { TOKEN_SECRET: '' } as unknown as Env;
    await expect(
      issuePlayerToken('guest-1234', prodEnv, 'https://atoz-1v1.streamlaughs.workers.dev/api/session')
    ).rejects.toThrow(/TOKEN_SECRET/);

    const shortEnv = { TOKEN_SECRET: 'too-short' } as unknown as Env;
    await expect(
      issuePlayerToken('guest-1234', shortEnv, 'https://atoz-1v1.streamlaughs.workers.dev/api/session')
    ).rejects.toThrow(/TOKEN_SECRET/);

    const validEnv = {
      TOKEN_SECRET: 'a'.repeat(48),
    } as unknown as Env;
    const token = await issuePlayerToken(
      'guest-1234',
      validEnv,
      'https://atoz-1v1.streamlaughs.workers.dev/api/session'
    );
    const verified = await verifyPlayerToken(
      token,
      validEnv,
      'https://atoz-1v1.streamlaughs.workers.dev/api/boards'
    );
    expect(verified?.userId).toBe('guest-1234');

    // Localhost dev fallback still works explicitly on localhost only
    const localToken = await issuePlayerToken('guest-local', prodEnv, 'http://localhost:5173/api/session');
    const localVerified = await verifyPlayerToken(
      localToken,
      prodEnv,
      'http://localhost:5173/api/boards'
    );
    expect(localVerified?.userId).toBe('guest-local');
  });

  it('P0-1: device secret hashing and timing-safe comparison reject mismatched secrets', async () => {
    const h1 = await sha256Hex('guest-alice:secret-alpha-1234567890');
    const h2 = await sha256Hex('guest-alice:secret-bravo-1234567890');
    expect(h1).toHaveLength(64);
    expect(timingSafeEqualStrings(h1, h1)).toBe(true);
    expect(timingSafeEqualStrings(h1, h2)).toBe(false);
    expect(timingSafeEqualStrings(h1, 'legacy-locked')).toBe(false);
  });

  it('P0-4: clickOnly validation rejects omitted/undefined inputMode as well as keyboard/mixed', () => {
    const log = makeValidLog(26, 200);
    const missingMode = validateKeyLog({
      keyLog: log,
      expectedLength: 26,
      startedAtMs: 10_000,
      serverNowMs: 16_000,
      falseStarted: false,
      clickOnly: true,
    });
    expect(missingMode.valid).toBe(false);
    if (!missingMode.valid) expect(missingMode.reason).toBe('keyboard-not-allowed');

    const pointerMode = validateKeyLog({
      keyLog: log,
      expectedLength: 26,
      startedAtMs: 10_000,
      serverNowMs: 16_000,
      falseStarted: false,
      clickOnly: true,
      inputMode: 'pointer',
    });
    expect(pointerMode.valid).toBe(true);
  });

  it('P0-6: MatchDO submission rejects pre-start timestamps, derives mistakes from keyLog, zeroes invalid cursor, and invalidates flagged cheaters', () => {
    const baseMatch = {
      matchId: 'qm_test_sec',
      dayKey: '2026-12-14',
      mode: 'ranked',
      sequenceMode: 'classic',
      seriesFormat: 3,
      runs: 1,
      letterCount: 26,
      roundLimitMs: 25_000,
      status: 'racing',
      players: [],
      playerIds: ['u1', 'u2'],
      readyBy: {},
      readyDeadlineAt: 0,
      scores: { u1: 0, u2: 0 },
      currentRound: 1,
      roundStartAt: 50_000,
      roundSeed: 's1',
      sequence: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
      submissions: {},
      roundHistory: [],
      winnerUserId: null,
      lastHeartbeatAt: {},
      lastProgressAt: {},
      lastProgressIndex: {},
      createdAt: 40_000,
      updatedAt: 50_000,
    } as unknown as MatchState;

    // 1. Pre-start submission rejected (no 60s fallback!)
    const preStart = validateMatchRoundSubmission({
      match: baseMatch,
      userId: 'u1',
      keyLog: makeValidLog(26, 200),
      falseStarted: false,
      timedOut: false,
      nowMs: 49_000,
    });
    expect(preStart.validTimeMs).toBeNull();
    expect(preStart.cursor).toBe(0);
    expect(preStart.unverified).toBe(true);

    // 2. Client-supplied mistakes: 0 ignored when keyLog contains real mistakes
    const logWithMistake: KeyLogEntry[] = [
      [0, 200, false],
      [0, 500, true],
      ...Array.from({ length: 25 }, (_, i) => [i + 1, 700 + i * 200, true] as const),
    ];
    const derivedMistakes = validateMatchRoundSubmission({
      match: baseMatch,
      userId: 'u1',
      keyLog: logWithMistake,
      falseStarted: false,
      timedOut: false,
      mistakes: 0,
      nowMs: 56_000,
    });
    expect(derivedMistakes.mistakes).toBe(1);
    expect(derivedMistakes.validTimeMs).toBe(5500);

    // 3. Invalid keyLog gets cursor: 0 (not raw hits count)
    const forgedHits: KeyLogEntry[] = Array.from({ length: 26 }, (_, i) => [i, 100 + i * 10, true] as const);
    const rejected = validateMatchRoundSubmission({
      match: baseMatch,
      userId: 'u1',
      keyLog: forgedHits,
      falseStarted: false,
      timedOut: false,
      nowMs: 52_000,
    });
    expect(rejected.validTimeMs).toBeNull();
    expect(rejected.cursor).toBe(0);
    expect(rejected.unverified).toBe(true);

    // 4. Sub-2.6s flagged run cannot record a winning validTimeMs
    const flaggedLog = makeValidLog(26, 80); // 2080ms (< 2600ms flag threshold, >= 1500ms min)
    const flagged = validateMatchRoundSubmission({
      match: baseMatch,
      userId: 'u1',
      keyLog: flaggedLog,
      falseStarted: false,
      timedOut: false,
      nowMs: 52_200,
    });
    expect(flagged.unverified).toBe(true);
    expect(flagged.validTimeMs).toBeNull();
    expect(flagged.cursor).toBe(0);
  });

  it('P0-5: server board rules derive expectedLength, clickOnly, and sprintPb eligibility solely from dayKey + boardId', () => {
    const trollRules = resolveServerBoardRules('today-troll', '2026-12-14');
    expect(trollRules.clickOnly).toBe(true);
    expect(trollRules.expectedLength).toBe(26);
    expect(trollRules.eligibleForSprintPb).toBe(false);

    const sprintRules = resolveServerBoardRules('sprint', '2026-12-14');
    expect(sprintRules.expectedLength).toBe(26);
    expect(sprintRules.eligibleForSprintPb).toBe(true);
  });

  it('P0-7: rate limiter enforces sliding window and safeDecodeURIComponent rejects malformed URLs', () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkIsolateRateLimit(key, 2, 10_000, 1000).allowed).toBe(true);
    expect(checkIsolateRateLimit(key, 2, 10_000, 1100).allowed).toBe(true);
    const blocked = checkIsolateRateLimit(key, 2, 10_000, 1200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);

    expect(safeDecodeURIComponent('ABC123')).toBe('ABC123');
    expect(safeDecodeURIComponent('%E0%A4%A')).toBeNull();
  });

  it('P0-11: Beat-My-Time supports non-26-letter sequences without polluting Sprint PB', async () => {
    const beforeInit = await localStore.getInit();
    const prevSprintPb = beforeInit.profile?.sprintPbMs ?? null;
    const skipTwoSeq = ['A', 'D', 'G', 'J', 'M', 'P', 'S', 'V', 'Y'];

    const started = await localStore.startRace({
      mode: 'sprint',
      customSequence: skipTwoSeq,
      isBeatChallenge: true,
      challengeName: 'Beat Rival (2.800s)',
    });
    expect(started.sequence).toEqual(skipTwoSeq);
    expect(started.isPractice).toBe(true);

    const keyLog = makeValidLog(skipTwoSeq.length, 260);
    const finished = await localStore.finishSoloRace({
      raceId: started.raceId,
      mode: 'sprint',
      keyLog,
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
    });
    expect(finished.accepted).toBe(true);
    expect(finished.passed).toBe(true);
    expect(finished.isPractice).toBe(true);

    const afterInit = await localStore.getInit();
    expect(afterInit.profile?.sprintPbMs ?? null).toBe(prevSprintPb);
  });

  it('P0-8/P0-9/P0-10/P1: CSS defines .card-glass, headers include CSP/HSTS, wrangler strips localhost, and SW runtime-caches fonts/assets', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../src/client/index.css'), 'utf8');
    expect(css).toContain('.card-glass {');
    expect(css).toContain('html.dark .card-glass {');

    const headers = fs.readFileSync(path.resolve(__dirname, '../public/_headers'), 'utf8');
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('X-Frame-Options: DENY');
    expect(headers).toContain('Strict-Transport-Security:');
    expect(headers).toContain('Content-Security-Policy:');
    expect(headers).toContain('https://static.cloudflareinsights.com/beacon.min.js');
    expect(headers).toContain('https://cloudflareinsights.com');

    const wrangler = fs.readFileSync(path.resolve(__dirname, '../server/wrangler.toml'), 'utf8');
    expect(wrangler).not.toContain('localhost:5173');

    const sw = fs.readFileSync(path.resolve(__dirname, '../public/sw.js'), 'utf8');
    expect(sw).toContain("url.pathname.startsWith('/fonts/')");
    expect(sw).toContain('cache.put(req, networkRes.clone())');

    const gameSrc = fs.readFileSync(path.resolve(__dirname, '../src/client/game.tsx'), 'utf8');
    expect(gameSrc).toContain("if (screen.kind !== 'arena') return;");
    expect(gameSrc).toContain('<ErrorBoundary>');
    expect(gameSrc).toContain("sp.get('challenge') ?? sp.get('c')");

    const shareCard = fs.readFileSync(path.resolve(__dirname, '../src/client/engine/shareCard.ts'), 'utf8');
    expect(shareCard).not.toContain('#FF4500');
    expect(shareCard).toContain('chips.slice(0, 3)');
  });
});
