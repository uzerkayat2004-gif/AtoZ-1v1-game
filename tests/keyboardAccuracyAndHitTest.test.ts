import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { resolveNearestKeyFromRects, type KeyHitRect } from '../src/shared/qwertyLayout';
import { extractKeyboardEventLetter } from '../src/shared/typingEngine';
import {
  createKeyboardPointerController,
  type PointerDownLike,
} from '../src/client/utils/keyboardHitTest';

const SAMPLE_PHONE_RECTS: KeyHitRect[] = [
  // Row 1 (y: 100..142, 4px gap)
  { letter: 'Q', left: 10, right: 41, top: 100, bottom: 142 },
  { letter: 'W', left: 45, right: 76, top: 100, bottom: 142 },
  { letter: 'E', left: 80, right: 111, top: 100, bottom: 142 },
  // Row 2 (y: 148..190, 5% offset)
  { letter: 'A', left: 26, right: 57, top: 148, bottom: 190 },
  { letter: 'S', left: 61, right: 92, top: 148, bottom: 190 },
  // Row 3 (y: 196..238, 15% offset)
  { letter: 'Z', left: 52, right: 83, top: 196, bottom: 238 },
];

function makePointer(
  overrides: Partial<PointerDownLike> = {}
): PointerDownLike {
  return {
    pointerType: 'touch',
    button: 0,
    clientX: 0,
    clientY: 0,
    target: null,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...overrides,
  };
}

