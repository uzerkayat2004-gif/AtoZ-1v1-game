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
  displayModeFullscreen?: boolean | undefined;
  displayModeMinimalUi?: boolean | undefined;
  navigatorStandalone?: boolean | undefined;
  referrer?: string | undefined;
  search?: string | undefined;
};

export const UPDATE_CHECK_THROTTLE_MS = 30_000;
export const UPDATE_POLL_INTERVAL_MS = 5 * 60_000;
const INSTALL_WAIT_TIMEOUT_MS = 20_000;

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

  const matchesMode = (query: string) =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false;

  const standaloneMq = env?.displayModeStandalone ?? matchesMode('(display-mode: standalone)');
  const fullscreenMq = env?.displayModeFullscreen ?? matchesMode('(display-mode: fullscreen)');
  const minimalUiMq = env?.displayModeMinimalUi ?? matchesMode('(display-mode: minimal-ui)');
  const iosStandalone =
    env?.navigatorStandalone ??
    (typeof navigator !== 'undefined'
      ? Boolean((navigator as { standalone?: boolean }).standalone)
      : false);
  const referrerStr =
    env?.referrer ?? (typeof document !== 'undefined' ? document.referrer : '');
  const androidAppRef = referrerStr.startsWith('android-app://');
  const searchStr =
    env?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const appParam = new URLSearchParams(searchStr).get('app') === '1';

  return standaloneMq || fullscreenMq || minimalUiMq || iosStandalone || androidAppRef || appParam;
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

