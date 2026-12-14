/**
 * Progressive visual & interaction enhancer for the Wajo Feedback Bot launcher.
 *
 * Keeps Wajo's third-party loader script untouched while adding:
 *   - Theme-aware 3D orb mascot (Light Pearl + Indigo / Dark Carbon + Peach-Sand)
 *   - Smooth 60fps cursor & touch eye tracking + subtle 3D tilt (zero layout thrash)
 *   - Hold-and-drag anywhere on screen (persisted per user) while preserving instant single-click open
 *   - Smart anchored chat panel positioning & silky spring open animation
 *   - Idle background pre-warm so the very first click opens the chat immediately
 *   - Automatic clean close whenever hidden (non-Home screens or user Settings toggle)
 */

const LAUNCHER_SELECTOR = 'button[aria-controls="wajo-widget-frame"]';
const FRAME_ID = 'wajo-widget-frame';
const ENHANCED_ATTR = 'data-atoz-wajo-enhanced';
const POS_STORAGE_KEY = 'atoz:wajo:pos:v1';
const RESET_POS_EVENT = 'atoz:wajo-reset-pos';
const SVG_NS = 'http://www.w3.org/2000/svg';
const DRAG_THRESHOLD_PX = 6;
const VIEWPORT_MARGIN_PX = 8;

