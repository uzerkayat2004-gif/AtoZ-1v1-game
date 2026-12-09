import { BOARD_CONFIG } from './config';
import type { RoundSubmission } from './types';

export type SoloEvaluation = {
  completed: boolean;
  passed: boolean;
  overLimit: boolean;
};

export function evaluateSoloAttempt(params: {
  completedSequence: boolean;
  validTimeMs: number | null;
  limitMs: number | null;
}): SoloEvaluation {
  if (!params.completedSequence || params.validTimeMs === null) {
    return {
      completed: false,
      passed: false,
      overLimit: false,
    };
  }

  if (params.limitMs !== null && params.validTimeMs > params.limitMs) {
    return {
      completed: false,
      passed: false,
      overLimit: true,
    };
  }

  return {
    completed: true,
    passed: true,
    overLimit: false,
  };
}

/**
 * Sum of round times the winner won in a Best-of-3 match (lower is better).
 */
export function computeBo3WinningTimesSum(
  wonRoundTimesMs: readonly number[]
): number {
  return wonRoundTimesMs.reduce((sum, ms) => sum + Math.round(ms), 0);
}

/**
 * Win Streak composite sorted-set score (Spec Section 5):
 * clean (first 3 games of the day without resetting) sorts strictly ahead of late:
 * (clean ? 0 : 1) * 1e9 + sumMs
 */
export function computeWinStreakBoardScore(clean: boolean, sumMs: number): number {
  const prefix = clean ? 0 : BOARD_CONFIG.winStreakLateOffset;
  return prefix + Math.max(1, Math.round(sumMs));
}

export function decodeWinStreakBoardScore(score: number): {
  clean: boolean;
  sumMs: number;
} {
  const clean = score < BOARD_CONFIG.winStreakLateOffset;
  const sumMs = clean ? Math.round(score) : Math.round(score - BOARD_CONFIG.winStreakLateOffset);
  return { clean, sumMs };
}

/**
 * Returns percentage of players slower than `rankOneBased` on today's board.
 */
export function computePercentileFaster(
  rankOneBased: number,
  totalPlayers: number
): number {
  if (totalPlayers <= 1) {
    return 100;
  }
  const slowerCount = Math.max(0, totalPlayers - rankOneBased);
  return Math.max(0, Math.min(100, Math.round((slowerCount / totalPlayers) * 100)));
}

export type StreakState = {
  streak: number;
  bestStreak: number;
  lastStreakDay: string | null;
};

export function advanceDailyStreak(
  current: StreakState,
  todayKey: string,
  yesterdayKey: string
): StreakState {
  if (current.lastStreakDay === todayKey) {
    return current;
  }

  const nextStreak = current.lastStreakDay === yesterdayKey ? current.streak + 1 : 1;
  const nextBest = Math.max(current.bestStreak, nextStreak);
  return {
    streak: nextStreak,
    bestStreak: nextBest,
    lastStreakDay: todayKey,
  };
}

export type RoundResolution = {
  winnerUserId: string | null;
  replayed: boolean;
};

/**
 * Decides 1v1 round winner per Spec Sections 5 and 8:
 * - Forfeit automatically loses unless both forfeited (replay).
 * - Lower valid finish time wins.
 * - If neither finished, further letter cursor wins.
 * - Exact ties replay the round.
 */
export function resolveRoundOutcome(
  playerA: RoundSubmission,
  playerB: RoundSubmission
): RoundResolution {
  if (playerA.forfeited && !playerB.forfeited) {
    return { winnerUserId: playerB.userId, replayed: false };
  }
  if (playerB.forfeited && !playerA.forfeited) {
    return { winnerUserId: playerA.userId, replayed: false };
  }
  if (playerA.forfeited && playerB.forfeited) {
    return { winnerUserId: null, replayed: true };
  }

  const aFinished = playerA.finished && playerA.validTimeMs !== null;
  const bFinished = playerB.finished && playerB.validTimeMs !== null;

  if (aFinished && !bFinished) {
    return { winnerUserId: playerA.userId, replayed: false };
  }
  if (bFinished && !aFinished) {
    return { winnerUserId: playerB.userId, replayed: false };
  }
  if (aFinished && bFinished && playerA.validTimeMs !== null && playerB.validTimeMs !== null) {
    if (playerA.validTimeMs < playerB.validTimeMs) {
      return { winnerUserId: playerA.userId, replayed: false };
    }
    if (playerB.validTimeMs < playerA.validTimeMs) {
      return { winnerUserId: playerB.userId, replayed: false };
    }
    return { winnerUserId: null, replayed: true };
  }

  // Neither finished within the round limit: further progress wins; tied progress replays.
  if (playerA.cursor > playerB.cursor) {
    return { winnerUserId: playerA.userId, replayed: false };
  }
  if (playerB.cursor > playerA.cursor) {
    return { winnerUserId: playerB.userId, replayed: false };
  }
  return { winnerUserId: null, replayed: true };
}
