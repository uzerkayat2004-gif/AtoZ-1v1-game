import { formatShortUtcDate } from './timeFormat';
import { resolveInitialScreenForInit } from './challengeRouting';
import type { CustomChallengeView, InitPayload } from './types';

export type AppNavTab = 'today' | '1v1' | 'cup' | 'modes' | 'rankings' | 'career';

/**
 * Every non-Home screen & modal in AtoZ 1v1 and its guaranteed escape path back to Home.
 * Only `arena-active` (live countdown / active typing run) uses the forfeit/leave confirm instead.
 */
export type ScreenEscapeDescriptor = {
  id: string;
  label: string;
  requiresBackAndHome: boolean;
  hasBackButton: boolean;
  hasHomeButton: boolean;
  usesLeaveConfirmInstead?: boolean | undefined;
};

export const NON_HOME_SCREEN_MANIFEST: readonly ScreenEscapeDescriptor[] = [
  { id: 'final-boards', label: 'Past-day Final Boards', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'boards', label: 'Rankings / Boards', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: '1v1-tab', label: '1v1 Lobby Tab', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: '1v1-queue', label: '1v1 Matchmaking Queue', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'friend-duel', label: '1v1 Friend Lobby Modal', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'offline-ghost', label: 'Offline Friend Ghost Modal', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'result', label: 'Race Result Screen', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'cup', label: 'Daily Cup View', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'cup-ceremony', label: 'Cup Ceremony Modal', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'cup-watch', label: 'Cup Replay Modal', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'career', label: 'Career Profile View', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'modes', label: 'Game Modes / Bot Dojo', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'my-challenges', label: 'Challenges Hub', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'challenges-create', label: 'Create / Edit Challenge Form', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'custom-challenge', label: 'Challenge View', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'custom-challenge-missing', label: 'Unavailable Challenge View', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'settings', label: 'Settings Modal', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'country-picker', label: 'Country Picker Modal', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'arena-ready', label: 'Pre-Race Ready / Rules Explainer', requiresBackAndHome: true, hasBackButton: true, hasHomeButton: true },
  { id: 'arena-active', label: 'Active Race / Countdown', requiresBackAndHome: false, hasBackButton: false, hasHomeButton: false, usesLeaveConfirmInstead: true },
] as const;

export function findDeadEndScreens(
  manifest: readonly ScreenEscapeDescriptor[] = NON_HOME_SCREEN_MANIFEST
): ScreenEscapeDescriptor[] {
  return manifest.filter((screen) => {
    if (screen.usesLeaveConfirmInstead) return false;
    return !screen.hasBackButton || !screen.hasHomeButton;
  });
}

export type PastDaySplashConfig = {
  shortDate: string;
  statusLine: string;
  kingPrefix: string;
  emptyKingLabel: string;
  emptyKingBadge: string;
  emptySlotLabel: string;
  bottomLine: string;
  primaryButtonLabel: string;
  secondaryButtonLabel: string;
  show1v1Button: false;
};

/**
 * Computes consistent past-day splash copy and buttons so past daily posts
 * never show live wording ("Be one of the first today", "Your time") or "1v1 Me".
 */
export function buildPastDaySplashConfig(postDayKey: string): PastDaySplashConfig {
  const shortDate = formatShortUtcDate(postDayKey);
  return {
    shortDate,
    statusLine: `Final results · ${shortDate}`,
    kingPrefix: 'Winner:',
    emptyKingLabel: 'No scores recorded',
    emptyKingBadge: 'Final',
    emptySlotLabel: '—',
    bottomLine: `Final results · ${shortDate}`,
    primaryButtonLabel: 'View final boards',
    secondaryButtonLabel: "Play today's challenge",
    show1v1Button: false,
  };
}

export type ResolvedAppLanding =
  | {
      screen: 'custom-challenge';
      challengeId: string;
      view: CustomChallengeView | null;
      autoStartGhost: boolean;
      autoJoinLive: boolean;
      focusResults: boolean;
      missingChallenge: boolean;
    }
  | {
      screen: 'final-boards';
    }
  | {
      screen: 'my-challenges';
    }
  | {
      screen: 'home';
      tab: AppNavTab;
      autoStartTodaySolo: boolean;
    };

/**
 * Resolves the initial screen for expanded `game.html` across:
 * - Custom challenge posts (always opens challenge view)
 * - Past-day posts:
 *   - "View final boards" (or default open on a past-day post) -> `final-boards` (with Back & Home!)
 *   - "Play today's challenge" (`playToday: true`) -> `home` (`tab: 'today'`, `autoStartTodaySolo: true`)
 * - Today's posts -> `home`
 */
export function resolveInitialAppLanding(params: {
  init: Pick<InitPayload, 'isPastDayPost' | 'customChallenge' | 'postCustomChallengeId'>;
  launchIntent?: {
    tab?: AppNavTab | undefined;
    customChallengeId?: string | undefined;
    autoStartChallenge?: boolean | undefined;
    autoJoinChallenge?: boolean | undefined;
    focusResults?: boolean | undefined;
    openChallengesHub?: boolean | undefined;
    viewFinalBoards?: boolean | undefined;
    playToday?: boolean | undefined;
    autoStartSolo?: boolean | undefined;
  } | null;
  postDataChallengeId?: string | null | undefined;
  urlChallengeId?: string | null | undefined;
}): ResolvedAppLanding {
  if (params.launchIntent?.openChallengesHub) {
    return { screen: 'my-challenges' };
  }

  const challengeRoute = resolveInitialScreenForInit({
    init: params.init,
    launchChallengeId: params.launchIntent?.customChallengeId ?? params.postDataChallengeId,
    urlChallengeId: params.urlChallengeId,
    autoStartChallenge: params.launchIntent?.autoStartChallenge,
    autoJoinChallenge: params.launchIntent?.autoJoinChallenge,
    focusResults: params.launchIntent?.focusResults,
  });

  if (challengeRoute.screen === 'custom-challenge') {
    return challengeRoute;
  }

  if (params.launchIntent?.playToday) {
    return {
      screen: 'home',
      tab: 'today',
      autoStartTodaySolo: true,
    };
  }

  if (params.launchIntent?.viewFinalBoards || params.init.isPastDayPost) {
    return { screen: 'final-boards' };
  }

  return {
    screen: 'home',
    tab: params.launchIntent?.tab ?? 'today',
    autoStartTodaySolo: Boolean(params.launchIntent?.autoStartSolo),
  };
}