type SavedOrbPosition = {
  xPct: number;
  yPct: number;
};

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  return el;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function loadSavedPosition(): SavedOrbPosition | null {
  try {
    const raw = window.localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedOrbPosition>;
    if (
      typeof parsed.xPct === 'number' &&
      Number.isFinite(parsed.xPct) &&
      typeof parsed.yPct === 'number' &&
      Number.isFinite(parsed.yPct)
    ) {
      return {
        xPct: clamp(parsed.xPct, 0, 1),
        yPct: clamp(parsed.yPct, 0, 1),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function savePosition(pos: SavedOrbPosition): void {
  try {
    window.localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // ignore storage errors in restricted webviews
  }
}

export function hasCustomWajoLauncherPosition(): boolean {
  if (typeof window === 'undefined') return false;
  return loadSavedPosition() !== null;
}

export function resetWajoLauncherPosition(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(POS_STORAGE_KEY);
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent(RESET_POS_EVENT));
}

function buildInteractiveOrb(): HTMLSpanElement {
  const orb = document.createElement('span');
  orb.className = 'wajo-orb';
  orb.setAttribute('aria-hidden', 'true');

  const sheen = document.createElement('span');
  sheen.className = 'wajo-orb-sheen';
  orb.appendChild(sheen);

  const rim = document.createElement('span');
  rim.className = 'wajo-orb-rim';
  orb.appendChild(rim);

  const faceWrap = document.createElement('span');
  faceWrap.className = 'wajo-face';

  const svg = createSvgEl('svg', {
    class: 'wajo-face-svg',
    viewBox: '0 0 100 100',
    width: '100%',
    height: '100%',
    focusable: 'false',
    'aria-hidden': 'true',
  });

  const blushLeft = createSvgEl('ellipse', {
    class: 'wajo-blush',
    cx: '25',
    cy: '59',
    rx: '5.5',
    ry: '3.1',
  });
  const blushRight = createSvgEl('ellipse', {
    class: 'wajo-blush',
    cx: '75',
    cy: '59',
    rx: '5.5',
    ry: '3.1',
  });
  svg.append(blushLeft, blushRight);

  const eyesGroup = createSvgEl('g', { class: 'wajo-eyes-group' });
  const leftEye = createSvgEl('ellipse', {
    class: 'wajo-eye',
    cx: '35.5',
    cy: '45',
    rx: '6.8',
    ry: '10.6',
  });
  const rightEye = createSvgEl('ellipse', {
    class: 'wajo-eye',
    cx: '64.5',
    cy: '45',
    rx: '6.8',
    ry: '10.6',
  });

  const glintsGroup = createSvgEl('g', { class: 'wajo-glints-group' });
  const leftGlint = createSvgEl('circle', {
    class: 'wajo-eye-glint',
    cx: '37.8',
    cy: '41.4',
    r: '2.3',
  });
  const rightGlint = createSvgEl('circle', {
    class: 'wajo-eye-glint',
    cx: '66.8',
    cy: '41.4',
    r: '2.3',
  });
  glintsGroup.append(leftGlint, rightGlint);
  eyesGroup.append(leftEye, rightEye, glintsGroup);
  svg.append(eyesGroup);

  const mouth = createSvgEl('path', {
    class: 'wajo-mouth',
    d: 'M 40.5 61.5 Q 50 69.5 59.5 61.5',
    fill: 'none',
    'stroke-width': '4.4',
    'stroke-linecap': 'round',
  });
  svg.append(mouth);

  faceWrap.appendChild(svg);
  orb.appendChild(faceWrap);

  return orb;
}

export function initWajoLauncherEnhancer(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let attachedButton: HTMLButtonElement | null = null;
  let orbEl: HTMLSpanElement | null = null;
  let btnObserver: MutationObserver | null = null;
  let cachedCx = 0;
  let cachedCy = 0;
  let rafId = 0;
  let prewarmTimer: number | null = null;
  let prewarmed = false;
  let touchResetTimer: number | null = null;
  let pendingX: number | null = null;
  let pendingY: number | null = null;
  let isHovering = false;

  // Dragging state
  let pointerDown = false;
  let activePointerId: number | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragOrigLeft = 0;
  let dragOrigTop = 0;
  let dragWidth = 42;
  let dragHeight = 42;
  let isDragging = false;
  let suppressClickUntil = 0;
  let savedPos: SavedOrbPosition | null = loadSavedPosition();

  const prefersReducedMotion = (): boolean =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const isWidgetVisible = (): boolean =>
    document.documentElement.dataset.wajoVisible !== '0';

  const refreshCenter = () => {
    if (!attachedButton) return;
    const rect = attachedButton.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      cachedCx = rect.left + rect.width / 2;
      cachedCy = rect.top + rect.height / 2;
    }
  };

  const applyCustomButtonCoords = (left: number, top: number) => {
    if (!attachedButton) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = attachedButton.offsetWidth || dragWidth || 42;
    const h = attachedButton.offsetHeight || dragHeight || 42;
    const clampedLeft = clamp(left, VIEWPORT_MARGIN_PX, Math.max(VIEWPORT_MARGIN_PX, vw - w - VIEWPORT_MARGIN_PX));
    const clampedTop = clamp(top, VIEWPORT_MARGIN_PX, Math.max(VIEWPORT_MARGIN_PX, vh - h - VIEWPORT_MARGIN_PX));

    attachedButton.dataset.wajoCustomPos = '1';
    attachedButton.style.setProperty('--wajo-drag-x', `${Math.round(clampedLeft)}px`);
    attachedButton.style.setProperty('--wajo-drag-y', `${Math.round(clampedTop)}px`);
    cachedCx = clampedLeft + w / 2;
    cachedCy = clampedTop + h / 2;
  };

  const applySavedPositionIfAny = () => {
    if (!attachedButton || !savedPos) return;
    const w = attachedButton.offsetWidth || 42;
    const h = attachedButton.offsetHeight || 42;
    const maxLeft = Math.max(VIEWPORT_MARGIN_PX, window.innerWidth - w - VIEWPORT_MARGIN_PX);
    const maxTop = Math.max(VIEWPORT_MARGIN_PX, window.innerHeight - h - VIEWPORT_MARGIN_PX);
    const left = VIEWPORT_MARGIN_PX + savedPos.xPct * Math.max(0, maxLeft - VIEWPORT_MARGIN_PX);
    const top = VIEWPORT_MARGIN_PX + savedPos.yPct * Math.max(0, maxTop - VIEWPORT_MARGIN_PX);
    applyCustomButtonCoords(left, top);
  };

  const clearCustomPosition = () => {
    savedPos = null;
    if (attachedButton) {
      delete attachedButton.dataset.wajoCustomPos;
      attachedButton.style.removeProperty('--wajo-drag-x');
      attachedButton.style.removeProperty('--wajo-drag-y');
    }
    const frame = document.getElementById(FRAME_ID);
    if (frame) {
      delete frame.dataset.wajoCustomAnchor;
      frame.style.removeProperty('--wajo-frame-left');
      frame.style.removeProperty('--wajo-frame-top');
      frame.style.removeProperty('--wajo-origin-x');
      frame.style.removeProperty('--wajo-origin-y');
    }
    window.requestAnimationFrame(refreshCenter);
  };

  const positionChatFrame = () => {
    const frame = document.getElementById(FRAME_ID);
    if (!frame || !attachedButton) return;

    if (attachedButton.dataset.wajoCustomPos !== '1') {
      delete frame.dataset.wajoCustomAnchor;
      frame.style.removeProperty('--wajo-frame-left');
      frame.style.removeProperty('--wajo-frame-top');
      frame.style.setProperty('--wajo-origin-x', 'right');
      frame.style.setProperty('--wajo-origin-y', 'bottom');
      return;
    }

    const rect = attachedButton.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 10;
    const gap = 10;
    const fw = Math.min(380, vw - pad * 2);
    const fh = Math.min(540, vh - pad * 2 - 64);

    const orbCenterX = rect.left + rect.width / 2;
    const openRightAligned = orbCenterX >= vw / 2;
    const rawLeft = openRightAligned ? rect.right - fw : rect.left;
    const left = clamp(rawLeft, pad, Math.max(pad, vw - fw - pad));

    const spaceAbove = rect.top - pad - gap;
    const spaceBelow = vh - rect.bottom - pad - gap;
    const openAbove = spaceAbove >= spaceBelow;
    const rawTop = openAbove ? rect.top - fh - gap : rect.bottom + gap;
    const top = clamp(rawTop, pad, Math.max(pad, vh - fh - pad));

    frame.dataset.wajoCustomAnchor = '1';
    frame.style.setProperty('--wajo-frame-left', `${Math.round(left)}px`);
    frame.style.setProperty('--wajo-frame-top', `${Math.round(top)}px`);
    frame.style.setProperty('--wajo-origin-x', openRightAligned ? 'right' : 'left');
    frame.style.setProperty('--wajo-origin-y', openAbove ? 'bottom' : 'top');
  };

  const resetPose = () => {
    if (!orbEl) return;
    orbEl.style.setProperty('--wajo-eye-x', '0px');
    orbEl.style.setProperty('--wajo-eye-y', '0px');
    orbEl.style.setProperty('--wajo-glint-x', '0px');
    orbEl.style.setProperty('--wajo-glint-y', '0px');
    orbEl.style.setProperty('--wajo-rx', '0deg');
    orbEl.style.setProperty('--wajo-ry', '0deg');
  };

  const applyLookAt = (clientX: number, clientY: number) => {
    if (!orbEl || !attachedButton || prefersReducedMotion() || !isWidgetVisible()) return;
    if (cachedCx === 0 && cachedCy === 0) {
      refreshCenter();
    }
    const dx = clientX - cachedCx;
    const dy = clientY - cachedCy;
    const dist = Math.hypot(dx, dy);

    const nx = dist > 0.5 ? dx / dist : 0;
    const ny = dist > 0.5 ? dy / dist : 0;

    const eyeReach = dist / (dist + 68);
    const eyeX = nx * eyeReach * 4.4;
    const eyeY = ny * eyeReach * 3.4;

    const glintX = nx * eyeReach * 1.3;
    const glintY = ny * eyeReach * 1.1;

    const near = Math.max(0, 1 - dist / 240);
    const tiltStrength = isHovering ? 18 : 5 + near * 12;
    const ry = nx * tiltStrength;
    const rx = -ny * tiltStrength;

    orbEl.style.setProperty('--wajo-eye-x', `${eyeX.toFixed(2)}px`);
    orbEl.style.setProperty('--wajo-eye-y', `${eyeY.toFixed(2)}px`);
    orbEl.style.setProperty('--wajo-glint-x', `${glintX.toFixed(2)}px`);
    orbEl.style.setProperty('--wajo-glint-y', `${glintY.toFixed(2)}px`);
    orbEl.style.setProperty('--wajo-rx', `${rx.toFixed(2)}deg`);
    orbEl.style.setProperty('--wajo-ry', `${ry.toFixed(2)}deg`);
  };

  const scheduleLookAt = (clientX: number, clientY: number) => {
    pendingX = clientX;
    pendingY = clientY;
    if (rafId) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      if (pendingX !== null && pendingY !== null) {
        applyLookAt(pendingX, pendingY);
      }
    });
  };

  /**
   * Silently pre-warm Wajo's lazy iframe in the background once the page is idle.
   * Wajo's loader creates the iframe on first toggle (`display: none` until ready),
   * and an immediate second toggle sets `isOpen = false` while keeping the iframe
   * alive and loading — so the user's first click opens the chat in 0ms.
   */
  const runSilentPrewarm = () => {
    if (prewarmed || !attachedButton || !isWidgetVisible()) return;
    if (document.getElementById(FRAME_ID)) {
      prewarmed = true;
      return;
    }
    if (attachedButton.getAttribute('aria-expanded') === 'true') {
      prewarmed = true;
      return;
    }
    prewarmed = true;
    const prevFocus = document.activeElement as HTMLElement | null;
    attachedButton.dataset.wajoPrewarming = '1';
    try {
      attachedButton.click();
      attachedButton.click();
    } finally {
      delete attachedButton.dataset.wajoPrewarming;
      if (document.activeElement === attachedButton) {
        attachedButton.blur();
        if (prevFocus && prevFocus !== document.body && typeof prevFocus.focus === 'function') {
          prevFocus.focus({ preventScroll: true });
        }
      }
    }
    positionChatFrame();
  };

  const schedulePrewarm = () => {
    if (prewarmed || prewarmTimer !== null || !attachedButton || !isWidgetVisible()) return;
    prewarmTimer = window.setTimeout(() => {
      prewarmTimer = null;
      runSilentPrewarm();
    }, 850);
  };

  const closeChatIfOpen = () => {
    if (!attachedButton) return;
    if (attachedButton.getAttribute('aria-expanded') !== 'true') return;
    const prevFocus = document.activeElement as HTMLElement | null;
    attachedButton.click();
    if (document.activeElement === attachedButton) {
      attachedButton.blur();
      if (prevFocus && prevFocus !== document.body && typeof prevFocus.focus === 'function') {
        prevFocus.focus({ preventScroll: true });
      }
    }
  };

  // --- Drag handlers on the launcher button ---
  const onButtonPointerDown = (e: PointerEvent) => {
    if (!attachedButton) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const rect = attachedButton.getBoundingClientRect();
    pointerDown = true;
    activePointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragOrigLeft = rect.left;
    dragOrigTop = rect.top;
    dragWidth = rect.width || 42;
    dragHeight = rect.height || 42;
    isDragging = false;
  };

  const onWindowPointerMove = (e: PointerEvent) => {
    if (pointerDown && activePointerId === e.pointerId && attachedButton) {
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;

      if (!isDragging && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        isDragging = true;
        attachedButton.dataset.wajoDragging = '1';
        try {
          attachedButton.setPointerCapture(e.pointerId);
        } catch {
          // synthetic events may not have a capturable pointer
        }
      }

      if (isDragging) {
        applyCustomButtonCoords(dragOrigLeft + dx, dragOrigTop + dy);
        if (orbEl && !prefersReducedMotion()) {
          const vx = clamp(dx * 0.08, -4.2, 4.2);
          const vy = clamp(dy * 0.08, -3.2, 3.2);
          orbEl.style.setProperty('--wajo-eye-x', `${vx.toFixed(2)}px`);
          orbEl.style.setProperty('--wajo-eye-y', `${vy.toFixed(2)}px`);
          orbEl.style.setProperty('--wajo-rx', `${clamp(-vy * 3, -12, 12).toFixed(2)}deg`);
          orbEl.style.setProperty('--wajo-ry', `${clamp(vx * 3, -12, 12).toFixed(2)}deg`);
        }
        positionChatFrame();
        return;
      }
    }

    if (!orbEl) return;
    scheduleLookAt(e.clientX, e.clientY);
  };

  const finishDrag = (e: PointerEvent) => {
    if (!pointerDown || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    pointerDown = false;
    const wasDragging = isDragging;
    isDragging = false;

    if (attachedButton && activePointerId !== null) {
      try {
        if (attachedButton.hasPointerCapture(activePointerId)) {
          attachedButton.releasePointerCapture(activePointerId);
        }
      } catch {
        // ignore
      }
    }
    activePointerId = null;

    if (wasDragging && attachedButton) {
      delete attachedButton.dataset.wajoDragging;
      suppressClickUntil = performance.now() + 80;

      const rect = attachedButton.getBoundingClientRect();
      const maxLeft = Math.max(1, window.innerWidth - rect.width - VIEWPORT_MARGIN_PX * 2);
      const maxTop = Math.max(1, window.innerHeight - rect.height - VIEWPORT_MARGIN_PX * 2);
      savedPos = {
        xPct: clamp((rect.left - VIEWPORT_MARGIN_PX) / maxLeft, 0, 1),
        yPct: clamp((rect.top - VIEWPORT_MARGIN_PX) / maxTop, 0, 1),
      };
      savePosition(savedPos);
      refreshCenter();
      positionChatFrame();
      resetPose();
    }
  };

  const onButtonClickCapture = (e: MouseEvent) => {
    if (attachedButton?.dataset.wajoPrewarming === '1') return;
    if (performance.now() < suppressClickUntil) {
      suppressClickUntil = 0;
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
    // Position frame cleanly right as Wajo opens it
    window.requestAnimationFrame(positionChatFrame);
  };

  const onPointerLeave = () => {
    isHovering = false;
    if (!isDragging) resetPose();
  };

  const onTouch = (e: TouchEvent) => {
    if (!orbEl || isDragging || e.touches.length === 0) return;
    const t = e.touches[0];
    if (!t) return;
    if (touchResetTimer !== null) {
      window.clearTimeout(touchResetTimer);
      touchResetTimer = null;
    }
    scheduleLookAt(t.clientX, t.clientY);
  };

  const onTouchEnd = () => {
    if (isDragging) return;
    if (touchResetTimer !== null) {
      window.clearTimeout(touchResetTimer);
    }
    touchResetTimer = window.setTimeout(() => {
      touchResetTimer = null;
      if (!isDragging) resetPose();
    }, 1100);
  };

  const onButtonEnter = () => {
    isHovering = true;
    refreshCenter();
  };

  const onButtonLeave = () => {
    isHovering = false;
  };

  const onResizeOrOrientation = () => {
    if (savedPos) {
      applySavedPositionIfAny();
    } else {
      refreshCenter();
    }
    positionChatFrame();
  };

  const onResetPositionEvent = () => {
    clearCustomPosition();
  };

  const attachToButton = (btn: HTMLButtonElement) => {
    if (attachedButton === btn) return;
    if (btn.getAttribute(ENHANCED_ATTR) === '1') {
      attachedButton = btn;
      orbEl = btn.querySelector('.wajo-orb');
      applySavedPositionIfAny();
      refreshCenter();
      schedulePrewarm();
      return;
    }

    attachedButton = btn;
    btn.setAttribute(ENHANCED_ATTR, '1');
    btn.title = 'Feedback Bot — Click to chat, drag to move';
    orbEl = buildInteractiveOrb();
    btn.appendChild(orbEl);

    btn.addEventListener('pointerdown', onButtonPointerDown);
    btn.addEventListener('click', onButtonClickCapture, true);
    btn.addEventListener('pointerenter', onButtonEnter);
    btn.addEventListener('pointerleave', onButtonLeave);

    btnObserver = new MutationObserver(() => {
      window.requestAnimationFrame(positionChatFrame);
    });
    btnObserver.observe(btn, { attributes: true, attributeFilter: ['aria-expanded'] });

    window.requestAnimationFrame(() => {
      applySavedPositionIfAny();
      refreshCenter();
      positionChatFrame();
      schedulePrewarm();
    });
  };

  const tryAttach = (): boolean => {
    const btn = document.querySelector<HTMLButtonElement>(LAUNCHER_SELECTOR);
    if (!btn) return false;
    attachToButton(btn);
    return true;
  };

  const bodyObserver = new MutationObserver(() => {
    if (!attachedButton) {
      tryAttach();
    }
    if (
      attachedButton?.getAttribute('aria-expanded') === 'true' &&
      document.getElementById(FRAME_ID)
    ) {
      positionChatFrame();
    }
  });
  if (document.body) {
    tryAttach();
    bodyObserver.observe(document.body, { childList: true, subtree: false });
  }

  const rootObserver = new MutationObserver(() => {
    if (!isWidgetVisible()) {
      closeChatIfOpen();
    } else {
      schedulePrewarm();
      window.requestAnimationFrame(() => {
        if (savedPos) applySavedPositionIfAny();
        else refreshCenter();
        positionChatFrame();
      });
    }
  });
  rootObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-screen', 'data-wajo-visible', 'class'],
  });

  window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
  window.addEventListener('pointerup', finishDrag, { passive: true });
  window.addEventListener('pointercancel', finishDrag, { passive: true });
  document.documentElement.addEventListener('pointerleave', onPointerLeave, { passive: true });
  window.addEventListener('touchstart', onTouch, { passive: true });
  window.addEventListener('touchmove', onTouch, { passive: true });
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('resize', onResizeOrOrientation, { passive: true });
  window.addEventListener('orientationchange', onResizeOrOrientation, { passive: true });
  window.addEventListener(RESET_POS_EVENT, onResetPositionEvent);

  return () => {
    bodyObserver.disconnect();
    rootObserver.disconnect();
    btnObserver?.disconnect();
    window.removeEventListener('pointermove', onWindowPointerMove);
    window.removeEventListener('pointerup', finishDrag);
    window.removeEventListener('pointercancel', finishDrag);
    document.documentElement.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('touchstart', onTouch);
    window.removeEventListener('touchmove', onTouch);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('resize', onResizeOrOrientation);
    window.removeEventListener('orientationchange', onResizeOrOrientation);
    window.removeEventListener(RESET_POS_EVENT, onResetPositionEvent);
    if (attachedButton) {
      attachedButton.removeEventListener('pointerdown', onButtonPointerDown);
      attachedButton.removeEventListener('click', onButtonClickCapture, true);
      attachedButton.removeEventListener('pointerenter', onButtonEnter);
      attachedButton.removeEventListener('pointerleave', onButtonLeave);
    }
    if (rafId) window.cancelAnimationFrame(rafId);
    if (prewarmTimer !== null) window.clearTimeout(prewarmTimer);
    if (touchResetTimer !== null) window.clearTimeout(touchResetTimer);
  };
}
