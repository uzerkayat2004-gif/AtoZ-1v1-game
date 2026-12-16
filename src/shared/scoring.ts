import { ANTI_CHEAT_CONFIG, BOARD_CONFIG, GAME_CONFIG } from './config';
import type { GhostRun, MatchRoundSummary, RoundSubmission, SeriesFormat } from './types';

export function formatChallengeScore(score: number, unit?: 'ms' | 'letters'): string {
  if (unit === 'letters') {
    const count = Math.max(0, Math.round(score));
    return `${count} ${count === 1 ? 'letter' : 'letters'}`;
  }
  const safe = Math.max(0, Math.round(score));
  const seconds = Math.floor(safe / 1000);
  const millis = String(safe % 1000).padStart(3, '0');
  return `${seconds}.${millis}s`;
}

export function computeCountdownSprintGhostsOutcome(
  playerLetters: number,
  playerCompleted: boolean,
  ghosts: readonly GhostRun[]
): { beaten: number; total: number } {
  const total = ghosts.length;
  if (!playerCompleted || total === 0) {
    return { beaten: 0, total };
  }
  let beaten = 0;
  for (const g of ghosts) {
    const ghostLetters =
      typeof g.cursor === 'number' && g.cursor > 0 ? g.cursor : g.offsetsMs.length;
    if (playerLetters > ghostLetters) {
      beaten += 1;
    }
  }
  return { beaten, total };
}

export function computeEloHandicapMsByUser(
  participants: readonly { userId: string; rating?: number | undefined }[]
): Record<string, number> {
  if (participants.length === 0) return {};
  const maxRating = Math.max(...participants.map((p) => p.rating ?? 1000));
  const out: Record<string, number> = {};
  for (const p of participants) {
    const diff = Math.max(0, maxRating - (p.rating ?? 1000));
    out[p.userId] = diff > 0 ? Math.min(2500, Math.round(diff * 4)) : 0;
  }
  return out;
}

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

export type DuelSeriesLeaderboardScore = {
  combinedTimeMs: number | null;
  winningRoundTimesMs: number[];
  accuracyPct: number;
  roundsCounted: number;
  neededWins: number;
};

/**
 * Computes the official Daily 1v1 leaderboard score for a finished series.
 * - For 1-round duels (`neededWins = 1`), uses the winner's winning round time.
 * - For Best-of-3 (`neededWins = 2`) and Best-of-5 (`neededWins = 3`), sums the
 *   exact verified times of the `neededWins` rounds won by the match winner
 *   (e.g. R1 5.0s + R2 4.0s = 9.0s combined).
 * - Losers and incomplete/forfeit wins with fewer than `neededWins` verified
 *   winning rounds return `combinedTimeMs: null` so they never post a short time.
 */
export function computeDuelSeriesLeaderboardScore(params: {
  roundHistory: readonly MatchRoundSummary[];
  userId: string;
  seriesFormat: SeriesFormat;
  winnerUserId: string | null;
}): DuelSeriesLeaderboardScore {
  const neededWins = Math.max(1, Math.ceil(params.seriesFormat / 2));
  if (params.winnerUserId !== params.userId) {
    return {
      combinedTimeMs: null,
      winningRoundTimesMs: [],
      accuracyPct: 100,
      roundsCounted: 0,
      neededWins,
    };
  }

  const winningRoundTimesMs: number[] = [];
  const winningAccs: number[] = [];

  for (const r of params.roundHistory) {
    if (r.replayed || r.winnerUserId !== params.userId) continue;
    const sub = r.players[params.userId];
    if (!sub || sub.unverified) continue;
    const t = sub.validTimeMs;
    const letterCount = r.letterCount > 0 ? r.letterCount : GAME_CONFIG.alphabetLength;
    const minRoundMs = Math.round(
      (letterCount / GAME_CONFIG.alphabetLength) * ANTI_CHEAT_CONFIG.minValid26Ms
    );
    if (typeof t !== 'number' || !Number.isFinite(t) || t < minRoundMs) continue;
    winningRoundTimesMs.push(Math.round(t));
    winningAccs.push(typeof sub.accuracyPct === 'number' ? sub.accuracyPct : 100);
    if (winningRoundTimesMs.length >= neededWins) break;
  }

  if (winningRoundTimesMs.length < neededWins) {
    return {
      combinedTimeMs: null,
      winningRoundTimesMs,
      accuracyPct: 100,
      roundsCounted: winningRoundTimesMs.length,
      neededWins,
    };
  }

  const combinedTimeMs = computeBo3WinningTimesSum(winningRoundTimesMs);
  const accuracyPct =
    winningAccs.length > 0
      ? Math.round((winningAccs.reduce((a, b) => a + b, 0) / winningAccs.length) * 10) / 10
      : 100;

  return {
    combinedTimeMs,
    winningRoundTimesMs,
    accuracyPct,
    roundsCounted: winningRoundTimesMs.length,
    neededWins,
  };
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
  effectiveTimeMsByUser?: Record<string, number | null> | undefined;
  stolenLettersByUser?: Record<string, number> | undefined;
  handicapAppliedMsByUser?: Record<string, number> | undefined;
};

