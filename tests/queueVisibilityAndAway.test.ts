import { afterEach, describe, expect, it, vi } from 'vitest';
import { MATCHMAKING_CONFIG, LIVE_MATCH_CONFIG } from '../src/shared/config';
import {
  advanceReadyAndCountdownState,
  createInitialReadyState,
  markPlayerPresenceInState,
  markPlayerReadyInState,
} from '../src/shared/readyStateMachine';
import { localStore } from '../src/client/engine/localStore';
import {
  MATCH_FOUND_TAB_TITLE,
  createTabMatchAlertController,
  type TabTitleHost,
} from '../src/client/utils/tabMatchAlert';

describe('Bug 4: Queue tab visibility preservation & away match handling', () => {
  afterEach(async () => {
    vi.useRealTimers();
    await localStore.leaveQueue();
  });

  it('preserves queue joinedAt if re-joined in the same queue, fills at 10s when hidden, and waits for tab return or 15s fair cancel', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));

    const q1 = await localStore.joinQueue('ranked', { away: false });
    expect(q1.status).toBe('queued');
    expect(q1.waitedMs).toBe(0);

    // Tab goes hidden and 6s elapse in background
    vi.advanceTimersByTime(6000);
    const reJoin = await localStore.joinQueue('ranked', { away: true });
    expect(reJoin.waitedMs).toBeGreaterThanOrEqual(6000);

    const s6 = await localStore.getQueueStatus({ away: true });
    expect(s6.status).toBe('bot-available');
    expect(s6.waitedMs).toBeGreaterThanOrEqual(6000);

    // Reach 10s while tab is still hidden -> bot fallback matches, but holds in ready-check
    vi.advanceTimersByTime(MATCHMAKING_CONFIG.botFallbackWaitMs - 6000);
    const matched = await localStore.getQueueStatus({ away: true });
    expect(matched.status).toBe('matched');
    expect(matched.match).toBeDefined();
    expect(matched.match!.status).toBe('ready-check');
    expect(matched.match!.roundStartAt).toBe(0);
    expect(matched.match!.awayDeadlineAt).toBeDefined();

    // Even after 10s (still < 15s), match does not start while hidden
    vi.advanceTimersByTime(10_000);
    const stillWaiting = await localStore.getMatchState(matched.match!.matchId);
    expect(stillWaiting.match.status).toBe('ready-check');

    // Coming back to the tab at 12s clears away state without auto-starting; explicit Start begins countdown
    vi.advanceTimersByTime(2000);
    const returned = await localStore.setMatchPresence(matched.match!.matchId, false);
    expect(returned.match.status).toBe('ready-check');
    expect(returned.match.awayDeadlineAt).toBeUndefined();

    const started = await localStore.readyMatch(matched.match!.matchId);
    expect(started.match.status).toBe('countdown');
    expect(started.match.roundStartAt).toBeGreaterThan(Date.now());
  });

  it('cancels fairly after 15s if matched while hidden and player stays away', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T10:05:00Z'));

    await localStore.joinQueue('duel-daily', { away: true });
    vi.advanceTimersByTime(MATCHMAKING_CONFIG.botFallbackWaitMs);
    const matched = await localStore.getQueueStatus({ away: true });
    expect(matched.status).toBe('matched');
    const matchId = matched.match!.matchId;

    vi.advanceTimersByTime(LIVE_MATCH_CONFIG.awayCancelMs);
    const checked = await localStore.getMatchState(matchId);
    expect(checked.match.status).toBe('cancelled');
    expect(checked.match.winnerUserId).toBeNull();
    expect(checked.match.reason).toBe('away-timeout');
  });

  it('holds human-vs-human ready-check for 15s when one player is away and cancels fairly without forfeit', () => {
    const t0 = 1_000_000;
    const s0 = createInitialReadyState({
      playerIds: ['present-p', 'away-p'],
      awayBy: { 'away-p': true },
      nowMs: t0,
    });
    expect(s0.status).toBe('ready-check');
    expect(s0.awayDeadlineAt).toBe(t0 + 15_000);

    const sPresentReady = markPlayerReadyInState({
      state: s0,
      userId: 'present-p',
      nowMs: t0 + 1000,
    });
    expect(sPresentReady.status).toBe('ready-check');

    // Not yet cancelled at 14.9s
    const almost = advanceReadyAndCountdownState({
      state: sPresentReady,
      nowMs: t0 + 14_900,
    });
    expect(almost.status).toBe('ready-check');

    // Fairly cancelled at 15s
    const timedOut = advanceReadyAndCountdownState({
      state: sPresentReady,
      nowMs: t0 + 15_000,
    });
    expect(timedOut.status).toBe('cancelled');
    expect(timedOut.cancelReason).toBe('away-timeout');

    // Returning before 15s clears away state without auto-starting; explicit Start begins countdown
    const returned = markPlayerPresenceInState({
      state: sPresentReady,
      userId: 'away-p',
      hidden: false,
      nowMs: t0 + 8000,
    });
    expect(returned.status).toBe('ready-check');
    expect(returned.awayBy?.['away-p']).toBe(false);

    const started = markPlayerReadyInState({
      state: returned,
      userId: 'away-p',
      nowMs: t0 + 9000,
    });
    expect(started.status).toBe('countdown');
    expect(started.roundStartAt).toBeGreaterThan(t0 + 9000);
  });

  it('flashes tab title "Match found! AtoZ 1v1" when hidden and restores original title on return', () => {
    vi.useFakeTimers();
    let title = 'AtoZ 1v1';
    let hidden = true;
    const listeners = new Set<() => void>();
    const fakeDoc: TabTitleHost = {
      get title() {
        return title;
      },
      set title(next: string) {
        title = next;
      },
      get hidden() {
        return hidden;
      },
      get visibilityState() {
        return hidden ? 'hidden' : 'visible';
      },
      addEventListener(_type, fn) {
        listeners.add(fn);
      },
      removeEventListener(_type, fn) {
        listeners.delete(fn);
      },
    };

    const ctrl = createTabMatchAlertController({ doc: fakeDoc, intervalMs: 500 });
    ctrl.startFlashing();
    expect(ctrl.isFlashing()).toBe(true);
    expect(title).toBe(MATCH_FOUND_TAB_TITLE);

    vi.advanceTimersByTime(500);
    expect(title).toBe('AtoZ 1v1');
    vi.advanceTimersByTime(500);
    expect(title).toBe(MATCH_FOUND_TAB_TITLE);

    // Tab becomes visible -> stops flashing and restores base title immediately
    hidden = false;
    for (const fn of listeners) fn();
    expect(ctrl.isFlashing()).toBe(false);
    expect(title).toBe('AtoZ 1v1');
  });
});
