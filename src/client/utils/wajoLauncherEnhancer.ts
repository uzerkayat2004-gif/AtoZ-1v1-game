/**
 * Progressive visual enhancer for the Wajo Feedback Bot floating launcher button.
 *
 * Never modifies the third-party Wajo loader script, click handlers, ARIA state,
 * or iframe lifecycle. Instead, it attaches a pointer-events-none themed 3D orb
 * face inside Wajo's native launcher button so the mascot:
 *   - adapts cleanly to AtoZ 1v1's Light and Dark themes,
 *   - tilts in subtle 3D toward the cursor / touch, and
 *   - tracks the cursor continuously with its eyes at 60fps with zero layout thrash.
 */

const LAUNCHER_SELECTOR = 'button[aria-controls="wajo-widget-frame"]';
const ENHANCED_ATTR = 'data-atoz-wajo-enhanced';
const SVG_NS = 'http://www.w3.org/2000/svg';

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

  // Soft cheeks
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

  // Blinking eye group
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

  // Extra-parallax catchlights inside the eyes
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

  // Friendly smile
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
  let cachedCx = 0;
  let cachedCy = 0;
  let rafId = 0;
  let touchResetTimer: number | null = null;
  let pendingX: number | null = null;
  let pendingY: number | null = null;
  let isHovering = false;

  const prefersReducedMotion = (): boolean =>
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const refreshCenter = () => {
    if (!attachedButton) return;
    const rect = attachedButton.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      cachedCx = rect.left + rect.width / 2;
      cachedCy = rect.top + rect.height / 2;
    }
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
    if (!orbEl || !attachedButton || prefersReducedMotion()) return;
    if (cachedCx === 0 && cachedCy === 0) {
      refreshCenter();
    }
    const dx = clientX - cachedCx;
    const dy = clientY - cachedCy;
    const dist = Math.hypot(dx, dy);

    const nx = dist > 0.5 ? dx / dist : 0;
    const ny = dist > 0.5 ? dy / dist : 0;

    // Smooth non-linear reach so eyes track naturally both up-close and across the screen
    const eyeReach = dist / (dist + 68);
    const eyeX = nx * eyeReach * 4.4;
    const eyeY = ny * eyeReach * 3.4;

    // Subtle parallax on eye glints
    const glintX = nx * eyeReach * 1.3;
    const glintY = ny * eyeReach * 1.1;

    // Gentle 3D orb tilt: subtle glance from afar, richer 3D perspective when hovering near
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

  const onPointerMove = (e: PointerEvent) => {
    if (!orbEl) return;
    scheduleLookAt(e.clientX, e.clientY);
  };

  const onPointerLeave = () => {
    isHovering = false;
    resetPose();
  };

  const onTouch = (e: TouchEvent) => {
    if (!orbEl || e.touches.length === 0) return;
    const t = e.touches[0];
    if (!t) return;
    if (touchResetTimer !== null) {
      window.clearTimeout(touchResetTimer);
      touchResetTimer = null;
    }
    scheduleLookAt(t.clientX, t.clientY);
  };

  const onTouchEnd = () => {
    if (touchResetTimer !== null) {
      window.clearTimeout(touchResetTimer);
    }
    touchResetTimer = window.setTimeout(() => {
      touchResetTimer = null;
      resetPose();
    }, 1100);
  };

  const onButtonEnter = () => {
    isHovering = true;
    refreshCenter();
  };

  const onButtonLeave = () => {
    isHovering = false;
  };

  const onResizeOrScroll = () => {
    refreshCenter();
  };

  const attachToButton = (btn: HTMLButtonElement) => {
    if (attachedButton === btn) return;
    if (btn.getAttribute(ENHANCED_ATTR) === '1') {
      attachedButton = btn;
      orbEl = btn.querySelector('.wajo-orb');
      refreshCenter();
      return;
    }

    attachedButton = btn;
    btn.setAttribute(ENHANCED_ATTR, '1');
    orbEl = buildInteractiveOrb();
    btn.appendChild(orbEl);

    btn.addEventListener('pointerenter', onButtonEnter);
    btn.addEventListener('pointerleave', onButtonLeave);
    window.requestAnimationFrame(refreshCenter);
  };

  const tryAttach = (): boolean => {
    const btn = document.querySelector<HTMLButtonElement>(LAUNCHER_SELECTOR);
    if (!btn) return false;
    attachToButton(btn);
    return true;
  };

  // Watch for Wajo's deferred script appending the launcher button
  const bodyObserver = new MutationObserver(() => {
    if (tryAttach()) {
      bodyObserver.disconnect();
    }
  });
  if (!tryAttach() && document.body) {
    bodyObserver.observe(document.body, { childList: true, subtree: false });
  }

  // Refresh cached center whenever active screen or viewport layout changes
  const screenObserver = new MutationObserver(() => {
    window.requestAnimationFrame(refreshCenter);
  });
  screenObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-screen', 'class'],
  });

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onPointerLeave, { passive: true });
  window.addEventListener('touchstart', onTouch, { passive: true });
  window.addEventListener('touchmove', onTouch, { passive: true });
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('resize', onResizeOrScroll, { passive: true });
  window.addEventListener('orientationchange', onResizeOrScroll, { passive: true });

  return () => {
    bodyObserver.disconnect();
    screenObserver.disconnect();
    window.removeEventListener('pointermove', onPointerMove);
    document.documentElement.removeEventListener('pointerleave', onPointerLeave);
    window.removeEventListener('touchstart', onTouch);
    window.removeEventListener('touchmove', onTouch);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('resize', onResizeOrScroll);
    window.removeEventListener('orientationchange', onResizeOrScroll);
    if (attachedButton) {
      attachedButton.removeEventListener('pointerenter', onButtonEnter);
      attachedButton.removeEventListener('pointerleave', onButtonLeave);
    }
    if (rafId) {
      window.cancelAnimationFrame(rafId);
    }
    if (touchResetTimer !== null) {
      window.clearTimeout(touchResetTimer);
    }
  };
}