export function waitForWorkerInstalled(
  worker: ServiceWorker,
  timeoutMs = INSTALL_WAIT_TIMEOUT_MS
): Promise<'installed' | 'redundant' | 'timeout'> {
  if (worker.state === 'installed' || worker.state === 'activated') {
    return Promise.resolve('installed');
  }
  if (worker.state === 'redundant') {
    return Promise.resolve('redundant');
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      worker.removeEventListener('statechange', onStateChange);
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const finish = (outcome: 'installed' | 'redundant' | 'timeout') => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(outcome);
    };

    const onStateChange = () => {
      if (worker.state === 'installed' || worker.state === 'activated') {
        finish('installed');
      } else if (worker.state === 'redundant') {
        finish('redundant');
      }
    };

    worker.addEventListener('statechange', onStateChange);
    timer = setTimeout(() => finish('timeout'), timeoutMs);
  });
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

  let reg = params.registration;
  if (!reg && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      if (typeof navigator.serviceWorker.getRegistration === 'function') {
        reg = (await navigator.serviceWorker.getRegistration()) ?? null;
      }
    } catch {
      // Ignore getRegistration lookup failures
    }
  }

  if (reg && !reg.waiting && reg.installing) {
    await waitForWorkerInstalled(reg.installing, 4000);
  }

  const waiting = reg?.waiting ?? null;
  if (waiting && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    // Keep newly precached assets intact; sw.js activate deletes older caches cleanly.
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
      }, 1500);
    }
    return;
  }

  // Fallback path when no waiting SW exists: clear any stale caches before reloading.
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
  let notifiedBuildId: string | null = null;
  let updateNotified = false;
  let inFlightCheck: Promise<boolean> | null = null;
  const watchedWorkers = new WeakSet<ServiceWorker>();
  const watchedRegistrations = new WeakSet<ServiceWorkerRegistration>();

  const notifyReady = (buildId: string | null) => {
    if (disposed || !isInstalledMobileApp()) return;
    if (buildId) latestBuildId = buildId;
    if (!updateNotified || (latestBuildId && notifiedBuildId !== latestBuildId)) {
      updateNotified = true;
      notifiedBuildId = latestBuildId;
      onUpdateReady({ latestBuildId });
    }
  };

  const watchInstallingWorker = (worker: ServiceWorker | null, reg: ServiceWorkerRegistration) => {
    if (!worker || watchedWorkers.has(worker)) return;
    watchedWorkers.add(worker);
    worker.addEventListener('statechange', () => {
      if (disposed) return;
      const hadController =
        typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        Boolean(navigator.serviceWorker.controller);
      if (
        (worker.state === 'installed' || reg.waiting === worker) &&
        (hadController || isBuildOutdated(getCurrentBuildId(), latestBuildId))
      ) {
        notifyReady(latestBuildId);
      }
    });
  };

  const watchRegistration = (reg: ServiceWorkerRegistration) => {
    registration = reg;
    if (reg.waiting) {
      const hasController =
        typeof navigator !== 'undefined' &&
        'serviceWorker' in navigator &&
        Boolean(navigator.serviceWorker.controller);
      if (hasController || isBuildOutdated(getCurrentBuildId(), latestBuildId)) {
        notifyReady(latestBuildId);
      }
    }
    if (reg.installing) {
      watchInstallingWorker(reg.installing, reg);
    }
    if (!watchedRegistrations.has(reg)) {
      watchedRegistrations.add(reg);
      reg.addEventListener('updatefound', () => {
        if (disposed) return;
        watchInstallingWorker(reg.installing, reg);
      });
    }
  };

  const ensureRegistration = async (): Promise<ServiceWorkerRegistration | null> => {
    if (registration) return registration;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return null;
    }
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
      if (!disposed) {
        watchRegistration(reg);
      }
      return reg;
    } catch {
      return null;
    }
  };

  const warmShellUrlsFallback = async () => {
    if (typeof fetch !== 'function') return;
    try {
      const target =
        typeof window !== 'undefined' && window.location.pathname
          ? `${window.location.pathname}${window.location.search}`
          : '/play?app=1';
      await Promise.allSettled([
        fetch('/play?app=1', { cache: 'reload', credentials: 'same-origin' }),
        fetch(target, { cache: 'reload', credentials: 'same-origin' }),
      ]);
    } catch {
      // Ignore network errors during warm-up
    }
  };

  const runCheck = async (opts?: { force?: boolean }): Promise<boolean> => {
    if (disposed || !isInstalledMobileApp()) return false;
    const now = Date.now();
    if (!opts?.force && !shouldCheckForUpdate(lastCheckMs, now)) {
      return updateNotified;
    }
    lastCheckMs = now;

    const remote = await fetchRemoteBuildInfo();
    if (remote?.buildId && isBuildOutdated(getCurrentBuildId(), remote.buildId)) {
      latestBuildId = remote.buildId;
    }
    const buildOutdated = Boolean(remote && isBuildOutdated(getCurrentBuildId(), remote.buildId));

    const reg = await ensureRegistration();
    let installAborted = false;

    if (reg) {
      if (reg.waiting) {
        notifyReady(latestBuildId);
        return true;
      }

      try {
        await reg.update();
        watchRegistration(reg);
      } catch {
        // Offline or transient update error
      }

      if (reg.waiting) {
        notifyReady(latestBuildId);
        return true;
      }

      if (reg.installing) {
        watchInstallingWorker(reg.installing, reg);
        const installResult = await waitForWorkerInstalled(reg.installing);
        if (installResult === 'redundant') {
          installAborted = true;
        }
        if (reg.waiting) {
          notifyReady(latestBuildId);
          return true;
        }
        if (installResult === 'installed' && buildOutdated) {
          notifyReady(latestBuildId);
          return true;
        }
      }
    }

    // If remote version.json reports a newer build and SW didn't abort mid-download
    // (e.g. SW auto-activated immediately because there was no prior SW controller,
    // or the environment lacks full Service Worker support), warm the shell before prompting.
    if (buildOutdated && !installAborted) {
      await warmShellUrlsFallback();
      notifyReady(remote!.buildId);
      return true;
    }

    return updateNotified;
  };

  const checkNow = (opts?: { force?: boolean }): Promise<boolean> => {
    if (inFlightCheck) return inFlightCheck;
    inFlightCheck = runCheck(opts).finally(() => {
      inFlightCheck = null;
    });
    return inFlightCheck;
  };

  void checkNow({ force: true });

  const onResume = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    void checkNow();
  };

  let intervalId: number | null = null;
  if (typeof window !== 'undefined') {
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('pageshow', onResume);
    window.addEventListener('focus', onResume);
    window.addEventListener('online', onResume);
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
        window.removeEventListener('online', onResume);
        if (intervalId !== null) window.clearInterval(intervalId);
      }
    },
  };
}
