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

export const UPDATE_CHECK_THROTTLE_MS = 60_000;
export const UPDATE_POLL_INTERVAL_MS = 15 * 60_000;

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
  let disposed = false;
  let registration: ServiceWorkerRegistration | null = null;
  let lastCheckMs = 0;
  let latestBuildId: string | null = null;
  let updateNotified = false;

  const notifyReady = (buildId: string | null) => {
    if (disposed) return;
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
    if (disposed) return false;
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
