/* global __APP_BUILD_ID__ */

export type RemoteVersionInfo = {
  buildId: string;
  builtAt: number;
};

export type AppUpdateReadyInfo = {
  latestBuildId: string | null;
};

export type AppUpdaterHandle = {
  checkNow: (opts?: { force?: boolean }) => Promise<boolean>;
  applyUpdate: () => Promise<void>;
  dispose: () => void;
};

export type DeviceDetectionEnv = {
  userAgent?: string | undefined;
  maxTouchPoints?: number | undefined;
  coarsePointer?: boolean | undefined;
  displayModeStandalone?: boolean | undefined;
  navigatorStandalone?: boolean | undefined;
  search?: string | undefined;
};

export const UPDATE_CHECK_THROTTLE_MS = 60_000;
export const UPDATE_POLL_INTERVAL_MS = 15 * 60_000;

/**
 * Returns true only on mobile phones/tablets (Android, iOS, iPadOS).
 * Strictly returns false on Windows, macOS, ChromeOS, and Linux desktops/laptops.
 */
export function isMobileDevice(env?: DeviceDetectionEnv): boolean {
  const ua =
    env?.userAgent ??
    (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
      ? navigator.userAgent
      : '');
  if (!ua) return false;

  // Explicit desktop/laptop OS tokens (unless Android) are never treated as mobile.
  if (/(Windows NT|Win64|WOW64|CrOS|X11|Linux x86_64)/i.test(ua) && !/Android/i.test(ua)) {
    return false;
  }

  if (/(Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini)/i.test(ua)) {
    return true;
  }

  // iPadOS Safari requests sites as "Macintosh" but has multi-touch + coarse pointer.
  if (/Macintosh/i.test(ua)) {
    const touchPoints =
      env?.maxTouchPoints ??
      (typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0);
    const coarse =
      env?.coarsePointer ??
      (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : false);
    return touchPoints > 1 && coarse;
  }

  return false;
}

/**
 * Returns true ONLY when running inside the downloaded/installed standalone mobile app
 * (not in desktop/laptop browsers, and not in a normal mobile browser tab).
 */
export function isInstalledMobileApp(env?: DeviceDetectionEnv): boolean {
  if (!isMobileDevice(env)) return false;

  const standaloneMq =
    env?.displayModeStandalone ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)').matches
      : false);
  const iosStandalone =
    env?.navigatorStandalone ??
    (typeof navigator !== 'undefined'
      ? Boolean((navigator as { standalone?: boolean }).standalone)
      : false);
  const searchStr =
    env?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const appParam = new URLSearchParams(searchStr).get('app') === '1';

  return standaloneMq || iosStandalone || appParam;
}

/**
 * Returns true when running inside the old pre-v2 standalone WebAPK (launched at "/"
 * without ?app=1), whose Android APK wrapper still has the legacy AZ icon / blue bar.
 */
export function isLegacyMobileWebApk(env?: DeviceDetectionEnv & { pathname?: string | undefined }): boolean {
  if (!isMobileDevice(env)) return false;

  const standaloneMq =
    env?.displayModeStandalone ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)').matches
      : false);
  const iosStandalone =
    env?.navigatorStandalone ??
    (typeof navigator !== 'undefined'
      ? Boolean((navigator as { standalone?: boolean }).standalone)
      : false);
  if (!standaloneMq && !iosStandalone) return false;

  const searchStr =
    env?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const pathname =
    env?.pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const params = new URLSearchParams(searchStr);
  if (params.get('app') === '1') return false;
  if (
    params.has('join') ||
    params.has('room') ||
    params.has('c') ||
    params.has('challenge') ||
    params.has('friend') ||
    params.has('beat')
  ) {
    return false;
  }
  return pathname === '/' || pathname === '';
}

export function cleanupDesktopPwaArtifacts(): () => void {
  if (typeof window === 'undefined' || isMobileDevice()) {
    return () => undefined;
  }

  const blockInstallPrompt = (e: Event) => {
    e.preventDefault();
  };
  window.addEventListener('beforeinstallprompt', blockInstallPrompt);

  if (typeof document !== 'undefined') {
    document.querySelector('link[rel="manifest"]')?.remove();
  }

  if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => undefined);
  }

  if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
    void caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('atoz-pwa-')).map((k) => caches.delete(k)))
      )
      .catch(() => undefined);
  }

  return () => {
    window.removeEventListener('beforeinstallprompt', blockInstallPrompt);
  };
}

export function getCurrentBuildId(): string {
  try {
    if (typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim().length > 0) {
      return __APP_BUILD_ID__.trim();
    }
  } catch {
    // Fallback in non-Vite test environments
  }
  return 'dev';
}

export function formatShortBuildId(buildId: string): string {
  const clean = buildId.trim();
  if (!clean || clean === 'dev') return 'dev';
  const parts = clean.split('-');
  if (parts.length >= 2) {
    return `${parts[0]!.slice(0, 8)}-${parts[parts.length - 1]}`;
  }
  return clean.slice(0, 12);
}

