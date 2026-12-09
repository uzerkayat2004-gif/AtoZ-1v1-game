export type HapticKind = 'hit' | 'mistake' | 'combo' | 'finish' | 'pb';

const PATTERNS: Record<HapticKind, number | number[]> = {
  hit: 8,
  mistake: [18, 22, 18],
  combo: [10, 18, 12],
  finish: [14, 24, 28],
  pb: [16, 26, 18, 26, 42],
};

/**
 * Triggers subtle mobile vibration feedback when supported and enabled.
 * Safe no-op on desktop browsers and iOS Safari without Vibration API.
 */
export function triggerHaptic(kind: HapticKind, enabled = true): void {
  if (!enabled) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    // Ignore blocked/unsupported vibration calls
  }
}