describe('Keyboard click & touch accuracy upgrade', () => {
  it('resolves direct hits and inter-key / inter-row gaps accurately for both right and wrong keys without bias', () => {
    // Direct hit inside W (even if target might be A) -> must always return W
    expect(resolveNearestKeyFromRects(60, 120, SAMPLE_PHONE_RECTS, 28)).toBe('W');

    // Click inside the 4px horizontal gap between Q (..41) and W (45..):
    // 42 is closer to Q; 44 is closer to W -> zero expected-key bias
    expect(resolveNearestKeyFromRects(42, 120, SAMPLE_PHONE_RECTS, 28)).toBe('Q');
    expect(resolveNearestKeyFromRects(44, 120, SAMPLE_PHONE_RECTS, 28)).toBe('W');

    // Click inside the 6px vertical gap between Row 1 (..142) and Row 2 (148..):
    // 143 above A (x=35) is closer to Q; 146 above A (x=35) is closer to A
    expect(resolveNearestKeyFromRects(35, 143, SAMPLE_PHONE_RECTS, 28)).toBe('Q');
    expect(resolveNearestKeyFromRects(35, 146, SAMPLE_PHONE_RECTS, 28)).toBe('A');

    // Tap slightly left in row 3 margin next to Z -> rescues to Z
    expect(resolveNearestKeyFromRects(40, 215, SAMPLE_PHONE_RECTS, 28)).toBe('Z');

    // Tap far outside keyboard dock (> 28px away) -> null
    expect(resolveNearestKeyFromRects(60, 300, SAMPLE_PHONE_RECTS, 28)).toBeNull();
  });

  it('handles multi-touch, rapid double-taps, pointer+click dedupe, and programmatic clicks cleanly', () => {
    let now = 1000;
    const ctrl = createKeyboardPointerController({ nowMs: () => now, maxGapDistancePx: 28 });
    const pressed: string[] = [];
    const onPress = (l: string) => pressed.push(l);

    // 1. Direct touch pointerdown followed by trailing browser click -> fires ONCE
    const p1 = makePointer({ pointerType: 'touch', clientX: 25, clientY: 120 });
    expect(ctrl.handleKeyPointerDown('Q', p1, onPress)).toBe(true);
    expect(p1.preventDefault).toHaveBeenCalledTimes(1);
    expect(p1.stopPropagation).toHaveBeenCalledTimes(1);
    expect(ctrl.handleKeyClick('Q', { preventDefault: vi.fn() }, onPress)).toBe(false);
    expect(pressed).toEqual(['Q']);

    // 2. Rapid double-tap on the same key (Double Vowels A -> A within 60ms) fires TWICE cleanly
    const pA1 = makePointer({ pointerType: 'touch', clientX: 40, clientY: 165 });
    const pA2 = makePointer({ pointerType: 'touch', clientX: 40, clientY: 165 });
    expect(ctrl.handleKeyPointerDown('A', pA1, onPress)).toBe(true);
    now += 60;
    expect(ctrl.handleKeyPointerDown('A', pA2, onPress)).toBe(true);
    // Trailing synthetic clicks for both taps are deduped cleanly
    expect(ctrl.handleKeyClick('A', {}, onPress)).toBe(false);
    expect(ctrl.handleKeyClick('A', {}, onPress)).toBe(false);
    expect(pressed).toEqual(['Q', 'A', 'A']);

    // 3. Programmatic / accessibility .click() without prior pointerdown fires once
    expect(ctrl.handleKeyClick('E', { preventDefault: vi.fn() }, onPress)).toBe(true);
    expect(pressed).toEqual(['Q', 'A', 'A', 'E']);

    // 4. Right-click (mouse button !== 0) is ignored cleanly
    const rightClick = makePointer({ pointerType: 'mouse', button: 2 });
    expect(ctrl.handleKeyPointerDown('S', rightClick, onPress)).toBe(false);
    expect(pressed).toEqual(['Q', 'A', 'A', 'E']);
  });

  it('rescues gap taps inside keyboard container without hijacking modifier buttons', () => {
    const ctrl = createKeyboardPointerController({ maxGapDistancePx: 28 });
    const pressed: string[] = [];
    const onPress = (l: string) => pressed.push(l);

    const fakeButtons = SAMPLE_PHONE_RECTS.map((r) => ({
      dataset: { key: r.letter },
      getBoundingClientRect: () => ({
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.right - r.left,
        height: r.bottom - r.top,
      }),
    }));

    const fakeGrid = {
      querySelectorAll: () => fakeButtons,
    } as unknown as ParentNode;

    // Gap target (not inside a <button>) at x=78, y=120 -> closer to E (80..111) than W (45..76)? 78 is 2px from W (76) and 2px from E (80); exact midpoint prefers first found (W), 79 picks E!
    const gapEvent = makePointer({
      clientX: 79,
      clientY: 120,
      target: { closest: () => null } as unknown as EventTarget,
    });
    expect(ctrl.handleGridPointerDown(fakeGrid, gapEvent, onPress)).toBe('E');
    expect(pressed).toEqual(['E']);

    // Tap inside a control button (closest('button') truthy) -> returns null, does NOT hijack
    const controlBtnEvent = makePointer({
      clientX: 20,
      clientY: 120,
      target: { closest: () => ({ tagName: 'BUTTON' }) } as unknown as EventTarget,
    });
    expect(ctrl.handleGridPointerDown(fakeGrid, controlBtnEvent, onPress)).toBeNull();
    expect(pressed).toEqual(['E']);
  });

  it('extracts A-Z from physical keys cleanly and rescues Unidentified Android/IME keys via code', () => {
    expect(extractKeyboardEventLetter({ key: 'a', code: 'KeyA' })).toBe('A');
    expect(extractKeyboardEventLetter({ key: 'z', code: 'KeyY' })).toBe('Z'); // Preserves QWERTZ/Dvorak
    expect(extractKeyboardEventLetter({ key: 'Unidentified', code: 'KeyM' })).toBe('M');
    expect(extractKeyboardEventLetter({ key: 'Shift', code: 'ShiftLeft' })).toBeNull();
    expect(extractKeyboardEventLetter({ key: 'Unidentified', code: 'Enter' })).toBeNull();
  });

  it('keeps keycap button nodes stable (no remounting), enforces touch-action none, and promotes GO on sub-frame clicks', () => {
    const ribbonSrc = readFileSync(
      resolve(process.cwd(), 'src/client/components/KeyRibbon.tsx'),
      'utf8'
    );
    const mechSrc = readFileSync(
      resolve(process.cwd(), 'src/client/components/MechanicalKeyboard3D.tsx'),
      'utf8'
    );
    const cssSrc = readFileSync(resolve(process.cwd(), 'src/client/index.css'), 'utf8');
    const arenaSrc = readFileSync(resolve(process.cwd(), 'src/client/views/ArenaView.tsx'), 'utf8');

    expect(ribbonSrc).toContain('key={letter}');
    expect(ribbonSrc).not.toContain('<motion.button');
    expect(ribbonSrc).toContain('touch-none');
    expect(mechSrc).toContain('key={letter}');
    expect(mechSrc).not.toContain('<motion.button');
    expect(mechSrc).toContain('touch-none');
    expect(cssSrc).toContain('touch-action: none');
    expect(arenaSrc).toContain('resolveCountdownGoTransition');
  });
});
