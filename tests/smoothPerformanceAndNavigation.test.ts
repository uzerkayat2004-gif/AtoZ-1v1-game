import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FOCUS_REFRESH_COOLDOWN_MS,
  shouldAllowFocusRefresh,
} from '../src/client/engine/navPerf';

const ROOT = resolve(__dirname, '..');

describe('Smooth UI compositing, navigation preloading, and scroll optimization', () => {
  it('throttles window focus init refreshes and skips hidden, offline, or in-arena states', () => {
    const base = 1_700_000_000_000;
    expect(
      shouldAllowFocusRefresh(base, base + FOCUS_REFRESH_COOLDOWN_MS - 1, {
        hidden: false,
        online: true,
        screenKind: 'home',
      }),
    ).toBe(false);

    expect(
      shouldAllowFocusRefresh(base, base + FOCUS_REFRESH_COOLDOWN_MS, {
        hidden: true,
        online: true,
        screenKind: 'home',
      }),
    ).toBe(false);

    expect(
      shouldAllowFocusRefresh(base, base + FOCUS_REFRESH_COOLDOWN_MS, {
        hidden: false,
        online: false,
        screenKind: 'home',
      }),
    ).toBe(false);

    expect(
      shouldAllowFocusRefresh(base, base + FOCUS_REFRESH_COOLDOWN_MS, {
        hidden: false,
        online: true,
        screenKind: 'arena',
      }),
    ).toBe(false);

    expect(
      shouldAllowFocusRefresh(base, base + FOCUS_REFRESH_COOLDOWN_MS, {
        hidden: false,
        online: true,
        screenKind: 'home',
      }),
    ).toBe(true);
  });

  it('removes heavy backdrop-filter blur from cards/docks and adds GPU tab-enter keyframes', () => {
    const css = readFileSync(resolve(ROOT, 'src/client/index.css'), 'utf8');
    expect(css).not.toMatch(/backdrop-filter:\s*blur\(2[0-9]px\)/);
    expect(css).not.toMatch(/\.band-(?:sky|lavender)[^}]*backdrop-filter:\s*blur\(/s);
    expect(css).toContain('@keyframes tab-enter');
    expect(css).toContain('.animate-tab-enter');
  });

  it('removes multi-hundred-pixel CSS blurs and pauses ambient canvas when tab is hidden', () => {
    const bgSrc = readFileSync(resolve(ROOT, 'src/client/components/AmbientAlphabetBg.tsx'), 'utf8');
    expect(bgSrc).not.toMatch(/blur-\[1[45]0px\]/);
    expect(bgSrc).not.toContain('maskImage:');
    expect(bgSrc).toContain('visibilitychange');
    expect(bgSrc).toContain('Math.min(1.25, window.devicePixelRatio');
  });

  it('keeps TiltGlassCard free of mousemove React state, pauses offscreen LiveDuelPreview, and uses IntersectionObserver on WebsiteLandingView', () => {
    const tiltSrc = readFileSync(resolve(ROOT, 'src/client/components/TiltGlassCard.tsx'), 'utf8');
    expect(tiltSrc).not.toContain('useState');
    expect(tiltSrc).not.toContain('framer-motion');
    expect(tiltSrc).toContain('--mx');
    expect(tiltSrc).toContain('requestAnimationFrame');

    const previewSrc = readFileSync(resolve(ROOT, 'src/client/components/LiveDuelPreview.tsx'), 'utf8');
    expect(previewSrc).toContain('IntersectionObserver');
    expect(previewSrc).toContain('visibilitychange');

    const siteSrc = readFileSync(resolve(ROOT, 'src/client/views/WebsiteLandingView.tsx'), 'utf8');
    expect(siteSrc).toContain('IntersectionObserver');
    expect(siteSrc).not.toContain("window.addEventListener('scroll'");
    expect(siteSrc).not.toContain('blur-3xl');
    expect(siteSrc).not.toContain('backdrop-blur-xl');
  });

  it('renders core HomeView tabs synchronously without Suspense flashes, resets scroll position, and removes bottom nav blur', () => {
    const homeSrc = readFileSync(resolve(ROOT, 'src/client/views/HomeView.tsx'), 'utf8');
    expect(homeSrc).toContain("import { BoardsView } from '../components/BoardsView'");
    expect(homeSrc).toContain("import { CareerView } from '../components/CareerView'");
    expect(homeSrc).toContain("import { CupView } from '../components/CupView'");
    expect(homeSrc).not.toContain('<Suspense');
    expect(homeSrc).toContain('preloadTabChunk');
    expect(homeSrc).toContain('animate-tab-enter');
    expect(homeSrc).toContain('mainScrollRef.current.scrollTop = 0');
    expect(homeSrc).not.toContain('backdrop-blur-lg');

    const gameSrc = readFileSync(resolve(ROOT, 'src/client/game.tsx'), 'utf8');
    expect(gameSrc).toContain('scheduleIdleChunkPreload');
    expect(gameSrc).toContain('shouldAllowFocusRefresh');
    expect(gameSrc).not.toContain('backdrop-blur-md');
  });
});
