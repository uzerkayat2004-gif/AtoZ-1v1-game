import type { SequenceMode, TwistId } from './types';

/**
 * Baseline realistic human par times (ms) tuned to each mode's input method.
 * Click/tap-only Mirror mode is intentionally much slower than keyboard runs.
 * No Boss target or bot target in any mode may go faster than its par.
 */
export const PAR_MS = {
  classic: 11_000,
  'first-half': 8_500,
  reverse: 15_000,
  shuffled: 17_000,
  skip: 9_000,
  'skip-two': 8_500,
  'vowel-free': 13_000,
  mirror: 32_000,
  'double-vowels': 15_000,
  'shuffled-sprint': 17_000,
  'half-reverse': 16_000,
  'alphabet-sandwich': 18_000,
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
    return PAR_MS.mirror;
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