export type ResolveRoundOptions = {
  sequenceLength?: number | undefined;
  stealOnMistake?: boolean | undefined;
  handicapMsByUser?: Record<string, number> | undefined;
};

function computeEffectiveSubmission(
  sub: RoundSubmission,
  opp: RoundSubmission,
  seqLen: number,
  options?: ResolveRoundOptions
): {
  finished: boolean;
  effectiveTimeMs: number | null;
  effectiveCursor: number;
  stolenLetters: number;
  handicapAppliedMs: number;
} {
  const safeSeqLen = Math.max(1, seqLen);
  const stolenLetters = options?.stealOnMistake ? Math.max(0, opp.mistakes ?? 0) : 0;
  const handicapAppliedMs = Math.max(0, Math.round(options?.handicapMsByUser?.[sub.userId] ?? 0));
  const effectiveCursor = Math.min(safeSeqLen, Math.max(0, sub.cursor) + stolenLetters);

  if (!sub.finished || sub.validTimeMs === null) {
    return {
      finished: false,
      effectiveTimeMs: null,
      effectiveCursor,
      stolenLetters,
      handicapAppliedMs,
    };
  }

  let adjustedMs = Math.round(sub.validTimeMs);
  if (stolenLetters > 0) {
    adjustedMs = Math.round(
      (adjustedMs * Math.max(1, safeSeqLen - stolenLetters)) / safeSeqLen
    );
  }
  if (handicapAppliedMs > 0) {
    adjustedMs = Math.max(500, adjustedMs - handicapAppliedMs);
  }

  return {
    finished: true,
    effectiveTimeMs: adjustedMs,
    effectiveCursor,
    stolenLetters,
    handicapAppliedMs,
  };
}

/**
 * Decides 1v1 round winner per Spec Sections 5 and 8, plus Steal & Elo Handicap adjustments:
 * - Forfeit automatically loses unless both forfeited (replay).
 * - Lower effective valid finish time wins (after Steal free-letter reduction & Elo handicap).
 * - If neither finished, further effective letter cursor wins.
 * - Exact ties replay the round.
 */
export function resolveRoundOutcome(
  playerA: RoundSubmission,
  playerB: RoundSubmission,
  options?: ResolveRoundOptions
): RoundResolution {
  const seqLen = options?.sequenceLength ?? 26;
  const effA = computeEffectiveSubmission(playerA, playerB, seqLen, options);
  const effB = computeEffectiveSubmission(playerB, playerA, seqLen, options);
  const meta = options
    ? {
        effectiveTimeMsByUser: {
          [playerA.userId]: effA.effectiveTimeMs,
          [playerB.userId]: effB.effectiveTimeMs,
        },
        stolenLettersByUser: {
          [playerA.userId]: effA.stolenLetters,
          [playerB.userId]: effB.stolenLetters,
        },
        handicapAppliedMsByUser: {
          [playerA.userId]: effA.handicapAppliedMs,
          [playerB.userId]: effB.handicapAppliedMs,
        },
      }
    : {};

  if (playerA.forfeited && !playerB.forfeited) {
    return { winnerUserId: playerB.userId, replayed: false, ...meta };
  }
  if (playerB.forfeited && !playerA.forfeited) {
    return { winnerUserId: playerA.userId, replayed: false, ...meta };
  }
  if (playerA.forfeited && playerB.forfeited) {
    return { winnerUserId: null, replayed: true, ...meta };
  }

  if (effA.finished && !effB.finished) {
    return { winnerUserId: playerA.userId, replayed: false, ...meta };
  }
  if (effB.finished && !effA.finished) {
    return { winnerUserId: playerB.userId, replayed: false, ...meta };
  }
  if (
    effA.finished &&
    effB.finished &&
    effA.effectiveTimeMs !== null &&
    effB.effectiveTimeMs !== null
  ) {
    if (effA.effectiveTimeMs < effB.effectiveTimeMs) {
      return { winnerUserId: playerA.userId, replayed: false, ...meta };
    }
    if (effB.effectiveTimeMs < effA.effectiveTimeMs) {
      return { winnerUserId: playerB.userId, replayed: false, ...meta };
    }
    return { winnerUserId: null, replayed: true, ...meta };
  }

  // Neither finished within the round limit: further progress wins; tied progress replays.
  if (effA.effectiveCursor > effB.effectiveCursor) {
    return { winnerUserId: playerA.userId, replayed: false, ...meta };
  }
  if (effB.effectiveCursor > effA.effectiveCursor) {
    return { winnerUserId: playerB.userId, replayed: false, ...meta };
  }
  return { winnerUserId: null, replayed: true, ...meta };
}
