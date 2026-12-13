import { describe, expect, it } from 'vitest';
import { getSoloChallengeByRuleId } from '../src/shared/calendar';
import { LIVE_MATCH_CONFIG } from '../src/shared/config';
import {
  advanceReadyAndCountdownState,
  createInterRoundBreakState,
  getCountdownNumber,
  markPlayerReadyInState,
  resolveForfeitState,
} from '../src/shared/readyStateMachine';
import { generateSequence } from '../src/shared/sequences';
import type { KeyLogEntry } from '../src/shared/types';
import { validateKeyLog } from '../src/shared/validation';

function makeCleanLog(length = 26, stepMs = 140, startMs = 100): KeyLogEntry[] {
  return Array.from({ length }, (_, idx) => [idx, startMs + idx * stepMs, true] as const);
}

describe('AtoZ v0.0.28 Inter-round 30s break & Ready gate', () => {
  it('readyStateMachine: Ready skips 30s break to 5s countdown (instant vs bot, waits for both humans)', () => {
    const t0 = 1_000_000;

    const botBreak = createInterRoundBreakState({
      playerIds: ['human', 'bot'],
      botUserIds: ['bot'],
      nowMs: t0,
    });
    expect(botBreak.status).toBe('round-over');
    expect(botBreak.readyDeadlineAt).toBe(t0 + LIVE_MATCH_CONFIG.interRoundBreakMs);
    expect(botBreak.roundStartAt).toBe(0);
    expect(botBreak.readyBy['bot']).toBe(false);
    expect(botBreak.readyBy['human']).toBe(false);
    expect(botBreak.botReadyAtByUser?.['bot']).toBeGreaterThanOrEqual(t0 + 900);

    // Advance past bot's delayed ready time -> bot flips Ready, human still waits for own Ready click
    const botDelayAt = botBreak.botReadyAtByUser!['bot']!;
    const afterBotReady = advanceReadyAndCountdownState({
      state: botBreak,
      nowMs: botDelayAt,
    });
    expect(afterBotReady.readyBy['bot']).toBe(true);
    expect(afterBotReady.readyBy['human']).toBe(false);
    expect(afterBotReady.status).toBe('round-over');

    const botAfterReady = markPlayerReadyInState({
      state: afterBotReady,
      userId: 'human',
      nowMs: botDelayAt + 1500,
    });
    expect(botAfterReady.status).toBe('countdown');
    expect(botAfterReady.roundStartAt).toBe(botDelayAt + 1500 + 5000);
    expect(getCountdownNumber(botAfterReady.roundStartAt, botDelayAt + 1500, 5)).toBe(5);
    expect(getCountdownNumber(botAfterReady.roundStartAt, botDelayAt + 5600, 5)).toBe(1);
    expect(getCountdownNumber(botAfterReady.roundStartAt, botDelayAt + 6500, 5)).toBe(0);

    const h2hBreak = createInterRoundBreakState({
      playerIds: ['u1', 'u2'],
      nowMs: t0,
    });
    expect(h2hBreak.readyBy['u1']).toBe(false);
    expect(h2hBreak.readyBy['u2']).toBe(false);

    const afterU1 = markPlayerReadyInState({ state: h2hBreak, userId: 'u1', nowMs: t0 + 3000 });
    expect(afterU1.status).toBe('round-over');
    expect(afterU1.readyBy['u1']).toBe(true);
    expect(afterU1.readyBy['u2']).toBe(false);
    expect(afterU1.roundStartAt).toBe(0);

    const afterU2 = markPlayerReadyInState({ state: afterU1, userId: 'u2', nowMs: t0 + 7500 });
    expect(afterU2.status).toBe('countdown');
    expect(afterU2.roundStartAt).toBe(t0 + 7500 + 5000);
  });

  it('readyStateMachine: 30s break timeout automatically starts 5s countdown instead of cancelling', () => {
    const t0 = 2_000_000;
    const brk = createInterRoundBreakState({
      playerIds: ['u1', 'u2'],
      nowMs: t0,
    });

    const almost = advanceReadyAndCountdownState({ state: brk, nowMs: t0 + 29_900 });
    expect(almost.status).toBe('round-over');

    const started = advanceReadyAndCountdownState({ state: brk, nowMs: t0 + 30_000 });
    expect(started.status).toBe('countdown');
    expect(started.cancelReason).toBeUndefined();
    expect(started.roundStartAt).toBe(t0 + 30_000 + 5000);

    const racing = advanceReadyAndCountdownState({ state: started, nowMs: t0 + 35_000 });
    expect(racing.status).toBe('racing');
  });

  it('readyStateMachine: leaving during inter-round break forfeits to the remaining player', () => {
    const res = resolveForfeitState({
      status: 'round-over',
      playerIds: ['u1', 'u2'],
      leavingUserId: 'u2',
    });
    expect(res.changed).toBe(true);
    expect(res.status).toBe('finished');
    expect(res.winnerUserId).toBe('u1');
  });

  it('solo continuous modes (Triple Run 78 letters & Countdown Sprint 104 letters) remain single continuous runs with zero inter-round break', () => {
    const tripleSeq = generateSequence('classic', { seed: 'seed-triple', runs: 3 });
    expect(tripleSeq).toHaveLength(78);

    const tripleLog = makeCleanLog(78, 120, 100);
    const validTriple = validateKeyLog({
      keyLog: tripleLog,
      expectedLength: 78,
      startedAtMs: 100_000,
      serverNowMs: 109_600,
      falseStarted: false,
    });
    expect(validTriple.valid).toBe(true);
    if (validTriple.valid) {
      expect(validTriple.timeMs).toBe(9340);
    }

    const tripleSpec = getSoloChallengeByRuleId('solo:triple-run', '2026-12-02');
    expect(tripleSpec.kind).toBe('triple-run');
    expect(tripleSpec.runs).toBe(3);
    expect(generateSequence(tripleSpec.sequenceMode, { seed: 'seed-triple', runs: tripleSpec.runs })).toHaveLength(78);

    const countdownSpec = getSoloChallengeByRuleId('solo:countdown-sprint', '2026-12-02');
    expect(countdownSpec.kind).toBe('countdown-sprint');
    expect(countdownSpec.runs).toBe(10);
    expect(generateSequence(countdownSpec.sequenceMode, { seed: 'seed-cd', runs: countdownSpec.runs })).toHaveLength(260);
  });
});
