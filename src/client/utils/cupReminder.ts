import { formatLocalTimeWithZone, getNextUtcResetMs, getUtcDayKey } from '../../shared/calendar';

export const DESKTOP_CUP_REMIND_KEY = 'atoz:cup:remindTargetDay';
const DESKTOP_CUP_SENT_PREFIX = 'atoz:cup:remindSent:';
const PRE_REMINDER_OFFSET_MS = 10 * 60 * 1000;
const MAX_TIMEOUT_MS = 2147483640; // ~24.8 days safety bound

export type DesktopNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export type DesktopCupReminderState = {
  reminded: boolean;
  targetDayKey: string;
  fireAtMs: number;
  permission: DesktopNotificationPermission;
  statusMessage: string | null;
};

export interface NotificationHost {
  permission: NotificationPermission;
  requestPermission: () => Promise<NotificationPermission>;
  spawn: (title: string, options?: NotificationOptions) => void;
}

function getDefaultNotificationHost(): NotificationHost | null {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') {
    return null;
  }
  const N = window.Notification;
  return {
    get permission() {
      return N.permission;
    },
    requestPermission: () => N.requestPermission(),
    spawn: (title, options) => {
      new N(title, options);
    },
  };
}

export function getBrowserNotificationPermission(
  host: NotificationHost | null = getDefaultNotificationHost()
): DesktopNotificationPermission {
  if (!host) return 'unsupported';
  return host.permission;
}

export function readStoredDesktopCupReminder(
  nowMs: number = Date.now(),
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null =
    typeof window !== 'undefined' ? window.localStorage : null,
  host: NotificationHost | null = getDefaultNotificationHost()
): DesktopCupReminderState {
  const fireAtMs = getNextUtcResetMs(nowMs);
  const targetDayKey = getUtcDayKey(fireAtMs);
  const permission = getBrowserNotificationPermission(host);

  let storedDay: string | null;
  try {
    storedDay = storage?.getItem(DESKTOP_CUP_REMIND_KEY) ?? null;
  } catch {
    storedDay = null;
  }

  // Never pretend a reminder is set if permission is not granted or unsupported
  if (permission !== 'granted') {
    if (storedDay) {
      try {
        storage?.removeItem(DESKTOP_CUP_REMIND_KEY);
      } catch {
        // ignore
      }
    }
    return {
      reminded: false,
      targetDayKey,
      fireAtMs,
      permission,
      statusMessage:
        permission === 'unsupported'
          ? "Browser notifications aren't supported in this browser."
          : permission === 'denied'
            ? 'Notifications are blocked in your browser. Allow notifications to set a reminder.'
            : null,
    };
  }

  const reminded = storedDay === targetDayKey;
  return {
    reminded,
    targetDayKey,
    fireAtMs,
    permission,
    statusMessage: reminded
      ? `Reminder set for ${formatLocalTimeWithZone(fireAtMs)} — keep this tab open to get the alert.`
      : null,
  };
}

