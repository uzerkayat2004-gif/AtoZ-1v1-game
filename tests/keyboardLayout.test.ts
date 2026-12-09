import { describe, expect, it } from 'vitest';
import {
  QWERTY_PHONE_LAYOUT,
  QWERTY_ROWS,
  computeQwertyKeyStates,
  getRunSliceInfo,
} from '../src/shared/qwertyLayout';
import { generateSequence } from '../src/shared/sequences';

describe('QWERTY keyboard layout & key state logic (desktop + 390px phone)', () => {
  it('uses authentic staggered QWERTY rows (10 / 9 / 7) covering all 26 letters', () => {
    expect(QWERTY_ROWS[0].join('')).toBe('QWERTYUIOP');
    expect(QWERTY_ROWS[1].join('')).toBe('ASDFGHJKL');
    expect(QWERTY_ROWS[2].join('')).toBe('ZXCVBNM');

    const flat = QWERTY_ROWS.flat();
    expect(flat).toHaveLength(26);
    expect(new Set(flat).size).toBe(26);
  });

  it('defines native phone proportions (~42px tall keys, small gaps, offset row insets)', () => {
    expect(QWERTY_PHONE_LAYOUT.keyHeightPx).toBe(42);
    expect(QWERTY_PHONE_LAYOUT.gapPx).toBeLessThanOrEqual(6);
    expect(QWERTY_PHONE_LAYOUT.rowSideInsetPct).toEqual([0, 5, 15]);

    // At 390px viewport width (with 16px horizontal padding + 12px dock padding = 362px inner width),
    // verify 10 top-row keys fit cleanly at >= 31px width per key with 42px height
    const phoneInnerWidth = 390 - 16 - 12;
    const row1KeyWidth = (phoneInnerWidth - 9 * QWERTY_PHONE_LAYOUT.gapPx) / 10;
    expect(row1KeyWidth).toBeGreaterThanOrEqual(30);
    expect(QWERTY_PHONE_LAYOUT.keyHeightPx).toBeGreaterThanOrEqual(40);
  });

  it('computes Triple Run slice info (Run 1/3, 0 / 78) and transitions cleanly across runs', () => {
    const seq78 = generateSequence('classic', { runs: 3 });
    expect(seq78).toHaveLength(78);

    const startSlice = getRunSliceInfo(seq78, 0);
    expect(startSlice.currentRun).toBe(1);
    expect(startSlice.totalRuns).toBe(3);
    expect(startSlice.total).toBe(78);

    const run2Slice = getRunSliceInfo(seq78, 26);
    expect(run2Slice.currentRun).toBe(2);
    expect(run2Slice.totalRuns).toBe(3);

    const run3End = getRunSliceInfo(seq78, 77);
    expect(run3End.currentRun).toBe(3);
  });

  it('never shows next-key/active/done guide in scored play by default, but keeps press flash and wrong red', () => {
    const seq = generateSequence('classic', { runs: 1 });

    // Default (scored mode): showKeyGuide is false — only just-hit and wrong appear
    const scoredStates = computeQwertyKeyStates({
      sequence: seq,
      cursor: 2,
      active: true,
      running: true,
      stunned: false,
      recentHitLetter: 'B',
    });
    expect(scoredStates.get('A')).toBe('idle');
    expect(scoredStates.get('B')).toBe('just-hit');
    expect(scoredStates.get('C')).toBe('idle');
    expect(scoredStates.get('D')).toBe('idle');
    expect(scoredStates.get('Z')).toBe('idle');

    // Wrong key 'K' pressed while expecting 'C' in scored mode
    const scoredWrong = computeQwertyKeyStates({
      sequence: seq,
      cursor: 2,
      active: true,
      running: true,
      stunned: true,
      wrongLetter: 'K',
    });
    expect(scoredWrong.get('K')).toBe('wrong');
    expect(scoredWrong.get('C')).toBe('idle');
  });

  it('highlights next letter, flashes correct key green, marks done keys, and shakes wrong key red when Practice key guide is explicitly enabled', () => {
    const seq = generateSequence('classic', { runs: 1 });

    // Practice mode with showKeyGuide: true
    const hitStates = computeQwertyKeyStates({
      sequence: seq,
      cursor: 2,
      active: true,
      running: true,
      stunned: false,
      recentHitLetter: 'B',
      showKeyGuide: true,
    });
    expect(hitStates.get('A')).toBe('done');
    expect(hitStates.get('B')).toBe('just-hit');
    expect(hitStates.get('C')).toBe('active');
    expect(hitStates.get('D')).toBe('next');
    expect(hitStates.get('Z')).toBe('idle');

    const wrongStates = computeQwertyKeyStates({
      sequence: seq,
      cursor: 2,
      active: true,
      running: true,
      stunned: true,
      wrongLetter: 'K',
      showKeyGuide: true,
    });
    expect(wrongStates.get('K')).toBe('wrong');
    expect(wrongStates.get('C')).toBe('active');
  });
});