export function isBuildOutdated(
  currentBuildId: string,
  remoteBuildId: string | null | undefined
): boolean {
  const cur = currentBuildId.trim();
  const rem = typeof remoteBuildId === 'string' ? remoteBuildId.trim() : '';
  if (!cur || cur === 'dev' || !rem || rem === 'dev') return false;
  return cur !== rem;
}

export function shouldCheckForUpdate(
  lastCheckMs: number,
  nowMs: number,
  minIntervalMs = UPDATE_CHECK_THROTTLE_MS
): boolean {
  if (lastCheckMs <= 0) return true;
  return nowMs - lastCheckMs >= minIntervalMs;
}

export async function fetchRemoteBuildInfo(): Promise<RemoteVersionInfo | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<RemoteVersionInfo>;
    if (typeof data.buildId === 'string' && data.buildId.trim().length > 0) {
      return {
        buildId: data.buildId.trim(),
        builtAt: typeof data.builtAt === 'number' ? data.builtAt : 0,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function applyPendingUpdate(params: {
  registration: ServiceWorkerRegistration | null;
  reload?: () => void;
}): Promise<void> {
  const doReload =
    params.reload ??
    (() => {
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
    });

  let reloaded = false;
  const triggerReloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    doReload();
  };

  try {
    if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith('atoz-pwa-')).map((k) => caches.delete(k))
      );
    }
  } catch {
    // Ignore cache cleanup errors
  }

  const waiting = params.registration?.waiting ?? null;
  if (waiting && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const onControllerChange = () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      triggerReloadOnce();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    try {
      waiting.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      triggerReloadOnce();
      return;
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
        triggerReloadOnce();
      }, 700);
    }
    return;
  }

  triggerReloadOnce();
}

export function startAppAutoUpdater(
  onUpdateReady: (info: AppUpdateReadyInfo) => void
): AppUpdaterHandle {
  // Never run update prompts on desktop/laptop or regular mobile browser tabs;
  // only inside the downloaded standalone mobile app.
  if (!isInstalledMobileApp()) {
    return {
      checkNow: async () => false,
      applyUpdate: async () => undefined,
      dispose: () => undefined,
    };
  }

  let disposed = false;
  let registration: ServiceWorkerRegistration | null = null;
  let lastCheckMs = 0;
  let latestBuildId: string | null = null;
  let updateNotified = false;

  const notifyReady = (buildId: string | null) => {
    if (disposed || !isInstalledMobileApp()) return;
    if (buildId) latestBuildId = buildId;
    if (!updateNotified || buildId) {
      updateNotified = true;
      onUpdateReady({ latestBuildId });
    }
  };

  const watchRegistration = (reg: ServiceWorkerRegistration) => {
    registration = reg;
    if (reg.waiting && navigator.serviceWorker.controller) {
      notifyReady(latestBuildId);
    }
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          notifyReady(latestBuildId);
        }
      });
    });
  };

  const checkNow = async (opts?: { force?: boolean }): Promise<boolean> => {
    if (disposed || !isInstalledMobileApp()) return false;
    const now = Date.now();
    if (!opts?.force && !shouldCheckForUpdate(lastCheckMs, now)) {
      return updateNotified;
    }
    lastCheckMs = now;

    if (registration) {
      try {
        await registration.update();
        if (registration.waiting && navigator.serviceWorker.controller) {
          notifyReady(latestBuildId);
          return true;
        }
      } catch {
        // Ignore offline SW update check failures
      }
    }

    const remote = await fetchRemoteBuildInfo();
    if (remote && isBuildOutdated(getCurrentBuildId(), remote.buildId)) {
      notifyReady(remote.buildId);
      if (registration) {
        void registration.update().catch(() => undefined);
      }
      return true;
    }
    return updateNotified;
  };

  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        if (disposed) return;
        watchRegistration(reg);
        void checkNow({ force: true });
      })
      .catch(() => {
        void checkNow({ force: true });
      });
  } else {
    void checkNow({ force: true });
  }

  const onResume = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void checkNow();
  };

  let intervalId: number | null = null;
  if (typeof window !== 'undefined') {
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pageshow', onResume);
    window.addEventListener('focus', onResume);
    intervalId = window.setInterval(() => {
      void checkNow();
    }, UPDATE_POLL_INTERVAL_MS);
  }

  return {
    checkNow,
    applyUpdate: async () => {
      await applyPendingUpdate({ registration });
    },
    dispose: () => {
      disposed = true;
      if (typeof window !== 'undefined') {
        document.removeEventListener('visibilitychange', onResume);
        window.removeEventListener('pageshow', onResume);
        window.removeEventListener('focus', onResume);
        if (intervalId !== null) window.clearInterval(intervalId);
      }
    },
  };
}
