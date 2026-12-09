import { describe, expect, it } from 'vitest';
import { getDailyMetadata, getUtcDayKey, getYesterdayDayKey } from '../src/shared/calendar';
import { advanceDailyStreak } from '../src/shared/scoring';
import { getDailySoloSequence } from '../src/shared/sequences';
import { validateKeyLog } from '../src/shared/validation';

describe('Forced UTC dayKey rollover & challenge transition', () => {
  it('rotates solo & 1v1 daily challenges and seeded orders cleanly across forced dayKey changes', () => {
    const fixedNow = Date.UTC(2026, 10, 29, 12, 0, 0);
    const dayA = getUtcDayKey(fixedNow, '2026-11-29');
    const dayB = getUtcDayKey(fixedNow, '2026-11-30');
    const dayC = getUtcDayKey(fixedNow, '2026-12-01');
    const dayD = getUtcDayKey(fixedNow, '2026-12-02');

    const metaA = getDailyMetadata(dayA);
    const metaB = getDailyMetadata(dayB);
    const metaC = getDailyMetadata(dayC);
    const metaD = getDailyMetadata(dayD);

    expect(new Set([metaA.solo.kind, metaB.solo.kind, metaC.solo.kind, metaD.solo.kind]).size).toBe(4);
    expect(new Set([metaA.duel.kind, metaB.duel.kind, metaC.duel.kind, metaD.duel.kind]).size).toBe(4);

    // Random Letters sequence on different days must differ
    const seq1 = getDailySoloSequence(dayA, 'random-letters');
    const seq2 = getDailySoloSequence(dayB, 'random-letters');
    expect(seq1).not.toEqual(seq2);

    // Completing on dayA then forced next day dayB increments streak
    const s1 = advanceDailyStreak({ streak: 0, bestStreak: 0, lastStreakDay: null }, dayA, getYesterdayDayKey(dayA));
    const s2 = advanceDailyStreak(s1, dayB, getYesterdayDayKey(dayB));
    expect(s1.streak).toBe(1);
    expect(s2.streak).toBe(2);
    expect(s2.bestStreak).toBe(2);
  });

  it('validates 78-letter Triple Run logs and detects missing false-start delay', () => {
    const validTriple = Array.from({ length: 78 }, (_, idx) => [idx, 320 + idx * 140, true] as const);
    const resOk = validateKeyLog({
      keyLog: validTriple,
      expectedLength: 78,
      startedAtMs: 1000,
      serverNowMs: 15000,
      falseStarted: true,
    });
    expect(resOk.valid).toBe(true);
    if (!resOk.valid) throw new Error('expected valid triple run');
    expect(resOk.flaggedUnverified).toBe(false);

    const badFalseStart = Array.from({ length: 26 }, (_, idx) => [idx, 100 + idx * 150, true] as const);
    const resBad = validateKeyLog({
      keyLog: badFalseStart,
      expectedLength: 26,
      startedAtMs: 1000,
      serverNowMs: 10000,
      falseStarted: true,
    });
    expect(resBad).toEqual({ valid: false, reason: 'missing-false-start-delay' });
  });
});