export async function toggleDesktopCupReminder(params: {
  enable: boolean;
  nowMs?: number | undefined;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null | undefined;
  host?: NotificationHost | null | undefined;
}): Promise<DesktopCupReminderState> {
  const nowMs = params.nowMs ?? Date.now();
  const fireAtMs = getNextUtcResetMs(nowMs);
  const targetDayKey = getUtcDayKey(fireAtMs);
  const storage =
    params.storage !== undefined
      ? params.storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  const host = params.host !== undefined ? params.host : getDefaultNotificationHost();

  if (!params.enable) {
    try {
      storage?.removeItem(DESKTOP_CUP_REMIND_KEY);
    } catch {
      // ignore
    }
    return {
      reminded: false,
      targetDayKey,
      fireAtMs,
      permission: getBrowserNotificationPermission(host),
      statusMessage: null,
    };
  }

  if (!host) {
    return {
      reminded: false,
      targetDayKey,
      fireAtMs,
      permission: 'unsupported',
      statusMessage: "Browser notifications aren't supported in this browser.",
    };
  }

  let perm: NotificationPermission = host.permission;
  if (perm === 'default') {
    try {
      perm = await host.requestPermission();
    } catch {
      perm = 'denied';
    }
  }

  if (perm !== 'granted') {
    try {
      storage?.removeItem(DESKTOP_CUP_REMIND_KEY);
    } catch {
      // ignore
    }
    return {
      reminded: false,
      targetDayKey,
      fireAtMs,
      permission: perm,
      statusMessage:
        perm === 'denied'
          ? 'Notifications blocked — allow browser notifications to receive Cup reminders.'
          : 'Notification permission was dismissed — reminder was not set.',
    };
  }

  try {
    storage?.setItem(DESKTOP_CUP_REMIND_KEY, targetDayKey);
  } catch {
    // ignore
  }

  return {
    reminded: true,
    targetDayKey,
    fireAtMs,
    permission: 'granted',
    statusMessage: `Reminder set for ${formatLocalTimeWithZone(fireAtMs)} — keep this tab open to get the alert.`,
  };
}

/**
 * Schedules real wall-clock browser Notification timers for 10 min early and Cup start
 * while this tab remains open. Returns a cleanup function.
 */
export function startDesktopCupReminderTimers(params: {
  targetDayKey: string;
  fireAtMs: number;
  nowMs?: (() => number) | undefined;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null | undefined;
  host?: NotificationHost | null | undefined;
  onFired?: ((kind: 'pre-10m' | 'start') => void) | undefined;
}): () => void {
  const getNow = params.nowMs ?? (() => Date.now());
  const storage =
    params.storage !== undefined
      ? params.storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  const host = params.host !== undefined ? params.host : getDefaultNotificationHost();

  if (!host || host.permission !== 'granted') {
    return () => undefined;
  }

  const timers: Array<ReturnType<typeof setTimeout>> = [];

  const fireOnce = (kind: 'pre-10m' | 'start') => {
    const sentKey = `${DESKTOP_CUP_SENT_PREFIX}${params.targetDayKey}:${kind}`;
    try {
      if (storage?.getItem(sentKey) === '1') return;
      storage?.setItem(sentKey, '1');
      if (kind === 'start') {
        storage?.removeItem(DESKTOP_CUP_REMIND_KEY);
      }
    } catch {
      // ignore storage errors
    }
    const title =
      kind === 'pre-10m'
        ? 'AtoZ Daily Cup starts in 10 minutes!'
        : 'AtoZ Daily Cup is open now!';
    const body =
      kind === 'pre-10m'
        ? 'Get ready — open the Cup tab to join as soon as sign-ups open.'
        : 'Sign-ups are live now. Open the Cup tab and tap Join!';
    try {
      host.spawn(title, { body, tag: `atoz-cup-${params.targetDayKey}-${kind}` });
      params.onFired?.(kind);
    } catch {
      // Ignore notification construction errors in restricted contexts
    }
  };

  const scheduleAt = (atMs: number, kind: 'pre-10m' | 'start') => {
    const delay = atMs - getNow();
    if (delay <= 0) {
      // Only fire immediately if within 5 minutes past target (avoid firing stale reminders)
      if (delay >= -5 * 60 * 1000) {
        fireOnce(kind);
      }
      return;
    }
    const id = globalThis.setTimeout(() => {
      if (getNow() >= atMs - 1000) {
        fireOnce(kind);
      } else {
        scheduleAt(atMs, kind);
      }
    }, Math.min(delay, MAX_TIMEOUT_MS));
    timers.push(id);
  };

  const preAtMs = params.fireAtMs - PRE_REMINDER_OFFSET_MS;
  if (preAtMs > getNow()) {
    scheduleAt(preAtMs, 'pre-10m');
  }
  scheduleAt(params.fireAtMs, 'start');

  return () => {
    for (const id of timers) {
      globalThis.clearTimeout(id);
    }
  };
}
