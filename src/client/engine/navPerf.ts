export const FOCUS_REFRESH_COOLDOWN_MS = 20_000;

export type FocusRefreshCheckState = {
  hidden: boolean;
  online: boolean;
  screenKind: string;
};

/**
 * Throttles automatic window-focus /api/init refreshes so brief focus changes
 * (modal close, OS dialog, app switch) do not trigger redundant full-app reloads.
 */
export function shouldAllowFocusRefresh(
  lastRefreshAtMs: number,
  nowMs: number,
  state: FocusRefreshCheckState,
): boolean {
  if (state.hidden || !state.online || state.screenKind === 'arena') {
    return false;
  }
  return nowMs - lastRefreshAtMs >= FOCUS_REFRESH_COOLDOWN_MS;
}

export const loadArenaView = () => import('../views/ArenaView');
export const loadResultView = () => import('../views/ResultView');
export const loadFeatureExplainerCard = () => import('../components/FeatureExplainerCard');
export const loadCountryPickerModal = () => import('../components/CountryPickerModal');
export const loadCupCeremonyModal = () => import('../components/CupCeremonyModal');
export const loadCustomChallengeView = () => import('../components/CustomChallengeView');
export const loadHowToPlayModal = () => import('../components/HowToPlayModal');
export const loadMyChallengesView = () => import('../components/MyChallengesView');
export const loadQueueAndFriendModal = () => import('../components/QueueAndFriendModal');
export const loadSettingsModal = () => import('../components/SettingsModal');
export const loadWebsiteLandingView = () => import('../views/WebsiteLandingView');

const startedPreloads = new Set<string>();

function preloadOnce(key: string, loader: () => Promise<unknown>): void {
  if (startedPreloads.has(key)) return;
  startedPreloads.add(key);
  void loader().catch(() => {
    startedPreloads.delete(key);
  });
}

/** Preloads secondary chunks associated with a navigation tab on hover, focus, or touch. */
export function preloadTabChunk(
  tab: 'today' | '1v1' | 'cup' | 'modes' | 'skins' | 'rankings' | 'career',
): void {
  switch (tab) {
    case 'skins':
      preloadOnce('arena', loadArenaView);
      break;
    case 'cup':
      preloadOnce('arena', loadArenaView);
      preloadOnce('cup-ceremony', loadCupCeremonyModal);
      break;
    case 'rankings':
      preloadOnce('explainer', loadFeatureExplainerCard);
      break;
    case 'career':
      preloadOnce('my-challenges', loadMyChallengesView);
      preloadOnce('country-picker', loadCountryPickerModal);
      break;
    case 'modes':
      preloadOnce('queue-friend', loadQueueAndFriendModal);
      preloadOnce('my-challenges', loadMyChallengesView);
      preloadOnce('arena', loadArenaView);
      break;
    case '1v1':
      preloadOnce('queue-friend', loadQueueAndFriendModal);
      preloadOnce('arena', loadArenaView);
      break;
    case 'today':
      preloadOnce('arena', loadArenaView);
      preloadOnce('result', loadResultView);
      break;
  }
}

/**
 * Quietly warms secondary chunks in idle slices after startup so opening gameplay,
 * results, modals, or Challenges renders immediately without Suspense stalls.
 */
export function scheduleIdleChunkPreload({ onWebsite }: { onWebsite: boolean }): () => void {
  if (typeof window === 'undefined') return () => undefined;

  let cancelled = false;
  const timers: number[] = [];
  const idleIds: number[] = [];
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  const runBatch = (delayMs: number, fn: () => void) => {
    const t = window.setTimeout(() => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (typeof win.requestIdleCallback === 'function') {
        const id = win.requestIdleCallback(
          () => {
            if (!cancelled) fn();
          },
          { timeout: 1200 },
        );
        idleIds.push(id);
      } else {
        fn();
      }
    }, delayMs);
    timers.push(t);
  };

  if (onWebsite) {
    runBatch(900, () => {
      preloadOnce('arena', loadArenaView);
      preloadOnce('queue-friend', loadQueueAndFriendModal);
    });
  } else {
    runBatch(180, () => {
      preloadOnce('arena', loadArenaView);
      preloadOnce('result', loadResultView);
      preloadOnce('queue-friend', loadQueueAndFriendModal);
    });
    runBatch(650, () => {
      preloadOnce('my-challenges', loadMyChallengesView);
      preloadOnce('custom-challenge', loadCustomChallengeView);
      preloadOnce('settings', loadSettingsModal);
      preloadOnce('howtoplay', loadHowToPlayModal);
      preloadOnce('explainer', loadFeatureExplainerCard);
      preloadOnce('country-picker', loadCountryPickerModal);
      preloadOnce('cup-ceremony', loadCupCeremonyModal);
    });
  }

  return () => {
    cancelled = true;
    timers.forEach((t) => window.clearTimeout(t));
    if (typeof win.cancelIdleCallback === 'function') {
      idleIds.forEach((id) => win.cancelIdleCallback?.(id));
    }
  };
}
