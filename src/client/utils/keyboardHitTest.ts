import { resolveNearestKeyFromRects, type KeyHitRect } from '../../shared/qwertyLayout';

const POINTER_CLICK_DEDUPE_WINDOW_MS = 1000;

export type PointerDownLike = {
  pointerType: string;
  pointerId?: number | undefined;
  button: number;
  clientX: number;
  clientY: number;
  isTrusted?: boolean | undefined;
  target: EventTarget | null;
  currentTarget?: EventTarget | null | undefined;
  preventDefault: () => void;
  stopPropagation: () => void;
};

export type ClickLike = {
  isTrusted?: boolean | undefined;
  detail?: number | undefined;
  preventDefault?: (() => void) | undefined;
};

export type KeyboardPointerMeta = {
  pointerType: string;
  pointerId?: number | undefined;
  centerOffsetNorm?: number | undefined;
};

export type KeyboardPointerGuard = {
  /** When true, desktop mouse clicks on letter keys are blocked (touch/pen still allowed). */
  blockMouse?: boolean | undefined;
  onMouseBlocked?: (() => void) | undefined;
  onUntrustedEvent?: (() => void) | undefined;
};

function computeCenterOffsetNorm(
  clientX: number,
  clientY: number,
  rect: { left: number; right: number; top: number; bottom: number; width?: number; height?: number }
): number | undefined {
  const w = rect.width ?? rect.right - rect.left;
  const h = rect.height ?? rect.bottom - rect.top;
  if (w <= 0 || h <= 0) return undefined;
  const cx = rect.left + w / 2;
  const cy = rect.top + h / 2;
  const dx = (clientX - cx) / (w / 2);
  const dy = (clientY - cy) / (h / 2);
  return Math.round(Math.hypot(dx, dy) * 1000) / 1000;
}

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
      onLetterPress?: (letter: string, meta?: KeyboardPointerMeta) => void,
      guard?: KeyboardPointerGuard
    ): boolean {
      if (!onLetterPress) return false;
      if (e.isTrusted === false) {
        e.preventDefault();
        e.stopPropagation();
        guard?.onUntrustedEvent?.();
        return false;
      }
      if (e.pointerType === 'mouse' && e.button !== 0) return false;
      if (guard?.blockMouse && e.pointerType === 'mouse') {
        e.preventDefault();
        e.stopPropagation();
        recordPointerTrigger(letter, nowMs());
        guard.onMouseBlocked?.();
        return false;
      }
      e.preventDefault();
      e.stopPropagation();
      recordPointerTrigger(letter, nowMs());
      let centerOffsetNorm: number | undefined;
      const el = e.currentTarget as { getBoundingClientRect?: () => DOMRect } | null | undefined;
      if (el && typeof el.getBoundingClientRect === 'function') {
        centerOffsetNorm = computeCenterOffsetNorm(e.clientX, e.clientY, el.getBoundingClientRect());
      }
      onLetterPress(letter, {
        pointerType: e.pointerType,
        ...(typeof e.pointerId === 'number' ? { pointerId: e.pointerId } : {}),
        ...(centerOffsetNorm !== undefined ? { centerOffsetNorm } : {}),
      });
      return true;
    },

    handleKeyClick(
      letter: string,
      e: ClickLike,
      onLetterPress?: (letter: string, meta?: KeyboardPointerMeta) => void,
      guard?: KeyboardPointerGuard
    ): boolean {
      if (!onLetterPress) return false;
      if (e.isTrusted === false) {
        e.preventDefault?.();
        guard?.onUntrustedEvent?.();
        return false;
      }
      if (consumePendingPointerTrigger(letter, nowMs())) {
        return false;
      }
      if (guard?.blockMouse && typeof e.detail === 'number' && e.detail > 0) {
        e.preventDefault?.();
        guard.onMouseBlocked?.();
        return false;
      }
      e.preventDefault?.();
      onLetterPress(letter, { pointerType: 'click' });
      return true;
    },

    handleGridPointerDown(
      gridEl: ParentNode | null,
      e: PointerDownLike,
      onLetterPress?: (letter: string, meta?: KeyboardPointerMeta) => void,
      maxDistancePx = defaultMaxGapPx,
      guard?: KeyboardPointerGuard
    ): string | null {
      if (!onLetterPress || !gridEl) return null;
      if (e.isTrusted === false) {
        e.preventDefault();
        guard?.onUntrustedEvent?.();
        return null;
      }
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

      if (guard?.blockMouse && e.pointerType === 'mouse') {
        e.preventDefault();
        guard.onMouseBlocked?.();
        return null;
      }

      e.preventDefault();
      const matchedRect = rects.find((r) => r.letter === matched);
      const centerOffsetNorm = matchedRect
        ? computeCenterOffsetNorm(e.clientX, e.clientY, matchedRect)
        : undefined;
      onLetterPress(matched, {
        pointerType: e.pointerType,
        ...(typeof e.pointerId === 'number' ? { pointerId: e.pointerId } : {}),
        ...(centerOffsetNorm !== undefined ? { centerOffsetNorm } : {}),
      });
      return matched;
    },

    reset() {
      pendingPointerTimestamps.clear();
    },
  };
}
