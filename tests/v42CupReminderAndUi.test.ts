import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DESKTOP_CUP_REMIND_KEY,
  readStoredDesktopCupReminder,
  startDesktopCupReminderTimers,
  toggleDesktopCupReminder,
  type NotificationHost,
} from '../src/client/utils/cupReminder';

const ROOT = resolve(process.cwd());

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('v0.0.42 — Desktop Cup Remind me (Browser Notification API)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('requests permission, stores reminder when granted, and shows tab-open caveat', async () => {
    const storage = createMemoryStorage();
    const spawn = vi.fn();
    let perm: NotificationPermission = 'default';
    const host: NotificationHost = {
      get permission() {
        return perm;
      },
      requestPermission: vi.fn(async () => {
        perm = 'granted';
        return perm;
      }),
      spawn,
    };

    const nowMs = Date.UTC(2026, 11, 6, 18, 0, 0);
    const res = await toggleDesktopCupReminder({
      enable: true,
      nowMs,
      storage,
      host,
    });

    expect(host.requestPermission).toHaveBeenCalledTimes(1);
    expect(res.reminded).toBe(true);
    expect(res.permission).toBe('granted');
    expect(res.statusMessage).toContain('keep this tab open');
    expect(storage.getItem(DESKTOP_CUP_REMIND_KEY)).toBe('2026-12-07');

    // Toggling off cancels cleanly
    const off = await toggleDesktopCupReminder({
      enable: false,
      nowMs,
      storage,
      host,
    });
    expect(off.reminded).toBe(false);
    expect(storage.getItem(DESKTOP_CUP_REMIND_KEY)).toBeNull();
  });

  it('never pretends a reminder is set when permission is denied, dismissed, or unsupported', async () => {
    const storage = createMemoryStorage();
    const nowMs = Date.UTC(2026, 11, 6, 18, 0, 0);

    // Unsupported browser
    const unsupported = await toggleDesktopCupReminder({
      enable: true,
      nowMs,
      storage,
      host: null,
    });
    expect(unsupported.reminded).toBe(false);
    expect(unsupported.permission).toBe('unsupported');
    expect(unsupported.statusMessage).toContain("aren't supported");
    expect(storage.getItem(DESKTOP_CUP_REMIND_KEY)).toBeNull();

    // Denied permission
    const deniedHost: NotificationHost = {
      permission: 'default',
      requestPermission: vi.fn(async () => 'denied' as NotificationPermission),
      spawn: vi.fn(),
    };
    const denied = await toggleDesktopCupReminder({
      enable: true,
      nowMs,
      storage,
      host: deniedHost,
    });
    expect(denied.reminded).toBe(false);
    expect(denied.permission).toBe('denied');
    expect(denied.statusMessage).toContain('Notifications blocked');
    expect(storage.getItem(DESKTOP_CUP_REMIND_KEY)).toBeNull();

    // Dismissed permission prompt
    const dismissedHost: NotificationHost = {
      permission: 'default',
      requestPermission: vi.fn(async () => 'default' as NotificationPermission),
      spawn: vi.fn(),
    };
    const dismissed = await toggleDesktopCupReminder({
      enable: true,
      nowMs,
      storage,
      host: dismissedHost,
    });
    expect(dismissed.reminded).toBe(false);
    expect(dismissed.statusMessage).toContain('not set');

    // Stale localStorage flag is cleared if browser permission was later revoked
    storage.setItem(DESKTOP_CUP_REMIND_KEY, '2026-12-07');
    const revoked = readStoredDesktopCupReminder(nowMs, storage, {
      permission: 'denied',
      requestPermission: vi.fn(async () => 'denied' as NotificationPermission),
      spawn: vi.fn(),
    });
    expect(revoked.reminded).toBe(false);
    expect(storage.getItem(DESKTOP_CUP_REMIND_KEY)).toBeNull();
  });

  it('fires 10m-early and Cup-start notifications once while tab stays open', () => {
    const storage = createMemoryStorage();
    const spawn = vi.fn();
    const host: NotificationHost = {
      permission: 'granted',
      requestPermission: vi.fn(async () => 'granted' as NotificationPermission),
      spawn,
    };

    const startNow = Date.UTC(2026, 11, 6, 23, 45, 0); // 15m before reset
    vi.setSystemTime(startNow);
    const fireAtMs = Date.UTC(2026, 11, 7, 0, 0, 0);
    storage.setItem(DESKTOP_CUP_REMIND_KEY, '2026-12-07');

    const fired: string[] = [];
    const cleanup = startDesktopCupReminderTimers({
      targetDayKey: '2026-12-07',
      fireAtMs,
      storage,
      host,
      onFired: (kind) => fired.push(kind),
    });

    // Advance 5 minutes -> 10m-early notification fires
    vi.advanceTimersByTime(5 * 60 * 1000);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(spawn.mock.calls[0]?.[0]).toContain('10 minutes');
    expect(fired).toEqual(['pre-10m']);

    // Advance 10 more minutes -> Cup start notification fires and clears stored reminder
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(spawn.mock.calls[1]?.[0]).toContain('open now');
    expect(fired).toEqual(['pre-10m', 'start']);
    expect(storage.getItem(DESKTOP_CUP_REMIND_KEY)).toBeNull();

    cleanup();
  });
});

describe('v0.0.42 — Desktop Cup layout, Groups, Ready Check & zero Reddit mentions', () => {
  it('keeps CupView centered, single-line names, Reminder set ✓, and zero Reddit text', () => {
    const cupSrc = readFileSync(resolve(ROOT, 'src/client/components/CupView.tsx'), 'utf8');
    const remindSrc = readFileSync(resolve(ROOT, 'src/client/utils/cupReminder.ts'), 'utf8');

    expect(cupSrc).toContain('Reminder set ✓');
    expect(cupSrc).toContain('max-w-2xl');
    expect(cupSrc).toContain('pb-16');
    expect(cupSrc).toContain('sm:pb-14');
    expect(cupSrc).toContain('whitespace-nowrap">single-elimination</span>');
    expect(cupSrc).not.toContain('break-all');
    expect(cupSrc).toContain('xl:grid-cols-2');
    expect(cupSrc).toContain('truncate whitespace-nowrap');
    expect(cupSrc.toLowerCase()).not.toContain('reddit');
    expect(remindSrc.toLowerCase()).not.toContain('reddit');
  });

  it('stacks and centers Ready Check tiles cleanly and collapses HomeView sidebar on phone widths', () => {
    const arenaSrc = readFileSync(resolve(ROOT, 'src/client/views/ArenaView.tsx'), 'utf8');
    const breakSrc = readFileSync(resolve(ROOT, 'src/client/components/RoundBreakPanel.tsx'), 'utf8');
    const homeSrc = readFileSync(resolve(ROOT, 'src/client/views/HomeView.tsx'), 'utf8');

    expect(arenaSrc).not.toContain('is ready ✔');
    expect(arenaSrc).toContain('ready-check-self-tile');
    expect(arenaSrc).toContain('ready-check-opp-tile');
    expect(arenaSrc).toContain("selfReady ? 'Ready ✔' : 'Waiting...'");
    expect(arenaSrc).toContain("? 'Ready ✔'");
    expect(arenaSrc).toContain('flex min-w-0 flex-col items-center justify-center gap-1.5');

    expect(breakSrc).toContain("oppReady ? 'Ready ✔'");
    expect(breakSrc).toContain('flex min-w-0 flex-col items-center justify-center gap-1');
    expect(breakSrc).not.toContain('break-words');

    expect(homeSrc).toContain('hidden md:flex');
    expect(homeSrc).toContain('md:hidden');
  });
});
