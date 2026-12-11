import { resolveNearestKeyFromRects, type KeyHitRect } from '../../shared/qwertyLayout';

const POINTER_CLICK_DEDUPE_WINDOW_MS = 1000;

export type PointerDownLike = {
  pointerType: string;
  button: number;
  clientX: number;
  clientY: number;
  target: EventTarget | null;
  preventDefault: () => void;
  stopPropagation: () => void;
};

export type ClickLike = {
  preventDefault?: (() => void) | undefined;
};

/**
 * Collects screen-space bounding boxes for every visible `[data-key]` button
 * inside a QWERTY grid container.
 */
export function collectKeyHitRects(containerEl: ParentNode): KeyHitRect[] {
  const nodes = containerEl.querySelectorAll<HTMLElement>('button[data-key]');
  const rects: KeyHitRect[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i]!;
    const letter = el.dataset.key;
    if (!letter) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    rects.push({
      letter,
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
    });
  }
  return rects;
}

/**
 * Shared input controller for both mobile and desktop on-screen keyboards:
 * - Accepts multi-touch finger rollover without blocking non-primary touch pointers.
 * - Fires synchronously on `pointerdown` for zero-lag response.
 * - Deduplicates the trailing browser-synthesized `click` event per key so real
 *   taps never double-fire while rapid double-taps (`A -> A`) and programmatic
 *   `.click()` / keyboard accessibility activation always fire once.
 * - Rescues gap clicks inside the QWERTY grid via nearest-key geometry.
 */
export function createKeyboardPointerController(options?: {
  nowMs?: () => number;
  maxGapDistancePx?: number;
}) {
  const nowMs = options?.nowMs ?? (() => performance.now());
  const defaultMaxGapPx = options?.maxGapDistancePx ?? 28;
  const pendingPointerTimestamps = new Map<string, number[]>();

  const pruneQueue = (letter: string, now: number): number[] => {
    const existing = pendingPointerTimestamps.get(letter);
    if (!existing || existing.length === 0) return [];
    const fresh = existing.filter((ts) => now - ts <= POINTER_CLICK_DEDUPE_WINDOW_MS);
    if (fresh.length === 0) {
      pendingPointerTimestamps.delete(letter);
    } else if (fresh.length !== existing.length) {
      pendingPointerTimestamps.set(letter, fresh);
    }
    return fresh;
  };

  const recordPointerTrigger = (letter: string, now: number) => {
    const fresh = pruneQueue(letter, now);
    fresh.push(now);
    pendingPointerTimestamps.set(letter, fresh);
  };

  const consumePendingPointerTrigger = (letter: string, now: number): boolean => {
    const fresh = pruneQueue(letter, now);
    if (fresh.length === 0) return false;
    fresh.shift();
    if (fresh.length === 0) {
      pendingPointerTimestamps.delete(letter);
    } else {
      pendingPointerTimestamps.set(letter, fresh);
    }
    return true;
  };

  return {
    handleKeyPointerDown(
      letter: string,
      e: PointerDownLike,
      onLetterPress?: (letter: string) => void
    ): boolean {
      if (!onLetterPress) return false;
      if (e.pointerType === 'mouse' && e.button !== 0) return false;
      e.preventDefault();
      e.stopPropagation();
      recordPointerTrigger(letter, nowMs());
      onLetterPress(letter);
      return true;
    },

    handleKeyClick(
      letter: string,
      e: ClickLike,
      onLetterPress?: (letter: string) => void
    ): boolean {
      if (!onLetterPress) return false;
      if (consumePendingPointerTrigger(letter, nowMs())) {
        return false;
      }
      e.preventDefault?.();
      onLetterPress(letter);
      return true;
    },

    handleGridPointerDown(
      gridEl: ParentNode | null,
      e: PointerDownLike,
      onLetterPress?: (letter: string) => void,
      maxDistancePx = defaultMaxGapPx
    ): string | null {
      if (!onLetterPress || !gridEl) return null;
      if (e.pointerType === 'mouse' && e.button !== 0) return null;

      // Never intercept clicks that landed directly on any control or letter <button>.
      if (
        e.target &&
        typeof (e.target as { closest?: unknown }).closest === 'function' &&
        (e.target as Element).closest('button')
      ) {
        return null;
      }

      const rects = collectKeyHitRects(gridEl);
      const matched = resolveNearestKeyFromRects(e.clientX, e.clientY, rects, maxDistancePx);
      if (!matched) return null;

      e.preventDefault();
      onLetterPress(matched);
      return matched;
    },

    reset() {
      pendingPointerTimestamps.clear();
    },
  };
}
