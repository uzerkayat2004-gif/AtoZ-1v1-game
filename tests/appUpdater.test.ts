import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPendingUpdate,
  formatShortBuildId,
  isBuildOutdated,
  isInstalledMobileApp,
  isMobileDevice,
  shouldCheckForUpdate,
  waitForWorkerInstalled,
} from '../src/client/engine/appUpdater';

const WINDOWS_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAC_SAFARI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

describe('PWA Auto-Updater', () => {
  it('never enables mobile app mode or auto-update UI on desktop/laptop or regular mobile browser tabs', () => {
    // Windows laptop/desktop (even with touch screen or ?app=1 / standalone) -> strictly NOT a mobile app
    expect(isMobileDevice({ userAgent: WINDOWS_CHROME_UA, maxTouchPoints: 10 })).toBe(false);
    expect(
      isInstalledMobileApp({
        userAgent: WINDOWS_CHROME_UA,
        displayModeStandalone: true,
        search: '?app=1',
      })
    ).toBe(false);

    // macOS laptop -> strictly NOT a mobile app
    expect(isMobileDevice({ userAgent: MAC_SAFARI_UA, maxTouchPoints: 0, coarsePointer: false })).toBe(
      false
    );
    expect(
      isInstalledMobileApp({
        userAgent: MAC_SAFARI_UA,
        displayModeStandalone: true,
        search: '?app=1',
      })
    ).toBe(false);

    // Regular mobile browser tab (not installed/standalone, no ?app=1) -> false
    expect(isMobileDevice({ userAgent: ANDROID_CHROME_UA })).toBe(true);
    expect(
      isInstalledMobileApp({
        userAgent: ANDROID_CHROME_UA,
        displayModeStandalone: false,
        navigatorStandalone: false,
        search: '',
      })
    ).toBe(false);

    // Downloaded Android / iOS / iPadOS standalone mobile app (both /play?app=1 and root /) -> true
    expect(
      isInstalledMobileApp({
        userAgent: ANDROID_CHROME_UA,
        displayModeStandalone: true,
        search: '?app=1',
      })
    ).toBe(true);
    expect(
      isInstalledMobileApp({
        userAgent: ANDROID_CHROME_UA,
        displayModeStandalone: true,
        search: '',
      })
    ).toBe(true);
    expect(
      isInstalledMobileApp({
        userAgent: ANDROID_CHROME_UA,
        displayModeFullscreen: true,
        search: '',
      })
    ).toBe(true);
    expect(
      isInstalledMobileApp({
        userAgent: IPHONE_SAFARI_UA,
        navigatorStandalone: true,
      })
    ).toBe(true);
    expect(
      isInstalledMobileApp({
        userAgent: MAC_SAFARI_UA,
        maxTouchPoints: 5,
        coarsePointer: true,
        navigatorStandalone: true,
      })
    ).toBe(true);
  });

  it('never asks the mobile user to uninstall or go to Chrome to re-download', () => {
    const gameSrc = readFileSync(resolve(process.cwd(), 'src/client/game.tsx'), 'utf8');
    const updaterSrc = readFileSync(resolve(process.cwd(), 'src/client/engine/appUpdater.ts'), 'utf8');
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/manifest.json'), 'utf8')
    ) as { id: string; start_url: string; theme_color: string };

    expect(gameSrc).not.toContain('legacyWebApkBanner');
    expect(gameSrc).not.toContain('Uninstall this old');
    expect(gameSrc).not.toContain('Open Chrome');
    expect(updaterSrc).not.toContain('isLegacyMobileWebApk');
    // Keep canonical root id '/' so existing Android WebAPKs auto-update in place
    expect(manifest.id).toBe('/');
    expect(manifest.start_url).toBe('/play?app=1');
    expect(manifest.theme_color).toBe('#141312');
  });

  it('detects outdated production builds without false alarms in dev', () => {
    expect(isBuildOutdated('dev', '20261211053000-abc123')).toBe(false);
    expect(isBuildOutdated('20261211053000-abc123', 'dev')).toBe(false);
    expect(isBuildOutdated('20261211053000-abc123', null)).toBe(false);
    expect(isBuildOutdated('20261211053000-abc123', '20261211053000-abc123')).toBe(false);
    expect(isBuildOutdated('20261211053000-abc123', '20261211061500-def456')).toBe(true);
  });

  it('formats short build IDs cleanly', () => {
    expect(formatShortBuildId('dev')).toBe('dev');
    expect(formatShortBuildId('20261211053042-a1b2c3')).toBe('20261211-a1b2c3');
  });

  it('throttles repeated background resume update checks', () => {
    expect(shouldCheckForUpdate(0, 10_000, 30_000)).toBe(true);
    expect(shouldCheckForUpdate(10_000, 25_000, 30_000)).toBe(false);
    expect(shouldCheckForUpdate(10_000, 45_000, 30_000)).toBe(true);
  });

  it('waits for installing service worker to finish downloading before reporting installed', async () => {
    const listeners = new Set<() => void>();
    const worker = {
      state: 'installing',
      addEventListener: (_ev: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_ev: string, cb: () => void) => listeners.delete(cb),
    } as unknown as ServiceWorker;

    const pending = waitForWorkerInstalled(worker, 5000);
    (worker as { state: string }).state = 'installed';
    for (const cb of listeners) cb();

    await expect(pending).resolves.toBe('installed');
  });

  it('preserves pre-downloaded SW cache, posts SKIP_WAITING, and reloads once on applyPendingUpdate', async () => {
    const postMessage = vi.fn();
    const reload = vi.fn();
    const cacheDelete = vi.fn();
    let controllerChangeCb: (() => void) | null = null;

    const origNav = globalThis.navigator;
    const origCaches = globalThis.caches;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        serviceWorker: {
          addEventListener: (_ev: string, cb: () => void) => {
            controllerChangeCb = cb;
          },
          removeEventListener: vi.fn(),
        },
      },
    });
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: {
        keys: vi.fn(async () => ['atoz-pwa-new-build']),
        delete: cacheDelete,
      },
    });

    try {
      const fakeReg = {
        waiting: { postMessage },
      } as unknown as ServiceWorkerRegistration;

      await applyPendingUpdate({ registration: fakeReg, reload });
      expect(cacheDelete).not.toHaveBeenCalled();
      expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
      expect(reload).not.toHaveBeenCalled();

      controllerChangeCb?.();
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: origNav,
      });
      Object.defineProperty(globalThis, 'caches', {
        configurable: true,
        value: origCaches,
      });
    }
  });
});
