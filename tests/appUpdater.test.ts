import { describe, expect, it, vi } from 'vitest';
import {
  applyPendingUpdate,
  formatShortBuildId,
  isBuildOutdated,
  shouldCheckForUpdate,
} from '../src/client/engine/appUpdater';

describe('PWA Auto-Updater', () => {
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
    expect(shouldCheckForUpdate(0, 10_000, 60_000)).toBe(true);
    expect(shouldCheckForUpdate(10_000, 40_000, 60_000)).toBe(false);
    expect(shouldCheckForUpdate(10_000, 75_000, 60_000)).toBe(true);
  });

  it('posts SKIP_WAITING to waiting service worker and reloads once on applyPendingUpdate', async () => {
    const postMessage = vi.fn();
    const reload = vi.fn();
    let controllerChangeCb: (() => void) | null = null;

    const origNav = globalThis.navigator;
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

    try {
      const fakeReg = {
        waiting: { postMessage },
      } as unknown as ServiceWorkerRegistration;

      await applyPendingUpdate({ registration: fakeReg, reload });
      expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
      expect(reload).not.toHaveBeenCalled();

      controllerChangeCb?.();
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: origNav,
      });
    }
  });
});
