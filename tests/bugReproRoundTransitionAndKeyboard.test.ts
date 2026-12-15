import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localStore } from '../src/client/engine/localStore';
import { SoundEngine } from '../src/client/engine/soundEngine';
import { getDuelChallengeByRuleId } from '../src/shared/calendar';
import { CUSTOM_CHALLENGE_RULES } from '../src/shared/customChallenge';
import {
  QWERTY_ROWS,
  remapPhysicalKeyForDisplayedRows,
  resolveEffectiveQwertyRows,
} from '../src/shared/qwertyLayout';
import { getRuleById } from '../src/shared/rules';
import { scrambleQwertyRows, validateTrollKeyLog } from '../src/shared/troll';
import { TWIST_CATALOG } from '../src/shared/twists';
import type { KeyLogEntry } from '../src/shared/types';
import { validateKeyLog } from '../src/shared/validation';
import { VOICE_LINES_TO_RECORD } from '../src/shared/voiceCatalog';
import { createInitialMatchState, validateMatchRoundSubmission } from '../server/src/matchHelpers';

function makeValidLog(length = 26, stepMs = 150, startMs = 120): KeyLogEntry[] {
  return Array.from({ length }, (_, idx) => [idx, startMs + idx * stepMs, true] as const);
}

describe('Regression & Verification Suite: Bug 1, Bug 2 & Bug 3', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('Bug 1 (Cup Bo3): completes full r1 -> r2 -> r3 with delayed bot Ready and break expiry auto-start', async () => {
    const init = await localStore.getInit();
    const uid = init.profile!.userId;
    const cup = await localStore.joinCup(init.todayKey);
    const activeMatch = cup.viewerActiveMatch!;
    const cupSession = await localStore.startCupMatch(activeMatch.matchId, init.todayKey);

    await localStore.startCupRound(cupSession.match.matchId, 1, init.todayKey);
    const r1 = await localStore.finishCupRound({
      dayKey: init.todayKey,
      matchId: cupSession.match.matchId,
      round: 1,
      keyLog: makeValidLog(26, 150, 120),
      falseStarted: false,
      timedOut: false,
    });

    expect(r1.finished).toBe(false);
    expect(r1.session.sessionStatus).toBe('round-break');
    expect(r1.session.currentRound).toBe(2);
    expect(r1.session.readyBy?.[uid]).toBe(false);
    expect(r1.session.readyBy?.[cupSession.opponent.userId]).toBe(false);
    expect(r1.session.roundResults?.[0]?.playerCursor).toBe(26);
    expect(r1.session.roundResults?.[0]?.oppCursor).toBe(26);

    // Human clicks Ready immediately BEFORE bot delay -> stays in break until bot clicks Ready
    const afterHumanReady = await localStore.readyCupMatch(cupSession.match.matchId, init.todayKey);
    expect(afterHumanReady.session.readyBy?.[uid]).toBe(true);
    expect(afterHumanReady.session.sessionStatus).toBe('round-break');

    // Advance past bot random delay (~2.5s) -> bot becomes ready and countdown starts automatically
    vi.advanceTimersByTime(3_000);
    const polledAfterBot = await localStore.getCupMatchState(
      cupSession.match.matchId,
      init.todayKey
    );
    expect(polledAfterBot.session.readyBy?.[cupSession.opponent.userId]).toBe(true);
    expect(polledAfterBot.session.sessionStatus).toBe('countdown');

    // Complete Round 2 as a loss -> enters Round 3 break, let break timer hit 0 without clicking Ready
    const r2 = await localStore.finishCupRound({
      dayKey: init.todayKey,
      matchId: cupSession.match.matchId,
      round: 2,
      keyLog: makeValidLog(26, 950, 500),
      falseStarted: false,
      timedOut: false,
    });
    expect(r2.finished).toBe(false);
    expect(r2.session.sessionStatus).toBe('round-break');
    expect(r2.session.currentRound).toBe(3);

    vi.advanceTimersByTime(30_050);
    const expiredPoll = await localStore.getCupMatchState(cupSession.match.matchId, init.todayKey);
    expect(expiredPoll.session.sessionStatus).toBe('countdown');

    // Finish Round 3 -> whole Cup series completes cleanly
    const r3 = await localStore.finishCupRound({
      dayKey: init.todayKey,
      matchId: cupSession.match.matchId,
      round: 3,
      keyLog: makeValidLog(26, 145, 120),
      falseStarted: false,
      timedOut: false,
    });
    expect(r3.finished).toBe(true);
    expect(r3.finishResponse?.seriesWon).toBe(true);
  });

  it('Bug 1 (Bot Dojo Bo3): resets readyBy by viewer userId, updates round 2 & 3 botSchedules, and auto-starts on break expiry', async () => {
    const init = await localStore.getInit();
    const uid = init.profile!.userId;
    const { session: started } = await localStore.startDojo({
      botId: 'bot-bronze',
      sequenceMode: 'classic',
      seriesFormat: 3,
    });

    await localStore.startDojoRound(started.dojoId, 1);
    const r1 = await localStore.finishDojoRound({
      dojoId: started.dojoId,
      round: 1,
      keyLog: makeValidLog(26, 150, 120),
      falseStarted: false,
      timedOut: false,
    });

    expect(r1.finished).toBe(false);
    expect(r1.session.status).toBe('round-break');
    expect(r1.session.currentRound).toBe(2);
    expect(r1.session.botSchedule.roundNumber).toBe(2);
    expect(r1.session.readyBy?.[uid]).toBe(false);
    expect(r1.session.readyBy?.[started.bot.id]).toBe(false);
    expect(r1.session.roundResults[0]?.playerCursor).toBe(26);
    expect(r1.session.roundResults[0]?.botCursor).toBe(26);

    // Let break timer hit 0 without clicking Ready -> auto-starts Round 2 countdown
    vi.advanceTimersByTime(30_050);
    const expired = await localStore.getDojoState(started.dojoId);
    expect(expired.session.status).toBe('countdown');
    expect(expired.session.roundStartAt).toBeGreaterThan(Date.now());

    // Lose Round 2 -> enters Round 3 break -> Ready -> win Round 3 -> series finishes
    const r2 = await localStore.finishDojoRound({
      dojoId: started.dojoId,
      round: 2,
      keyLog: makeValidLog(26, 980, 500),
      falseStarted: false,
      timedOut: false,
    });
    expect(r2.finished).toBe(false);
    expect(r2.session.currentRound).toBe(3);
    expect(r2.session.botSchedule.roundNumber).toBe(3);

    vi.advanceTimersByTime(2_500);
    const r3Ready = await localStore.readyDojo(started.dojoId);
    expect(r3Ready.session.status).toBe('countdown');

    const r3 = await localStore.finishDojoRound({
      dojoId: started.dojoId,
      round: 3,
      keyLog: makeValidLog(26, 140, 120),
      falseStarted: false,
      timedOut: false,
    });
    expect(r3.finished).toBe(true);
    expect(r3.summary?.won).toBe(true);
    expect(r3.summary?.playerScore).toBe(2);
  });

  it('Bug 1 (Local Live Match Bo3): resets readyBy on round-over, delays bot ready, and auto-starts when break expires', async () => {
    const init = await localStore.getInit();
    const uid = init.profile!.userId;
    await localStore.joinQueue('ranked');
    const { match } = await localStore.acceptBotMatch();
    const oppId = match.players.find((p) => p.userId !== uid)!.userId;

    const r1 = await localStore.finishMatchRound({
      matchId: match.matchId,
      round: 1,
      keyLog: makeValidLog(26, 150, 120),
      falseStarted: false,
      timedOut: false,
    });

    expect(r1.match.status).toBe('round-over');
    expect(r1.match.currentRound).toBe(2);
    expect(r1.match.readyBy[uid]).toBe(false);
    expect(r1.match.readyBy[oppId]).toBe(false);
    expect(r1.match.readyDeadlineAt).toBeGreaterThan(Date.now());

    // Advance past break deadline without clicking Ready -> transitions to countdown
    vi.advanceTimersByTime(30_050);
    const afterExpiry = await localStore.getMatchState(match.matchId);
    expect(afterExpiry.match.status).toBe('countdown');
  });

  it('Bug 2: every mirrored mode/rule enforces clickOnly, rejects keyboard input on client & server, and applies identical anti-cheat to clicks', async () => {
    const mirrorTwistRule = getRuleById('twist:mirror');
    expect(mirrorTwistRule?.mirrored).toBe(true);
    expect(mirrorTwistRule?.clickOnly).toBe(true);

    const mirrorCustomRule = getRuleById('custom:mirror');
    expect(mirrorCustomRule?.mirrored).toBe(true);
    expect(mirrorCustomRule?.clickOnly).toBe(true);

    // Verify Daily 1v1 has zero forced clickOnly/mirrored rules
    expect(getDuelChallengeByRuleId('duel:tug-of-war').clickOnly).toBeUndefined();

    for (const twist of TWIST_CATALOG.filter((t) => t.mirrored)) {
      expect(twist.clickOnly).toBe(true);
    }
    for (const custom of CUSTOM_CHALLENGE_RULES.filter((c) => c.mirrored)) {
      expect(custom.clickOnly).toBe(true);
    }

    // Shared validator rejects keyboard/mixed input in clickOnly runs
    expect(
      validateKeyLog({
        keyLog: makeValidLog(26, 150, 120),
        expectedLength: 26,
        startedAtMs: 1_000,
        serverNowMs: 10_000,
        falseStarted: false,
        clickOnly: true,
        inputMode: 'keyboard',
      })
    ).toEqual({ valid: false, reason: 'keyboard-not-allowed' });

    // Clicks with impossible speeds (<25ms gap) or <1.5s total still fail identical anti-cheat
    expect(
      validateKeyLog({
        keyLog: makeValidLog(26, 20, 100),
        expectedLength: 26,
        startedAtMs: 1_000,
        serverNowMs: 10_000,
        falseStarted: false,
        clickOnly: true,
        inputMode: 'pointer',
      })
    ).toEqual({ valid: false, reason: 'impossible-key-gap' });

    // Valid pointer click run passes
    expect(
      validateKeyLog({
        keyLog: makeValidLog(26, 200, 150),
        expectedLength: 26,
        startedAtMs: 1_000,
        serverNowMs: 10_000,
        falseStarted: false,
        clickOnly: true,
        inputMode: 'pointer',
      })
    ).toMatchObject({ valid: true, completed: true });

    // Local store custom:mirror rejects keyboard inputMode
    const created = await localStore.createCustomChallenge({
      mode: 'ghost',
      ruleId: 'mirror',
      customTitle: 'Mirror Test',
      playerLimit: null,
      playerNoLimit: true,
      durationValue: 24,
      durationUnit: 'hours',
      durationNoLimit: false,
      approveJoiners: false,
    });
    const started = await localStore.startCustomChallenge(created.challengeId, true);
    expect(started.clickOnly).toBe(true);
    expect(started.mirrored).toBe(true);
    const rejectedCustom = await localStore.finishCustomChallenge({
      raceId: started.raceId,
      keyLog: makeValidLog(26, 160, 150),
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
    });
    expect(rejectedCustom.accepted).toBe(false);

    // Server matchHelpers rejects keyboard inputMode in Mirror Duel MatchState
    const serverMirrorMatch = createInitialMatchState({
      matchId: 'qm_mirrortest',
      mode: 'duel-daily',
      queueOrigin: 'duel-daily',
      unrankedBotFallback: false,
      players: [
        { userId: 'u1', username: 'P1', avatarUrl: null, rating: 1000, isBot: false },
        { userId: 'u2', username: 'P2', avatarUrl: null, rating: 1000, isBot: false },
      ],
    });
    serverMirrorMatch.clickOnly = true;
    serverMirrorMatch.mirrored = true;
    serverMirrorMatch.roundStartAt = 1_000;
    const serverReject = validateMatchRoundSubmission({
      match: serverMirrorMatch,
      userId: 'u1',
      keyLog: makeValidLog(26, 160, 120),
      falseStarted: false,
      timedOut: false,
      inputMode: 'keyboard',
      nowMs: 10_000,
    });
    expect(serverReject.validTimeMs).toBeNull();
    expect(serverReject.unverified).toBe(true);
  });

  it('Bug 2 (Rules & Voice): includes Mouse-only rule text and voiced mouse_only_keyboard_off clip in ElevenLabs manifest', async () => {
    expect(VOICE_LINES_TO_RECORD).toHaveLength(0);

    const manifestPath = path.resolve(process.cwd(), 'public', 'audio', 'voice', 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      entries: Array<{ category: string; caption: string; available: boolean; file: string }>;
    };
    const clip = manifest.entries.find(
      (e) => e.category === 'mouse_only_keyboard_off' && e.available
    );
    expect(clip).toBeDefined();
    expect(clip!.caption).toBe('Mouse only. Your keyboard is off.');
    expect(fs.existsSync(path.resolve(process.cwd(), 'public', clip!.file))).toBe(true);

    const modalSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'client', 'components', 'HowToPlayModal.tsx'),
      'utf8'
    );
    expect(modalSrc).toContain('On-screen keys only — tap or click the keys on screen (physical keyboard disabled).');

    const gameSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'client', 'game.tsx'),
      'utf8'
    );
    expect(gameSrc).not.toContain('touch-only-notice');
  });

  it('Bug 3 (Troll Key Remapping): mirror, key-swap, and shuffle remap physical QWERTY keys to match on-screen keys while keeping anti-cheat valid', () => {
    // 1. Mirror flips left/right across all 3 rows (Q -> P, A -> L, Z -> M)
    const mirrorRows = resolveEffectiveQwertyRows({ mirrored: true });
    expect(remapPhysicalKeyForDisplayedRows('Q', mirrorRows)).toBe('P');
    expect(remapPhysicalKeyForDisplayedRows('P', mirrorRows)).toBe('Q');
    expect(remapPhysicalKeyForDisplayedRows('A', mirrorRows)).toBe('L');
    expect(remapPhysicalKeyForDisplayedRows('G', mirrorRows)).toBe('G');
    expect(remapPhysicalKeyForDisplayedRows('Z', mirrorRows)).toBe('M');
    expect(remapPhysicalKeyForDisplayedRows('M', mirrorRows)).toBe('Z');

    // 2. Key swap swaps ONLY the swapped pair
    const swapRows = resolveEffectiveQwertyRows({ keySwapPair: ['R', 'X'] });
    expect(remapPhysicalKeyForDisplayedRows('R', swapRows)).toBe('X');
    expect(remapPhysicalKeyForDisplayedRows('X', swapRows)).toBe('R');
    expect(remapPhysicalKeyForDisplayedRows('S', swapRows)).toBe('S');

    // 3. Shuffle maps physical key slots [r, c] to the scrambled letter at [r, c]
    const scrambled = scrambleQwertyRows('troll-shuffle:2026-12-05');
    const shuffleRows = resolveEffectiveQwertyRows({ shuffledRows: scrambled });
    for (let r = 0; r < QWERTY_ROWS.length; r++) {
      for (let c = 0; c < QWERTY_ROWS[r]!.length; c++) {
        const phys = QWERTY_ROWS[r]![c]!;
        expect(remapPhysicalKeyForDisplayedRows(phys, shuffleRows)).toBe(scrambled[r]![c]!);
      }
    }

    // 4. Troll anti-cheat accepts keyLog recorded from remapped physical key hits
    const trollVal = validateTrollKeyLog({
      pranks: [],
      keyLog: makeValidLog(26, 150, 120),
      startedAtMs: 1_000,
      serverNowMs: 10_000,
    });
    expect(trollVal.valid).toBe(true);
    expect(trollVal.completed).toBe(true);
  });
});
