import { describe, expect, it } from 'vitest';
import {
  advanceDailyStreak,
  computeBo3WinningTimesSum,
  computePercentileFaster,
  computeWinStreakBoardScore,
  decodeWinStreakBoardScore,
  evaluateSoloAttempt,
  resolveRoundOutcome,
} from '../src/shared/scoring';
import type { RoundSubmission } from '../src/shared/types';

describe('Board scoring, Win Streak composite scores, and streak updates', () => {
  it('enforces solo daily hard time cut-off', () => {
    expect(
      evaluateSoloAttempt({ completedSequence: true, validTimeMs: 9999, limitMs: 10000 })
    ).toEqual({ completed: true, passed: true, overLimit: false });

    expect(
      evaluateSoloAttempt({ completedSequence: true, validTimeMs: 10001, limitMs: 10000 })
    ).toEqual({ completed: false, passed: false, overLimit: true });

    expect(
      evaluateSoloAttempt({ completedSequence: false, validTimeMs: null, limitMs: 10000 })
    ).toEqual({ completed: false, passed: false, overLimit: false });
  });

  it('sums only winning rounds for Bo3 1v1 daily score', () => {
    expect(computeBo3WinningTimesSum([4820, 5010])).toBe(9830);
  });

  it('sorts clean Win Streak runs strictly above late Win Streak runs', () => {
    const slowClean = computeWinStreakBoardScore(true, 45000);
    const blazingLate = computeWinStreakBoardScore(false, 9500);
    const fastClean = computeWinStreakBoardScore(true, 11200);

    expect(fastClean).toBeLessThan(slowClean);
    expect(slowClean).toBeLessThan(blazingLate);
    expect(decodeWinStreakBoardScore(fastClean)).toEqual({ clean: true, sumMs: 11200 });
    expect(decodeWinStreakBoardScore(blazingLate)).toEqual({ clean: false, sumMs: 9500 });
  });

  it('updates daily streak correctly across consecutive, same-day, and gapped completions', () => {
    const fresh = advanceDailyStreak(
      { streak: 0, bestStreak: 0, lastStreakDay: null },
      '2026-12-01',
      '2026-11-30'
    );
    expect(fresh).toEqual({ streak: 1, bestStreak: 1, lastStreakDay: '2026-12-01' });

    // Second completion on same day keeps streak unchanged
    const sameDay = advanceDailyStreak(fresh, '2026-12-01', '2026-11-30');
    expect(sameDay).toEqual(fresh);

    // Consecutive UTC day increments
    const nextDay = advanceDailyStreak(sameDay, '2026-12-02', '2026-12-01');
    expect(nextDay).toEqual({ streak: 2, bestStreak: 2, lastStreakDay: '2026-12-02' });

    // Missed day resets current streak to 1 while preserving bestStreak
    const afterGap = advanceDailyStreak(nextDay, '2026-12-04', '2026-12-03');
    expect(afterGap).toEqual({ streak: 1, bestStreak: 2, lastStreakDay: '2026-12-04' });
  });

  it('resolves 1v1 rounds by finish time, then progress cursor, then replays ties', () => {
    const makeSub = (overrides: Partial<RoundSubmission>): RoundSubmission => ({
      userId: 'u1',
      finished: false,
      validTimeMs: null,
      cursor: 0,
      mistakes: 0,
      accuracyPct: 100,
      forfeited: false,
      unverified: false,
      submittedAtMs: 1000,
      ...overrides,
    });

    expect(
      resolveRoundOutcome(
        makeSub({ userId: 'a', finished: true, validTimeMs: 4100, cursor: 26 }),
        makeSub({ userId: 'b', finished: true, validTimeMs: 4300, cursor: 26 })
      )
    ).toEqual({ winnerUserId: 'a', replayed: false });

    expect(
      resolveRoundOutcome(
        makeSub({ userId: 'a', finished: false, cursor: 22 }),
        makeSub({ userId: 'b', finished: false, cursor: 19 })
      )
    ).toEqual({ winnerUserId: 'a', replayed: false });

    expect(
      resolveRoundOutcome(
        makeSub({ userId: 'a', finished: false, cursor: 18 }),
        makeSub({ userId: 'b', finished: false, cursor: 18 })
      )
    ).toEqual({ winnerUserId: null, replayed: true });
  });

  it('computes faster-than percentile cleanly', () => {
    expect(computePercentileFaster(1, 10)).toBe(90);
    expect(computePercentileFaster(10, 10)).toBe(0);
    expect(computePercentileFaster(1, 1)).toBe(100);
  });
});
