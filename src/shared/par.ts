import type { SequenceMode, TwistId } from './types';

/**
 * Baseline realistic human par times (ms) tuned to each mode's input method.
 * Click/tap-only twists (Blackout, Mirror) are intentionally much slower than keyboard runs.
 * No Boss target or bot target in any mode may go faster than its par.
 */
export const PAR_MS = {
  classic: 11_000,
  reverse: 14_000,
  shuffled: 16_000,
  skip: 8_000,
  'vowel-free': 12_000,
  'sudden-death': 12_000,
  blackout: 28_000,
  mirror: 30_000,
  'double-vowels': 14_000,
  'blind-5': 26_000,
  'shuffled-sprint': 16_000,
  'half-reverse': 15_000,
} as const;

export function getModeParMs(params: {
  sequenceMode?: SequenceMode | undefined;
  twistId?: TwistId | undefined;
  letterCount?: number | undefined;
  clickOnly?: boolean | undefined;
}): number {
  if (params.twistId) {
    return PAR_MS[params.twistId];
  }
  if (params.clickOnly) {
    return PAR_MS.blackout;
  }
  const base26 =
    params.sequenceMode === 'reverse'
      ? PAR_MS.reverse
      : params.sequenceMode === 'shuffled'
        ? PAR_MS.shuffled
        : PAR_MS.classic;
  const count = params.letterCount ?? 26;
  if (count === 26) {
    return base26;
  }
  return Math.round((base26 / 26) * Math.max(1, count));
}
