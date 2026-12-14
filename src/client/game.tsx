import './index.css';

import { Suspense, StrictMode, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  Loader2,
  MessageSquareQuote,
  Play,
  RefreshCw,
  SkipForward,
  Swords,
  X,
  Zap,
} from 'lucide-react';
import {
  decodeBeatChallenge,
  type BeatChallengePayload,
} from '../shared/beatChallenge';
import {
  resolveActiveKeyboardSkin,
  resolveKeyboardHardwareVariants,
} from '../shared/keyboardSkins';
import { resolveInitialAppLanding } from '../shared/navigation';
import { generateSequence } from '../shared/sequences';
import { getViewerCupCeremonyOutcome, type CupCeremonyOutcome } from '../shared/cup';
import {
  resolveFeatureExplainerInteraction,
  type FeatureExplainerDefinition,
  type FeatureExplainerId,
} from '../shared/featureExplainers';
import { RULE_REGISTRY } from '../shared/rules';
import { DEFAULT_MUSIC_TRACK_ID, type MusicTrackId } from '../shared/musicTracks';
import { getDailyAnnouncerForDay } from '../shared/voices';
import type {
  BotDojoSession,
  BotPreset,
  CupFinishMatchResponse,
  CupMatch,
  CupTournamentView,
  CustomChallengeRecordedGhost,
  CustomChallengeView,
  FriendRoom,
  FriendTauntConfig,
  GameSettings,
  GhostRun,
  InitPayload,
  KeyLogEntry,
  LivePulseData,
  MatchState,
  PlayerProfile,
  QueueType,
  RaceStartResponse,
  SequenceMode,
  SeriesFormat,
  SoloFinishResponse,
  TrollChaosVariantId,
  TrollFinishResponse,
  TrollStartResponse,
  TwistFinishResponse,
  TwistStartResponse,
} from '../shared/types';
import { AmbientAlphabetBg } from './components/AmbientAlphabetBg';
import { type CreateCustomChallengeSubmitParams } from './components/CreateCustomChallengeModal';
import { BoardsView } from './components/BoardsView';
import { ScreenNavBar } from './components/ScreenNavBar';
import { TopAudioControls } from './components/TopAudioControls';
import { apiClient, syncServerClock } from './engine/apiClient';
import {
  cleanupDesktopPwaArtifacts,
  isInstalledMobileApp,
  isMobileDevice,
  startAppAutoUpdater,
  type AppUpdateReadyInfo,
  type AppUpdaterHandle,
} from './engine/appUpdater';
import { formatMs } from './engine/typingEngine';
import {
  loadArenaView,
  loadCountryPickerModal,
  loadCupCeremonyModal,
  loadCustomChallengeView,
  loadFeatureExplainerCard,
  loadHowToPlayModal,
  loadMyChallengesView,
  loadQueueAndFriendModal,
  loadResultView,
  loadSettingsModal,
  loadWebsiteLandingView,
  scheduleIdleChunkPreload,
  shouldAllowFocusRefresh,
} from './engine/navPerf';
import { installDesktopFrameGuards } from './engine/webBridge';
import {
  soundEngine,
  type ActiveVoiceCaption,
  type ExplainerPlaybackState,
} from './engine/soundEngine';
import { useUiPrefs } from './hooks/useUiPrefs';
import {
  dismissToast,
  showToast,
  subscribeToasts,
  type ToastPayload,
} from './utils/toast';
import { isTabHidden, stopMatchFoundTitleFlash } from './utils/tabMatchAlert';
import { initWajoLauncherEnhancer } from './utils/wajoLauncherEnhancer';
import {
  type ArenaSession,
  type CustomChallengeFinishPayload,
  type CustomChallengeStartPayload,
} from './views/ArenaView';
import { HomeView, type ShellNavTab } from './views/HomeView';
import { type AnyResultPayload } from './views/ResultView';

const ArenaView = lazy(() => loadArenaView().then((m) => ({ default: m.ArenaView })));
const ResultView = lazy(() => loadResultView().then((m) => ({ default: m.ResultView })));
const FeatureExplainerCard = lazy(() =>
  loadFeatureExplainerCard().then((m) => ({ default: m.FeatureExplainerCard }))
);
const CountryPickerModal = lazy(() =>
  loadCountryPickerModal().then((m) => ({ default: m.CountryPickerModal }))
);
const CupCeremonyModal = lazy(() =>
  loadCupCeremonyModal().then((m) => ({ default: m.CupCeremonyModal }))
);
const CustomChallengeViewPanel = lazy(() =>
  loadCustomChallengeView().then((m) => ({ default: m.CustomChallengeViewPanel }))
);
const HowToPlayModal = lazy(() =>
  loadHowToPlayModal().then((m) => ({ default: m.HowToPlayModal }))
);
const MyChallengesView = lazy(() =>
  loadMyChallengesView().then((m) => ({ default: m.MyChallengesView }))
);
const FriendDuelModal = lazy(() =>
  loadQueueAndFriendModal().then((m) => ({ default: m.FriendDuelModal }))
);
const QueueOverlay = lazy(() =>
  loadQueueAndFriendModal().then((m) => ({ default: m.QueueOverlay }))
);
const SettingsModal = lazy(() =>
  loadSettingsModal().then((m) => ({ default: m.SettingsModal }))
);
const WebsiteLandingView = lazy(() =>
  loadWebsiteLandingView().then((m) => ({ default: m.WebsiteLandingView }))
);

function shouldStartOnWebsite(): boolean {
  if (typeof window === 'undefined') return false;
  if (isInstalledMobileApp()) return false;
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path.startsWith('/play')) return false;
  const params = new URLSearchParams(window.location.search);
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
  return path === '/';
}

type ScreenState =
  | { kind: 'home' }
  | { kind: 'final-boards' }
  | { kind: 'arena'; session: ArenaSession }
  | { kind: 'result'; payload: AnyResultPayload }
  | { kind: 'custom-challenge'; view: CustomChallengeView; focusResults?: boolean | undefined }
  | { kind: 'custom-challenge-missing'; challengeId: string }
  | { kind: 'my-challenges' };

type LaunchIntent = {
  tab?: 'today' | '1v1' | 'cup' | 'rankings';
  autoStartSolo?: boolean;
  startTwist?: boolean;
  cupAction?: 'join' | 'watch-final';
  inviteRoomCode?: string;
  inviteFriendAutoCreate?: boolean;
  customChallengeId?: string;
  autoStartChallenge?: boolean;
  autoJoinChallenge?: boolean;
  focusResults?: boolean;
  openChallengesHub?: boolean;
  viewFinalBoards?: boolean;
  playToday?: boolean;
};

type OfflineFriendOffer = {
  code?: string | undefined;
  friendUserId?: string | undefined;
  friendName: string;
  friendAvatarUrl?: string | null | undefined;
  sequenceMode: SequenceMode;
};

function readInitialUrlAndShareTokens(): {
  roomCode: string | undefined;
  challengeId: string | undefined;
  beatChallenge: BeatChallengePayload | null;
} {
  let roomCode: string | undefined;
  let challengeId: string | undefined;
  let beatChallenge: BeatChallengePayload | null = null;
  try {
    if (typeof window !== 'undefined' && window.location?.search) {
      const sp = new URLSearchParams(window.location.search);
      const qJoin = (sp.get('join') ?? sp.get('room'))?.trim().toUpperCase();
      if (qJoin && (qJoin.length === 5 || qJoin.length === 6)) roomCode = qJoin;
      const qChal = (sp.get('challenge') ?? sp.get('c'))?.trim();
      if (!challengeId && qChal) challengeId = qChal;
      const qBeat = sp.get('beat');
      if (qBeat) beatChallenge = decodeBeatChallenge(qBeat);
    }
  } catch {
    // ignore
  }
  return { roomCode, challengeId, beatChallenge };
}

function consumeLaunchIntent(): LaunchIntent | null {
  try {
    const raw = window.localStorage.getItem('atoz:ui:launchIntent');
    if (!raw) return null;
    window.localStorage.removeItem('atoz:ui:launchIntent');
    return JSON.parse(raw) as LaunchIntent;
  } catch {
    return null;
  }
}

function createGuestProfile(): PlayerProfile {
  return {
    userId: 'guest',
    username: 'Player',
    avatarUrl: null,
    countryCode: 'US',
    countryUpdatedAt: 0,
    countryChosen: false,
    rating: 1000,
    rankedWins: 0,
    rankedLosses: 0,
    rankedWinStreak: 0,
    lastRankedAt: 0,
    sprintPbMs: null,
    pbOffsetsMs: null,
    recentTimes: [],
    streak: 0,
    bestStreak: 0,
    lastStreakDay: null,
    letterStats: {},
    createdAt: 0,
  };
}

export function App() {
  const {
    theme,
    toggleTheme,
    audioProfile,
    setAudioProfile,
    settings,
    updateSetting,
    selectMusicTrack,
    toggleMusic,
    hydrateServerMusicPrefs,
    firstRaceHintSeen,
    dismissFirstRaceHint,
  } = useUiPrefs();

  const userTouchedMusicRef = useRef(false);
  const musicSyncTimerRef = useRef<number | null>(null);

  const handleUpdateSetting = useCallback(
    <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
      if (
        key === 'musicVolume' ||
        key === 'musicEnabled' ||
        key === 'musicTrackId' ||
        key === 'battleMusicInMatches'
      ) {
        userTouchedMusicRef.current = true;
      }
      updateSetting(key, value);
    },
    [updateSetting]
  );

  const handleSelectMusicTrack = useCallback(
    (trackId: MusicTrackId) => {
      userTouchedMusicRef.current = true;
      selectMusicTrack(trackId);
    },
    [selectMusicTrack]
  );

  const handleToggleMusic = useCallback(() => {
    userTouchedMusicRef.current = true;
    toggleMusic();
  }, [toggleMusic]);

  const toggleSound = useCallback(() => {
    handleUpdateSetting('masterMuted', !settings.masterMuted);
  }, [handleUpdateSetting, settings.masterMuted]);

  const isMusicUiEnabled = settings.musicEnabled && settings.musicTrackId !== 'off';

  const [initialLaunchIntent] = useState<LaunchIntent | null>(() => consumeLaunchIntent());
  const [homeTab, setHomeTab] = useState<ShellNavTab>(() =>
    initialLaunchIntent?.tab === '1v1'
      ? '1v1'
      : initialLaunchIntent?.tab === 'cup'
        ? 'cup'
        : 'today'
  );
  const [init, setInit] = useState<InitPayload | null>(null);
  const [livePulse, setLivePulse] = useState<LivePulseData | null>(null);
  const [cup, setCup] = useState<CupTournamentView | null>(null);
  const [cupLoading, setCupLoading] = useState(false);
  const [cupJoining, setCupJoining] = useState(false);
  const [cupStartingMatch, setCupStartingMatch] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showWebsite, setShowWebsite] = useState<boolean>(() => shouldStartOnWebsite());
  const [screen, setScreen] = useState<ScreenState>({ kind: 'home' });
  const screenHistoryRef = useRef<ScreenState[]>([]);
  const [installedMobileApp] = useState<boolean>(() => isInstalledMobileApp());
  const [updateAvailable, setUpdateAvailable] = useState<AppUpdateReadyInfo | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const updaterRef = useRef<AppUpdaterHandle | null>(null);
  const lastInitRefreshAtRef = useRef<number>(0);

  const handleCheckForUpdates = useCallback(async (): Promise<boolean> => {
    if (!installedMobileApp || !updaterRef.current) return false;
    const found = await updaterRef.current.checkNow({ force: true });
    if (found) setUpdateDismissed(false);
    return found;
  }, [installedMobileApp]);

  const handleApplyAppUpdate = useCallback(() => {
    setApplyingUpdate(true);
    if (updaterRef.current) {
      void updaterRef.current.applyUpdate();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }, []);

  // Run background auto-updater strictly inside the downloaded standalone mobile app.
  // On desktop/laptop browsers, strip installability & clean up any stale Service Workers.
  // On normal mobile browser tabs, register sw.js quietly so "Add to Home Screen" works.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let disposePwa: () => void = () => undefined;

    if (installedMobileApp) {
      const updater = startAppAutoUpdater((info) => {
        setUpdateAvailable(info);
        setUpdateDismissed(false);
      });
      updaterRef.current = updater;
      disposePwa = () => {
        updater.dispose();
        updaterRef.current = null;
      };
    } else if (isMobileDevice()) {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .register('/sw.js', { updateViaCache: 'none' })
          .catch(() => undefined);
      }
    } else {
      disposePwa = cleanupDesktopPwaArtifacts();
    }

    const onPopState = () => {
      if (isInstalledMobileApp()) {
        setShowWebsite(false);
        return;
      }
      setShowWebsite(shouldStartOnWebsite());
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      disposePwa();
      window.removeEventListener('popstate', onPopState);
    };
  }, [installedMobileApp]);

  useEffect(() => {
    if (screen.kind !== 'arena') {
      if (screen.kind === 'home') {
        soundEngine.cancelResultSequence();
      }
      soundEngine.setMusicContext('menu', screen.kind === 'result' ? 600 : 450);
    }
  }, [screen.kind]);

  // Visibility & pagehide audio handling is unified below with hostPaused state.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [howToPlayOpen, setHowToPlayOpen] = useState(false);
  const handleCloseHowToPlay = useCallback(() => setHowToPlayOpen(false), []);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [pendingRankedQueue, setPendingRankedQueue] = useState(false);
  const [activeQueue, setActiveQueue] = useState<QueueType | null>(null);
  const [voiceCaption, setVoiceCaption] = useState<ActiveVoiceCaption | null>(null);
  const [initialUrlTokens] = useState(() => readInitialUrlAndShareTokens());
  const [pendingBeatChallenge, setPendingBeatChallenge] = useState<BeatChallengePayload | null>(
    () => initialUrlTokens.beatChallenge
  );
  const [activeBeatChallenge, setActiveBeatChallenge] = useState<BeatChallengePayload | null>(null);
  const [friendOpen, setFriendOpen] = useState(false);
  const [initialModesSub, setInitialModesSub] = useState<'grid' | 'dojo'>('grid');

  useEffect(() => {
    apiClient.trackFunnelEvent('page_view');
    if (initialUrlTokens.beatChallenge) {
      apiClient.trackFunnelEvent('beat_link_opened');
    }
  }, [initialUrlTokens.beatChallenge]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const { dataset } = document.documentElement;
    const activeSkin = resolveActiveKeyboardSkin(settings.keyboardSkin, init?.profile);
    if (activeSkin === 'classic') {
      delete dataset.kbSkin;
    } else {
      dataset.kbSkin = activeSkin;
    }
    const { capShape, finish, lighting } = resolveKeyboardHardwareVariants(settings);
    if (capShape === 'cherry') {
      delete dataset.kbShape;
    } else {
      dataset.kbShape = capShape;
    }
    if (finish === 'satin') {
      delete dataset.kbFinish;
    } else {
      dataset.kbFinish = finish;
    }
    if (lighting === 'clean') {
      delete dataset.kbLighting;
    } else {
      dataset.kbLighting = lighting;
    }
  }, [
    settings,
    init?.profile,
  ]);

  const handleEnterAppFromWebsite = useCallback(
    (target?: { tab?: ShellNavTab | undefined; action?: 'friend' | 'sprint' | 'ranked' | 'dojo' | undefined }) => {
      soundEngine.unlockFromGesture();
      apiClient.trackFunnelEvent('enter_play');
      setShowWebsite(false);
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/play')) {
        try {
          window.history.pushState({}, '', '/play');
        } catch {
          // ignore history errors
        }
      }
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      if (target?.tab) {
        setHomeTab(target.tab);
      }
      if (target?.action === 'friend') {
        setFriendOpen(true);
      } else if (target?.action === 'ranked') {
        setHomeTab('1v1');
      } else if (target?.action === 'sprint') {
        setHomeTab('modes');
      }
      if (target?.action === 'dojo') {
        setHomeTab('modes');
        setInitialModesSub('dojo');
      } else {
        setInitialModesSub('grid');
      }
    },
    []
  );
  const [autoCreateFriendRoom, setAutoCreateFriendRoom] = useState(false);
  const [refreshingBoards, setRefreshingBoards] = useState(false);
  const [lastDojo, setLastDojo] = useState<{
    bot: BotPreset;
    sequenceMode: SequenceMode;
    seriesFormat: SeriesFormat;
  } | null>(null);
  const [sharedRoomCode, setSharedRoomCode] = useState<string | undefined>(
    initialLaunchIntent?.inviteRoomCode ?? initialUrlTokens.roomCode
  );
  const [customQuota, setCustomQuota] = useState(3);
  const [customCreating, setCustomCreating] = useState(false);
  const [customCreateError, setCustomCreateError] = useState<string | null>(null);
  const [joiningCodeLoading, setJoiningCodeLoading] = useState(false);
  const [customDraftParams, setCustomDraftParams] =
    useState<CreateCustomChallengeSubmitParams | null>(null);
  const [recordedDraftGhost, setRecordedDraftGhost] =
    useState<CustomChallengeRecordedGhost | null>(null);
  const [sessionBestDraftGhost, setSessionBestDraftGhost] =
    useState<CustomChallengeRecordedGhost | null>(null);
  const [hubInitialStep, setHubInitialStep] = useState<'list' | 'create'>('list');
  const [postDataChallengeId] = useState<string | null>(() => {
    try {
      if (typeof window !== 'undefined' && window.location?.search) {
        const sp = new URLSearchParams(window.location.search);
        return (sp.get('challenge') ?? sp.get('c'))?.trim() || null;
      }
      return null;
    } catch {
      return null;
    }
  });
  const [activeToast, setActiveToast] = useState<ToastPayload | null>(null);
  const [hostPaused, setHostPaused] = useState(false);
  const [hubRefreshSeq, setHubRefreshSeq] = useState(0);
  const [offlineFriendOffer, setOfflineFriendOffer] = useState<OfflineFriendOffer | null>(null);
  const [ghostLoading, setGhostLoading] = useState(false);
  const [resultSeq, setResultSeq] = useState(0);
  const [cupCeremony, setCupCeremony] = useState<{
    dayKey: string;
    outcome: CupCeremonyOutcome;
  } | null>(null);
  const [activeFeatureExplainer, setActiveFeatureExplainer] = useState<{
    feature: FeatureExplainerDefinition;
    audioStatus: ExplainerPlaybackState;
    onContinue?: (() => void) | undefined;
  } | null>(null);
  const featureExplainerSeqRef = useRef(0);

  const navigateScreen = useCallback((next: ScreenState, pushCurrent = true) => {
    setScreen((prev) => {
      if (pushCurrent && prev.kind !== next.kind && prev.kind !== 'arena') {
        screenHistoryRef.current = [...screenHistoryRef.current.slice(-15), prev];
      }
      return next;
    });
  }, []);

  const goHomeScreen = useCallback(() => {
    screenHistoryRef.current = [];
    setSettingsOpen(false);
    setCountryPickerOpen(false);
    setPendingRankedQueue(false);
    setActiveQueue(null);
    setFriendOpen(false);
    setAutoCreateFriendRoom(false);
    setOfflineFriendOffer(null);
    setCupCeremony(null);
    setActiveFeatureExplainer(null);
    setActiveBeatChallenge(null);
    setHomeTab('today');
    setScreen({ kind: 'home' });
  }, []);

  const goBackScreen = useCallback((fallback: ScreenState = { kind: 'home' }) => {
    const prev = screenHistoryRef.current.pop();
    if (prev) {
      setScreen(prev);
      return;
    }
    if (fallback.kind === 'home') {
      setHomeTab('today');
    }
    setScreen(fallback);
  }, []);

  const autoLaunchRanRef = useRef(false);
  const welcomeTriggeredRef = useRef(false);
  const [localSeenExplainers, setLocalSeenExplainers] = useState<Partial<Record<string, boolean>>>(
    {}
  );

  const markWelcomeSeenEverywhere = useCallback(() => {
    try {
      window.localStorage.setItem('atoz:voice:welcomeSeen', '1');
    } catch {
      // ignore storage errors
    }
    setInit((prev) =>
      prev?.voiceState
        ? { ...prev, voiceState: { ...prev.voiceState, welcomeSeen: true } }
        : prev
    );
    void apiClient.markVoiceWelcomeSeen().catch(() => undefined);
  }, []);

  const handleMarkExplainerSeen = useCallback(
    (ruleId: string) => {
      const dayKey = init?.postDayKey;
      setLocalSeenExplainers((prev) => ({ ...prev, [ruleId]: true }));
      if (dayKey) {
        try {
          window.localStorage.setItem(`atoz:voice:explainer:${dayKey}:${ruleId}`, '1');
        } catch {
          // ignore storage errors
        }
        void apiClient.markVoiceExplainerSeen(dayKey, ruleId).catch(() => undefined);
      }
      setInit((prev) =>
        prev?.voiceState
          ? {
              ...prev,
              voiceState: {
                ...prev.voiceState,
                seenExplainersToday: {
                  ...prev.voiceState.seenExplainersToday,
                  [ruleId]: true,
                },
              },
            }
          : prev
      );
    },
    [init?.postDayKey]
  );

  // Frictionless FTUE: never block tab or mode entry with first-visit explainer modals.
  // Players can open any feature explainer on demand via the "?" help button (handleReplayFeatureExplainer).
  const handleTriggerFeature = useCallback(
    (_featureId: FeatureExplainerId, onContinue: () => void) => {
      soundEngine.unlockFromGesture();
      onContinue();
    },
    []
  );

  const handleReplayFeatureExplainer = useCallback(
    (featureId: FeatureExplainerId) => {
      soundEngine.unlockFromGesture();
      const decision = resolveFeatureExplainerInteraction({
        featureId,
        seenMap: {},
        soundMuted: settings.masterMuted || !settings.voiceEnabled,
        isReplay: true,
      });
      const seq = ++featureExplainerSeqRef.current;
      setActiveFeatureExplainer({
        feature: decision.feature,
        audioStatus: decision.playAudio ? 'loading' : 'fallback',
      });
      if (decision.playAudio) {
        void soundEngine.playFeatureExplainer(featureId, {
          suppressCaption: true,
          onPlaybackState: (nextState) => {
            if (featureExplainerSeqRef.current !== seq) return;
            setActiveFeatureExplainer((prev) =>
              prev && prev.feature.featureId === featureId
                ? { ...prev, audioStatus: nextState }
                : prev
            );
          },
        });
      }
    },
    [settings.masterMuted, settings.voiceEnabled]
  );

  const handleDismissFeatureExplainer = useCallback(() => {
    featureExplainerSeqRef.current += 1;
    soundEngine.stopActiveVoice();
    const nextAction = activeFeatureExplainer?.onContinue;
    setActiveFeatureExplainer(null);
    nextAction?.();
  }, [activeFeatureExplainer]);

  // Defer audio preloading until after first user interaction or mode entry so initial first-frame boot is lightweight.

  // Trigger Cup Winner / Podium Ceremony once per finished Cup day on first open
  useEffect(() => {
    if (!cup || !init?.profile || screen.kind !== 'home') return;
    const outcome = getViewerCupCeremonyOutcome(cup, init.profile.userId);
    if (!outcome) return;
    const key = `atoz:cup:ceremonySeen:${cup.dayKey}:${init.profile.userId}`;
    try {
      if (window.localStorage.getItem(key) === '1') return;
      window.localStorage.setItem(key, '1');
    } catch {
      // ignore storage errors
    }
    const rafId = requestAnimationFrame(() => {
      setCupCeremony({ dayKey: cup.dayKey, outcome });
    });
    return () => cancelAnimationFrame(rafId);
  }, [cup, init?.profile, screen.kind]);

  // Sync active daily announcer quietly (voice sprites load strictly on demand when first played)
  useEffect(() => {
    if (!init) return;
    if (init.voiceState?.announcerId) {
      soundEngine.setActiveAnnouncer(init.voiceState.announcerId);
    } else {
      soundEngine.setActiveDayKey(init.postDayKey);
    }
  }, [init]);

  // First-ever visit: play the 10-second welcome explaining AtoZ once ever on first gesture (once inside the playable game)
  useEffect(() => {
    if (showWebsite || !init || screen.kind !== 'home' || welcomeTriggeredRef.current) return;
    const seenInServer = Boolean(init.voiceState?.welcomeSeen);
    let seenLocal: boolean;
    try {
      seenLocal = window.localStorage.getItem('atoz:voice:welcomeSeen') === '1';
    } catch {
      seenLocal = false;
    }
    if (seenInServer || seenLocal) {
      welcomeTriggeredRef.current = true;
      return;
    }

    const triggerOnce = () => {
      if (welcomeTriggeredRef.current) return;
      welcomeTriggeredRef.current = true;
      soundEngine.unlockFromGesture();
      markWelcomeSeenEverywhere();
      const seqBeforeClick = soundEngine.getVoicePlaySeq();
      window.setTimeout(() => {
        if (soundEngine.getVoicePlaySeq() === seqBeforeClick) {
          void soundEngine.playVoiceLine('welcome_first_visit', { skippable: true });
        }
      }, 40);
    };

    window.addEventListener('pointerdown', triggerOnce, { capture: true, once: true, passive: true });
    window.addEventListener('touchstart', triggerOnce, { capture: true, once: true, passive: true });
    window.addEventListener('keydown', triggerOnce, { capture: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', triggerOnce, { capture: true });
      window.removeEventListener('touchstart', triggerOnce, { capture: true });
      window.removeEventListener('keydown', triggerOnce, { capture: true });
    };
  }, [init, markWelcomeSeenEverywhere, screen.kind, showWebsite]);

  const refreshCup = useCallback(async (dayKey?: string) => {
    setCupLoading(true);
    try {
      const view = await apiClient.getCupState(dayKey);
      setCup(view);
      return view;
    } catch {
      return null;
    } finally {
      setCupLoading(false);
    }
  }, []);

  useEffect(() => {
    if (showWebsite || homeTab !== 'cup' || !init?.postDayKey || cup) return;
    let active = true;
    void apiClient
      .getCupState(init.postDayKey)
      .then((view) => {
        if (active) setCup(view);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [cup, homeTab, init?.postDayKey, showWebsite]);

  const refreshInit = useCallback(async () => {
    lastInitRefreshAtRef.current = Date.now();
    try {
      await syncServerClock();
      const data = await apiClient.getInit(postDataChallengeId);
      setLoadError(null);
      setInit(data);
      void refreshCup(data.postDayKey);
      void apiClient
        .getLivePulse(data.postDayKey)
        .then((pulse) => {
          if (pulse) setLivePulse(pulse);
        })
        .catch(() => undefined);
      return data;
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to game server.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [postDataChallengeId, refreshCup]);

  const handleRequireLogin = useCallback(() => {
    showToast('Ready to play!');
  }, []);

  useEffect(() => subscribeToasts(setActiveToast), []);

  // Expose active screen kind and Feedback Bot visibility on <html>.
  // Feedback Bot is visible on the public website and ONLY on the app Home (Today) page
  // when enabled in Settings — never during races, challenges, 1v1 lobbies, or sub-tabs.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.screen = showWebsite ? 'website' : screen.kind;
    const isAppHome =
      screen.kind === 'home' &&
      homeTab === 'today' &&
      !activeQueue &&
      !friendOpen &&
      !pendingBeatChallenge;
    const wajoVisible = showWebsite
      ? true
      : settings.showFeedbackBot !== false && isAppHome;
    document.documentElement.dataset.wajoVisible = wajoVisible ? '1' : '0';
  }, [
    activeQueue,
    friendOpen,
    homeTab,
    pendingBeatChallenge,
    screen.kind,
    settings.showFeedbackBot,
    showWebsite,
  ]);

  // Progressive visual enhancer for the Wajo Feedback Bot floating orb (3D tilt, eye tracking, theme colors)
  useEffect(() => initWajoLauncherEnhancer(), []);

  // Only intercept Arrow/Space/PageDown scroll keys while actively inside the racing Arena
  useEffect(() => {
    if (screen.kind !== 'arena') return;
    const unsubGuards = installDesktopFrameGuards(() => {
      // Blur/visibility change hook keeps desktop keyboard focus clean during races
    });
    return () => {
      unsubGuards();
    };
  }, [screen.kind]);

  useEffect(() => {
    const onVisibility = () => {
      const hidden = typeof document !== 'undefined' && document.hidden;
      setHostPaused(hidden);
      soundEngine.handleVisibilityChange(hidden);
      if (hidden) {
        soundEngine.stopActiveVoice();
      }
    };
    const onPageHide = () => {
      setHostPaused(true);
      soundEngine.handleVisibilityChange(true);
      soundEngine.stopActiveVoice();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  useEffect(() => {
    soundEngine.configureMix({
      ...settings,
      masterMuted: settings.masterMuted || hostPaused,
    });
  }, [hostPaused, settings]);

  useEffect(() => {
    const unlock = () => soundEngine.unlockFromGesture();
    window.addEventListener('pointerdown', unlock, { capture: true, once: true, passive: true });
    window.addEventListener('touchstart', unlock, { capture: true, once: true, passive: true });
    window.addEventListener('touchend', unlock, { capture: true, once: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock, { capture: true });
      window.removeEventListener('touchstart', unlock, { capture: true });
      window.removeEventListener('touchend', unlock, { capture: true });
      window.removeEventListener('keydown', unlock, { capture: true });
    };
  }, []);

  useEffect(() => {
    return soundEngine.subscribeCaptions(setVoiceCaption);
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await syncServerClock();
        const data = await apiClient.getInit(postDataChallengeId);
        if (!active) return;
        setLoadError(null);
        setInit(data);
        hydrateServerMusicPrefs(data.profile);
        void apiClient
          .getLivePulse(data.postDayKey)
          .then((pulse) => {
            if (active && pulse) setLivePulse(pulse);
          })
          .catch(() => undefined);
        void refreshCup(data.postDayKey).then((cupView) => {
          if (
            active &&
            initialLaunchIntent?.cupAction === 'join' &&
            data.profile &&
            cupView?.canJoin &&
            !cupView.joined &&
            !autoLaunchRanRef.current
          ) {
            autoLaunchRanRef.current = true;
            void apiClient
              .joinCup(data.postDayKey)
              .then((joinedView) => {
                if (active) {
                  setCup(joinedView);
                  showToast({ appearance: 'success', text: "Joined today's Daily Cup!" });
                }
              })
              .catch(() => undefined);
          }
        });

        // 1. Unified initial landing: Custom Challenge, Past-Day Final Boards, Play Today, or Home
        const landing = resolveInitialAppLanding({
          init: data,
          launchIntent: initialLaunchIntent,
          postDataChallengeId,
          urlChallengeId: initialUrlTokens.challengeId,
        });

        if (landing.screen === 'my-challenges' && !autoLaunchRanRef.current) {
          autoLaunchRanRef.current = true;
          setScreen({ kind: 'my-challenges' });
          return;
        }

        if (landing.screen === 'custom-challenge' && !autoLaunchRanRef.current) {
          autoLaunchRanRef.current = true;
          if (landing.missingChallenge) {
            setScreen({ kind: 'custom-challenge-missing', challengeId: landing.challengeId });
            return;
          }

          let resolvedView = landing.view;
          if (!resolvedView) {
            try {
              const res = await apiClient.getCustomChallenge(landing.challengeId);
              if (!active) return;
              resolvedView = res.view;
            } catch {
              if (!active) return;
              setScreen({
                kind: 'custom-challenge-missing',
                challengeId: landing.challengeId,
              });
              return;
            }
          }

          if (!active) return;
          setCustomQuota(resolvedView.remainingDailyQuota);
          setScreen({
            kind: 'custom-challenge',
            view: resolvedView,
            focusResults: landing.focusResults,
          });

          // From Splash "Start challenge" button:
          // - Ghost mode: auto-join (if open) and jump straight into countdown vs host's ghost
          // - Live mode: auto-join the Live lobby
          if (
            (landing.autoStartGhost || landing.autoJoinLive) &&
            !resolvedView.viewerIsHost &&
            !resolvedView.isClosed &&
            !resolvedView.isExpired &&
            !(resolvedView.isFull && resolvedView.viewerJoinStatus !== 'approved') &&
            resolvedView.challenge.status !== 'awaiting-host'
          ) {
            if (!data.profile) {
              handleRequireLogin();
              return;
            }
            let viewAfterJoin = resolvedView;
            if (
              viewAfterJoin.viewerJoinStatus === 'none' &&
              !viewAfterJoin.challenge.approveJoiners
            ) {
              try {
                const joined = await apiClient.joinCustomChallenge(viewAfterJoin.challenge.id);
                if (!active) return;
                viewAfterJoin = joined.view;
                setScreen({
                  kind: 'custom-challenge',
                  view: viewAfterJoin,
                  focusResults: false,
                });
              } catch {
                return;
              }
            }

            if (
              landing.autoStartGhost &&
              viewAfterJoin.viewerJoinStatus === 'approved' &&
              viewAfterJoin.challenge.mode === 'ghost'
            ) {
              try {
                const customSession = await apiClient.startCustomChallenge(
                  viewAfterJoin.challenge.id,
                  false
                );
                if (!active) return;
                setScreen({
                  kind: 'arena',
                  session: {
                    kind: 'custom-challenge',
                    customSession,
                    viewer: data.profile,
                  },
                });
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Unable to start challenge');
              }
            }
          }
          return;
        }

        if (landing.screen === 'final-boards' && !autoLaunchRanRef.current) {
          autoLaunchRanRef.current = true;
          setScreen({ kind: 'final-boards' });
          return;
        }

        // Restore active multi-round session (Live 1v1, Daily Cup, or Bot Dojo) if page reloaded mid-break/match
        const hasSpecificIntent = Boolean(
          initialLaunchIntent?.playToday ||
            initialLaunchIntent?.inviteRoomCode ||
            initialLaunchIntent?.autoStartSolo ||
            initialLaunchIntent?.startTwist ||
            initialLaunchIntent?.openChallengesHub ||
            initialLaunchIntent?.cupAction
        );
        if (landing.screen === 'home' && !hasSpecificIntent && !autoLaunchRanRef.current && data.profile) {
          if (data.activeMatch && data.activeMatch.status !== 'finished' && data.activeMatch.status !== 'cancelled') {
            autoLaunchRanRef.current = true;
            setScreen({
              kind: 'arena',
              session: { kind: 'live-match', match: data.activeMatch, viewer: data.profile },
            });
            return;
          }
          if (data.activeCupSession && data.activeCupSession.sessionStatus !== 'finished') {
            autoLaunchRanRef.current = true;
            setScreen({
              kind: 'arena',
              session: { kind: 'cup-match', cupSession: data.activeCupSession, viewer: data.profile },
            });
            return;
          }
          if (data.activeDojoSession && data.activeDojoSession.status !== 'finished') {
            autoLaunchRanRef.current = true;
            setLastDojo({
              bot: data.activeDojoSession.bot,
              sequenceMode: data.activeDojoSession.sequenceMode,
              seriesFormat: data.activeDojoSession.seriesFormat,
            });
            setScreen({
              kind: 'arena',
              session: {
                kind: 'bot-dojo',
                bot: data.activeDojoSession.bot,
                sequenceMode: data.activeDojoSession.sequenceMode,
                seriesFormat: data.activeDojoSession.seriesFormat,
                dojoSession: data.activeDojoSession,
                viewer: data.profile,
              },
            });
            return;
          }
        }

        if (landing.screen === 'home' && initialLaunchIntent?.playToday && !autoLaunchRanRef.current) {
          autoLaunchRanRef.current = true;
          setHomeTab('today');
          setScreen({ kind: 'home' });
          if (data.profile) {
            void apiClient
              .startRace({ mode: 'solo-daily' })
              .then((race) => {
                if (!active) return;
                setScreen({
                  kind: 'arena',
                  session: { kind: 'solo', race, viewer: data.profile ?? null },
                });
              })
              .catch(() => {
                // Keep player on Today Home tab if solo start fails
              });
          }
          return;
        }

        // 2. Direct 1v1 Invite Link landing -> open straight into match lobby (no menus)
        const inviteCode =
          initialLaunchIntent?.inviteRoomCode ??
          data.inviteRoomCode ??
          initialUrlTokens.roomCode;
        if (inviteCode && !autoLaunchRanRef.current) {
          if (!data.profile) {
            autoLaunchRanRef.current = true;
            setSharedRoomCode(inviteCode);
            handleRequireLogin();
            return;
          }
          const viewerProf = data.profile;
          try {
            const statusRes = await apiClient.getRoomStatus(inviteCode);
            if (!active) return;
            autoLaunchRanRef.current = true;
            if (
              statusRes.match &&
              statusRes.match.playerIds.includes(viewerProf.userId) &&
              statusRes.match.status !== 'cancelled' &&
              statusRes.match.status !== 'finished'
            ) {
              setScreen({
                kind: 'arena',
                session: { kind: 'live-match', match: statusRes.match, viewer: viewerProf },
              });
              return;
            }
            if (
              statusRes.room &&
              statusRes.room.host.userId !== viewerProf.userId &&
              !statusRes.room.matchId
            ) {
              try {
                const joined = await apiClient.joinRoom(inviteCode);
                if (!active) return;
                setScreen({
                  kind: 'arena',
                  session: { kind: 'live-match', match: joined.match, viewer: viewerProf },
                });
                return;
              } catch {
                if (!active) return;
                // Fall through to ghost offer if join raced or host closed
              }
            }
            if (
              statusRes.room &&
              statusRes.room.host.userId === viewerProf.userId &&
              !statusRes.room.matchId
            ) {
              setSharedRoomCode(inviteCode);
              setFriendOpen(true);
              return;
            }
            setOfflineFriendOffer({
              code: inviteCode,
              friendUserId: statusRes.room?.host.userId,
              friendName: statusRes.room?.host.username ?? 'Friend',
              friendAvatarUrl: statusRes.room?.host.avatarUrl ?? null,
              sequenceMode: statusRes.room?.sequenceMode ?? 'classic',
            });
          } catch {
            if (active) {
              autoLaunchRanRef.current = true;
              setOfflineFriendOffer({
                code: inviteCode,
                friendName: 'Friend',
                sequenceMode: 'classic',
              });
            }
          }
          return;
        }

        if (
          initialLaunchIntent?.inviteFriendAutoCreate &&
          !autoLaunchRanRef.current
        ) {
          autoLaunchRanRef.current = true;
          soundEngine.unlockFromGesture();
          if (data.profile) {
            setAutoCreateFriendRoom(true);
            setFriendOpen(true);
          } else {
            handleRequireLogin();
          }
          return;
        }

        if (
          initialLaunchIntent?.autoStartSolo &&
          !data.isPastDayPost &&
          !autoLaunchRanRef.current
        ) {
          autoLaunchRanRef.current = true;
          soundEngine.unlockFromGesture();
          if (data.profile) {
            void apiClient
              .startRace({ mode: 'solo-daily' })
              .then((race) => {
                if (!active) return;
                setScreen({
                  kind: 'arena',
                  session: { kind: 'solo', race, viewer: data.profile ?? null },
                });
              })
              .catch((err) => {
                showToast(err instanceof Error ? err.message : 'Unable to start race');
              });
          } else {
            handleRequireLogin();
          }
        } else if (
          initialLaunchIntent?.startTwist &&
          !data.isPastDayPost &&
          !autoLaunchRanRef.current
        ) {
          autoLaunchRanRef.current = true;
          if (data.profile) {
            void apiClient
              .startTwist(data.postDayKey)
              .then((twistSession) => {
                if (!active) return;
                setScreen({
                  kind: 'arena',
                  session: { kind: 'twist', twistSession, viewer: data.profile ?? null },
                });
              })
              .catch((err) => {
                showToast(err instanceof Error ? err.message : 'Unable to start Twist');
              });
          } else {
            handleRequireLogin();
          }
        }
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to connect to game server.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [
    handleRequireLogin,
    hydrateServerMusicPrefs,
    initialLaunchIntent?.autoJoinChallenge,
    initialLaunchIntent?.autoStartChallenge,
    initialLaunchIntent?.autoStartSolo,
    initialLaunchIntent?.cupAction,
    initialLaunchIntent?.customChallengeId,
    initialLaunchIntent?.focusResults,
    initialLaunchIntent?.inviteRoomCode,
    initialLaunchIntent?.openChallengesHub,
    initialLaunchIntent?.playToday,
    initialLaunchIntent?.startTwist,
    initialLaunchIntent?.viewFinalBoards,
    initialLaunchIntent,
    initialUrlTokens.challengeId,
    initialUrlTokens.roomCode,
    postDataChallengeId,
    refreshCup,
  ]);

  useEffect(() => {
    if (!userTouchedMusicRef.current || !init?.profile) return;
    if (musicSyncTimerRef.current !== null) {
      window.clearTimeout(musicSyncTimerRef.current);
    }
    musicSyncTimerRef.current = window.setTimeout(() => {
      musicSyncTimerRef.current = null;
      void apiClient
        .updatePreferences({
          musicTrackId: settings.musicTrackId ?? DEFAULT_MUSIC_TRACK_ID,
          musicVolume: settings.musicVolume,
          musicEnabled: settings.musicEnabled,
          battleMusicInMatches: Boolean(settings.battleMusicInMatches),
        })
        .catch(() => undefined);
    }, 200);
  }, [
    init?.profile,
    settings.battleMusicInMatches,
    settings.musicEnabled,
    settings.musicTrackId,
    settings.musicVolume,
  ]);

  useEffect(() => {
    return () => {
      if (musicSyncTimerRef.current !== null) {
        window.clearTimeout(musicSyncTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    return scheduleIdleChunkPreload({ onWebsite: showWebsite });
  }, [showWebsite]);

  useEffect(() => {
    if (lastInitRefreshAtRef.current === 0) {
      lastInitRefreshAtRef.current = Date.now();
    }
    const onFocus = () => {
      const now = Date.now();
      if (
        shouldAllowFocusRefresh(lastInitRefreshAtRef.current, now, {
          hidden: typeof document !== 'undefined' && document.hidden,
          online: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
          screenKind: screen.kind,
        })
      ) {
        void refreshInit();
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshInit, screen.kind]);

  const launchSoloRace = useCallback(
    async (mode: 'solo-daily' | 'sprint') => {
      try {
        setActiveBeatChallenge(null);
        await syncServerClock();
        const race = await apiClient.startRace({ mode });
        setScreen({
          kind: 'arena',
          session: { kind: 'solo', race, viewer: init?.profile ?? null },
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to start race');
      }
    },
    [init]
  );

  const launchBeatChallengeRace = useCallback(
    async (challenge: BeatChallengePayload) => {
      try {
        soundEngine.unlockFromGesture();
        await syncServerClock();
        const ghostRace = await apiClient.startRace({
          mode: 'sprint',
          customSequence: challenge.sequence,
          isBeatChallenge: true,
          challengeName: `Beat ${challenge.name} (${formatMs(challenge.timeMs)})`,
          ghosts: [
            {
              userId: 'beat-rival',
              username: challenge.name,
              avatarUrl: null,
              totalMs: challenge.timeMs,
              offsetsMs: challenge.offsetsMs,
            },
          ],
        });
        setActiveBeatChallenge(challenge);
        setPendingBeatChallenge(null);
        setScreen({
          kind: 'arena',
          session: { kind: 'solo', race: ghostRace, viewer: init?.profile ?? null },
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to launch ghost challenge');
      }
    },
    [init]
  );

  const launchTwistRace = useCallback(async () => {
    try {
      await syncServerClock();
      const twistSession = await apiClient.startTwist(init?.todayKey);
      setScreen({
        kind: 'arena',
        session: { kind: 'twist', twistSession, viewer: init?.profile ?? null },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to start Daily Twist');
    }
  }, [init]);

  const handleTwistComplete = useCallback(
    (data: TwistFinishResponse, twistSession: TwistStartResponse, keyLog: KeyLogEntry[]) => {
      apiClient.trackFunnelEvent('race_finish');
      setResultSeq((s) => s + 1);
      setScreen({
        kind: 'result',
        payload: {
          kind: 'twist',
          data,
          twistSession,
          dayKey: twistSession.dayKey,
          postNumber: twistSession.postNumber ?? init?.postNumber ?? 1,
          sequence: twistSession.sequence,
          keyLog,
          viewer: data.profile ?? init?.profile ?? null,
        },
      });
      void refreshInit();
    },
    [init?.postNumber, init?.profile, refreshInit]
  );

  const launchTrollRace = useCallback(async (variantId?: TrollChaosVariantId) => {
    try {
      await syncServerClock();
      const trollSession = await apiClient.startTroll(init?.todayKey, variantId);
      setScreen({
        kind: 'arena',
        session: { kind: 'troll', trollSession, viewer: init?.profile ?? null },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to start Daily Troll');
    }
  }, [init]);

  const handleTrollComplete = useCallback(
    (data: TrollFinishResponse, trollSession: TrollStartResponse, keyLog: KeyLogEntry[]) => {
      apiClient.trackFunnelEvent('race_finish');
      setResultSeq((s) => s + 1);
      setScreen({
        kind: 'result',
        payload: {
          kind: 'troll',
          data,
          trollSession,
          dayKey: trollSession.dayKey,
          postNumber: trollSession.postNumber ?? init?.postNumber ?? 1,
          sequence: trollSession.sequence,
          keyLog,
          viewer: data.profile ?? init?.profile ?? null,
        },
      });
      void refreshInit();
    },
    [init?.postNumber, init?.profile, refreshInit]
  );

  const launchCustomChallengeRun = useCallback(
    async (challengeId: string, isHostSetup: boolean) => {
      if (!init?.profile) {
        handleRequireLogin();
        return;
      }
      try {
        await syncServerClock();
        const customSession = await apiClient.startCustomChallenge(challengeId, isHostSetup);
        setScreen({
          kind: 'arena',
          session: {
            kind: 'custom-challenge',
            customSession,
            viewer: init.profile,
          },
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to start challenge');
      }
    },
    [handleRequireLogin, init]
  );

  const handleCustomComplete = useCallback(
    (
      data: CustomChallengeFinishPayload,
      customSession: CustomChallengeStartPayload,
      _keyLog: KeyLogEntry[]
    ) => {
      if (data.isDraftSetup && data.passed && data.proposedHostGhost) {
        const g = data.proposedHostGhost;
        setSessionBestDraftGhost((prev) => {
          if (
            !prev ||
            prev.ruleId !== g.ruleId ||
            prev.limitMs !== g.limitMs ||
            prev.sequence.join('') !== g.sequence.join('') ||
            g.timeMs < prev.timeMs
          ) {
            return g;
          }
          return prev;
        });
      }
      setResultSeq((s) => s + 1);
      setScreen({
        kind: 'result',
        payload: {
          kind: 'custom-challenge',
          data,
          customSession,
        },
      });
    },
    []
  );

  const openChallengesHub = useCallback(() => {
    setCustomCreateError(null);
    setHubInitialStep('list');
    navigateScreen({ kind: 'my-challenges' });
    if (init?.profile) {
      void apiClient
        .getCustomQuota()
        .then((res) => setCustomQuota(res.remainingDailyQuota))
        .catch(() => undefined);
    }
  }, [init?.profile, navigateScreen]);

  const launchDraftGhostRun = useCallback(
    async (params: CreateCustomChallengeSubmitParams) => {
      if (!init?.profile) {
        handleRequireLogin();
        return;
      }
      setCustomDraftParams(params);
      setCustomCreateError(null);
      setCustomCreating(true);
      try {
        await syncServerClock();
        const draftSession = await apiClient.startDraftGhostRun({
          mode: params.mode,
          ruleId: params.ruleId,
          limitSec: params.limitSec,
          customLetters: params.customLetters,
          taunts: params.taunts,
        });
        setSessionBestDraftGhost((prev) =>
          prev &&
          prev.ruleId === draftSession.ruleId &&
          prev.limitMs === draftSession.limitMs &&
          prev.sequence.join('') === draftSession.sequence.join('')
            ? prev
            : null
        );
        setScreen({
          kind: 'arena',
          session: {
            kind: 'custom-challenge',
            customSession: draftSession,
            viewer: init.profile,
          },
        });
      } catch (err) {
        setCustomCreateError(
          err instanceof Error ? err.message : 'Unable to start base ghost practice run.'
        );
      } finally {
        setCustomCreating(false);
      }
    },
    [handleRequireLogin, init]
  );

  const handleJoinChallengeByCode = useCallback(async (code: string) => {
    setJoiningCodeLoading(true);
    try {
      const res = await apiClient.getCustomChallengeByCode(code);
      navigateScreen({ kind: 'custom-challenge', view: res.view });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'No challenge found for that code.');
    } finally {
      setJoiningCodeLoading(false);
    }
  }, [navigateScreen]);

  const handleOpenChallengeFromMyList = useCallback(async (challengeId: string) => {
    try {
      const res = await apiClient.getCustomChallenge(challengeId);
      navigateScreen({ kind: 'custom-challenge', view: res.view });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to open challenge.');
    }
  }, [navigateScreen]);

  const handleCreateCustomChallenge = useCallback(
    async (params: CreateCustomChallengeSubmitParams): Promise<boolean> => {
      setCustomCreating(true);
      setCustomCreateError(null);
      try {
        const res = await apiClient.createCustomChallenge(params);
        setCustomQuota(res.view.remainingDailyQuota);
        setCustomDraftParams(null);
        setRecordedDraftGhost(null);
        setSessionBestDraftGhost(null);
        setHubInitialStep('list');
        if (res.view.challenge.status === 'awaiting-host') {
          await launchCustomChallengeRun(res.challengeId, true);
          return false;
        }
        setHubRefreshSeq((n) => n + 1);
        setScreen({ kind: 'custom-challenge', view: res.view });
        showToast({
          appearance: 'success',
          text:
            res.view.challenge.mode === 'live'
              ? 'Live Challenge created! Copy Link or Share below.'
              : res.view.challenge.hostTimeMs !== null
                ? 'Challenge created & live with your base ghost!'
                : 'Challenge created!',
        });
        return true;
      } catch (err) {
        setCustomCreateError(err instanceof Error ? err.message : 'Unable to create challenge.');
        return false;
      } finally {
        setCustomCreating(false);
      }
    },
    [launchCustomChallengeRun]
  );

  const startFriendGhostRace = useCallback(
    async (offer: OfflineFriendOffer, mode: 'race' | 'record') => {
      if (!init?.profile) {
        handleRequireLogin();
        return;
      }
      setGhostLoading(true);
      try {
        let friendGhost: GhostRun | null = null;
        let friendTaunts: FriendTauntConfig | undefined;
        if (mode === 'race') {
          const res = await apiClient.getRoomGhostMatch({
            code: offer.code,
            opponentUserId: offer.friendUserId,
            opponentUsername: offer.friendName,
            opponentAvatarUrl: offer.friendAvatarUrl,
            sequenceMode: offer.sequenceMode,
          });
          friendGhost = res.ghost;
          friendTaunts = res.taunts;
        }
        const seq = generateSequence(offer.sequenceMode);
        setOfflineFriendOffer(null);
        setFriendOpen(false);
        setScreen({
          kind: 'arena',
          session: {
            kind: 'friend-ghost',
            raceKey: `fg_${Date.now()}`,
            code: offer.code ?? 'GHOST',
            friendName: offer.friendName,
            friendGhost,
            mode,
            sequenceMode: offer.sequenceMode,
            sequence: seq,
            viewer: init.profile,
            taunts: friendTaunts,
          },
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to launch friend ghost');
      } finally {
        setGhostLoading(false);
      }
    },
    [handleRequireLogin, init]
  );

  const handleFriendGhostComplete = useCallback(
    (summary: {
      code: string;
      mode: 'race' | 'record';
      sequenceMode: SequenceMode;
      friendName: string;
      friendGhost: GhostRun | null;
      timeMs: number | null;
      won: boolean | null;
      accuracyPct: number;
      completed: boolean;
      sequence: string[];
      keyLog: KeyLogEntry[];
      taunts?: FriendTauntConfig | undefined;
    }) => {
      setResultSeq((s) => s + 1);
      setScreen({
        kind: 'result',
        payload: {
          kind: 'friend-ghost',
          ...summary,
        },
      });
    },
    []
  );

  const handleSoloComplete = useCallback(
    (data: SoloFinishResponse, race: RaceStartResponse, keyLog: KeyLogEntry[]) => {
      apiClient.trackFunnelEvent('race_finish');
      // Immediately patch in-game board & viewer solo status from the finish response
      // so Top 3 and Rankings reflect the new run right away without waiting for a reload.
      setInit((prev) => {
        if (!prev) return prev;
        const boardTab = race.mode === 'solo-daily' ? 'today-solo' : 'sprint';
        const nextBoards = data.updatedBoard
          ? { ...prev.boards, [boardTab]: data.updatedBoard }
          : prev.boards;
        const nextSoloStatus =
          race.mode === 'solo-daily' && data.passed && !data.unverified
            ? {
                ...prev.soloStatus,
                completed: true,
                scoreUnit: data.countdownSprint ? ('letters' as const) : ('ms' as const),
                officialLettersCount: data.countdownSprint
                  ? (data.officialBestCount ?? data.lettersCount ?? data.reachedIndex)
                  : null,
                officialTimeMs: data.countdownSprint
                  ? null
                  : typeof data.officialBestTimeMs === 'number'
                    ? data.officialBestTimeMs
                    : (data.timeMs ?? prev.soloStatus.officialTimeMs),
                passed: true,
                unverified: false,
                rank: data.rank ?? prev.soloStatus.rank,
                totalPlayers: Math.max(data.totalPlayers, prev.soloStatus.totalPlayers),
                percentileFaster: data.percentileFaster ?? prev.soloStatus.percentileFaster,
              }
            : prev.soloStatus;
        return {
          ...prev,
          profile: data.profile ?? prev.profile,
          boards: nextBoards,
          soloStatus: nextSoloStatus,
        };
      });
      setResultSeq((s) => s + 1);
      setScreen({
        kind: 'result',
        payload: {
          kind: 'solo',
          mode: race.mode,
          challengeName: race.challengeName,
          data,
          dayKey: race.dayKey,
          postNumber: race.postNumber ?? init?.postNumber ?? 1,
          sequence: race.sequence,
          keyLog,
          viewer: data.profile ?? init?.profile ?? null,
        },
      });
      void refreshInit();
    },
    [init?.postNumber, init?.profile, refreshInit]
  );

  const handleLiveMatchFound = useCallback(
    async (match: MatchState) => {
      setActiveQueue(null);
      setFriendOpen(false);
      setSharedRoomCode(undefined);
      await syncServerClock();
      let resolvedMatch = match;
      // Only clear title flash & notify presence if player is currently viewing the tab
      if (!isTabHidden()) {
        stopMatchFoundTitleFlash();
        if (resolvedMatch.status === 'ready-check') {
          try {
            const pres = await apiClient.setMatchPresence(resolvedMatch.matchId, false);
            resolvedMatch = pres.match;
          } catch {
            // Keep existing match snapshot
          }
        }
      }
      const existingProfile = init?.profile ?? null;
      if (!existingProfile) {
        const refreshed = await refreshInit();
        if (!refreshed?.profile) return;
        setScreen({
          kind: 'arena',
          session: { kind: 'live-match', match: resolvedMatch, viewer: refreshed.profile },
        });
        return;
      }
      setScreen({
        kind: 'arena',
        session: { kind: 'live-match', match: resolvedMatch, viewer: existingProfile },
      });
    },
    [init, refreshInit]
  );

  const handleLiveMatchComplete = useCallback(
    (
      finalMatch: MatchState,
      reason?: 'cancelled' | 'finished',
      lastRoundKeyLog?: KeyLogEntry[],
      lastRoundSequence?: string[]
    ) => {
      stopMatchFoundTitleFlash();
      if (reason === 'cancelled' || finalMatch.status === 'cancelled') {
        setScreen({ kind: 'home' });
        setHomeTab('1v1');
        if (finalMatch.mode === 'friend') {
          const viewerId = init?.profile?.userId;
          const opp = finalMatch.players.find((p) => p.userId !== viewerId) ?? finalMatch.players[1];
          setOfflineFriendOffer({
            friendUserId: opp?.userId,
            friendName: opp?.username ?? 'Friend',
            friendAvatarUrl: opp?.avatarUrl ?? null,
            sequenceMode: finalMatch.sequenceMode,
          });
          return;
        }
        const viewerId = init?.profile?.userId;
        const viewerWasAway = Boolean(viewerId && finalMatch.awayBy?.[viewerId]);
        if (viewerWasAway) {
          showToast({
            appearance: 'neutral',
            text: 'Match cancelled fairly — you were away for 15s (no loss recorded).',
          });
          return;
        }
        showToast({
          appearance: 'neutral',
          text:
            finalMatch.reason === 'away-timeout'
              ? 'Opponent stayed away (15s) — returned to queue cleanly.'
              : "Opponent didn't show up — returned to queue cleanly.",
        });
        if (finalMatch.queueOrigin === 'ranked' || finalMatch.queueOrigin === 'duel-daily') {
          setActiveQueue(finalMatch.queueOrigin);
        }
        return;
      }

      const viewerId = init?.profile?.userId ?? finalMatch.playerIds[0];
      const streakAfter = finalMatch.streakUpdate?.streak ?? init?.profile?.streak ?? 0;
      apiClient.trackFunnelEvent('race_finish');
      setResultSeq((s) => s + 1);
      setScreen({
        kind: 'result',
        payload: {
          kind: 'match',
          match: finalMatch,
          viewerUserId: viewerId,
          streakAfter,
          postNumber: finalMatch.postNumber ?? init?.postNumber ?? 1,
          lastRoundSequence,
          lastRoundKeyLog,
        },
      });
      void refreshInit();
    },
    [init?.postNumber, init?.profile?.streak, init?.profile?.userId, refreshInit]
  );

  const handleStartRanked = useCallback(() => {
    if (!init?.profile) {
      handleRequireLogin();
      return;
    }
    if (!init.profile.countryChosen) {
      setPendingRankedQueue(true);
      setCountryPickerOpen(true);
      return;
    }
    setActiveQueue('ranked');
  }, [handleRequireLogin, init]);

  const handleStartBotDojo = useCallback(
    async (bot: BotPreset, sequenceMode: SequenceMode, seriesFormat: SeriesFormat) => {
      setLastDojo({ bot, sequenceMode, seriesFormat });
      const fallbackViewer = init?.profile ?? createGuestProfile();
      let dojoSession: BotDojoSession | null = null;
      if (init?.profile) {
        try {
          await syncServerClock();
          const res = await apiClient.startDojo({
            botId: bot.id,
            sequenceMode,
            seriesFormat,
          });
          dojoSession = res.session;
        } catch {
          dojoSession = null;
        }
      }
      setScreen({
        kind: 'arena',
        session: {
          kind: 'bot-dojo',
          bot,
          sequenceMode,
          seriesFormat,
          dojoSession,
          viewer: fallbackViewer,
        },
      });
    },
    [init?.profile]
  );

  const handleJoinCup = useCallback(async () => {
    if (!init?.profile) {
      handleRequireLogin();
      return;
    }
    setCupJoining(true);
    try {
      const view = await apiClient.joinCup(init.todayKey);
      setCup(view);
      showToast({ appearance: 'success', text: "Joined today's Daily Cup!" });
      void refreshInit();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to join Daily Cup.');
    } finally {
      setCupJoining(false);
    }
  }, [handleRequireLogin, init, refreshInit]);

  const handlePlayCupMatch = useCallback(
    async (match: CupMatch) => {
      if (!init?.profile) {
        handleRequireLogin();
        return;
      }
      setCupStartingMatch(true);
      try {
        await syncServerClock();
        const cupSession = await apiClient.startCupMatch(match.matchId, init.todayKey);
        setScreen({
          kind: 'arena',
          session: { kind: 'cup-match', cupSession, viewer: init.profile },
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to start Cup match.');
      } finally {
        setCupStartingMatch(false);
      }
    },
    [handleRequireLogin, init]
  );

  const handleCupComplete = useCallback(
    (
      res: CupFinishMatchResponse,
      summary: {
        bestSplitMs: number;
        avgAccuracyPct: number;
        lastRoundSequence: string[];
        lastRoundKeyLog: KeyLogEntry[];
      }
    ) => {
      setCup(res.cup);
      setResultSeq((s) => s + 1);
      setScreen({
        kind: 'result',
        payload: {
          kind: 'cup',
          response: res,
          viewer: init?.profile ?? createGuestProfile(),
          postNumber: init?.postNumber ?? 1,
          bestSplitMs: summary.bestSplitMs,
          avgAccuracyPct: summary.avgAccuracyPct,
          lastRoundSequence: summary.lastRoundSequence,
          lastRoundKeyLog: summary.lastRoundKeyLog,
        },
      });
      void refreshInit();
    },
    [init?.postNumber, init?.profile, refreshInit]
  );

  const handleRefreshBoards = useCallback(async () => {
    if (!init) return;
    setRefreshingBoards(true);
    try {
      const freshBoards = await apiClient.getBoards(init.postDayKey);
      setInit((prev) => (prev ? { ...prev, boards: freshBoards } : prev));
    } catch {
      showToast('Failed to refresh boards.');
    } finally {
      setRefreshingBoards(false);
    }
  }, [init]);

  const handleUpdatePlayerName = useCallback(async (rawName: string) => {
    const trimmed = rawName.trim();
    if (!trimmed) {
      showToast('Enter a player name.');
      return;
    }
    const res = await apiClient.updatePlayerName(trimmed);
    setInit((prev) => (prev ? { ...prev, profile: res.profile } : prev));
    showToast({ appearance: 'success', text: `Player name set to ${res.profile.username}` });
  }, []);

  // Keep in-game leaderboards fresh when returning to the tab and every 30s while visible on Home
  const initPostDayKey = init?.postDayKey ?? null;
  useEffect(() => {
    if (!initPostDayKey || screen.kind !== 'home') return;
    let active = true;
    let inFlight = false;
    let lastRefreshAt = 0;

    const silentRefresh = () => {
      if (!active || inFlight) return;
      const now = Date.now();
      if (now - lastRefreshAt < 2000) return;
      inFlight = true;
      lastRefreshAt = now;
      void apiClient
        .getBoards(initPostDayKey)
        .then((freshBoards) => {
          if (!active) return;
          setInit((prev) => (prev ? { ...prev, boards: freshBoards } : prev));
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') silentRefresh();
    };
    const onFocus = () => silentRefresh();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') silentRefresh();
    }, 30_000);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [initPostDayKey, screen.kind]);

  const handlePlayTodayNavigation = useCallback(() => {
    if (!init) return;
    setHomeTab('today');
    setScreen({ kind: 'home' });
    if (init.profile) {
      void launchSoloRace('solo-daily');
    }
  }, [init, launchSoloRace]);

  const handleQueueMatched = useCallback(
    (m: MatchState) => {
      void handleLiveMatchFound(m);
    },
    [handleLiveMatchFound]
  );
  const handleQueueCancel = useCallback(() => {
    stopMatchFoundTitleFlash();
    setActiveQueue(null);
  }, []);
  const handleFriendMatched = useCallback(
    (m: MatchState) => {
      setAutoCreateFriendRoom(false);
      void handleLiveMatchFound(m);
    },
    [handleLiveMatchFound]
  );

  if (showWebsite) {
    return (
      <div className="dot-matrix relative min-h-dvh overflow-x-clip bg-[var(--color-bg)] text-ink">
        <AmbientAlphabetBg theme={theme} hidden={!settings.showAmbientBg} dimmed />
        <Suspense fallback={<div className="min-h-dvh bg-[var(--color-bg)]" />}>
          <WebsiteLandingView
            theme={theme}
            audioProfile={audioProfile}
            hapticsEnabled={settings.hapticsEnabled ?? true}
            soundMuted={settings.masterMuted}
            captionsEnabled={settings.captionsEnabled}
            voiceCaption={voiceCaption}
            onToggleSound={toggleSound}
            onToggleTheme={toggleTheme}
            onEnterApp={handleEnterAppFromWebsite}
          />
        </Suspense>
      </div>
    );
  }

  if (loading && !init) {
    return (
      <div className="dot-matrix flex min-h-dvh flex-col items-center justify-center gap-3 bg-[var(--color-bg)] text-ink">
        <Loader2 className="h-7 w-7 animate-spin text-accent" />
        <p className="text-xs font-bold uppercase tracking-wider text-ink-3">Loading AtoZ 1v1...</p>
      </div>
    );
  }

  if (loadError && !init) {
    return (
      <div className="dot-matrix flex min-h-dvh flex-col items-center justify-center gap-3 bg-[var(--color-bg)] p-4 text-center text-ink">
        <p className="text-sm font-bold text-danger">{loadError}</p>
        <button type="button" onClick={() => void refreshInit()} className="btn btn-primary">
          <RefreshCw className="h-4 w-4" />
          Retry
        </button>
      </div>
    );
  }

  if (!init) return null;

  const mergedSeenExplainers: Record<string, boolean> = (() => {
    const dayKey = init.postDayKey;
    const out: Record<string, boolean> = {};
    const srv = init.voiceState?.seenExplainersToday ?? {};
    for (const [k, v] of Object.entries(srv)) {
      if (v) out[k] = true;
    }
    for (const [k, v] of Object.entries(localSeenExplainers)) {
      if (v) out[k] = true;
    }
    for (const rule of RULE_REGISTRY) {
      try {
        if (window.localStorage.getItem(`atoz:voice:explainer:${dayKey}:${rule.ruleId}`) === '1') {
          out[rule.ruleId] = true;
        }
      } catch {
        // ignore storage errors
      }
    }
    return out;
  })();

  const showFriendDialog = Boolean(init.profile) && friendOpen;

  const renderVoiceCaptionBanner = (inArena: boolean) => {
    if (!voiceCaption || !settings.captionsEnabled) return null;
    return (
      <div
        className={
          inArena
            ? 'pointer-events-auto mx-auto w-full max-w-md px-1'
            : 'sticky top-0 z-40 mx-auto w-full max-w-4xl px-3 pt-2'
        }
        data-testid="voice-caption-banner"
      >
        <div
          className={`pointer-events-auto flex items-center gap-2 rounded-2xl border border-accent/40 bg-[var(--color-surface)] font-bold text-ink shadow-md ${
            inArena ? 'px-3 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <MessageSquareQuote className="h-4 w-4 shrink-0 text-accent" />
          <div className="min-w-0 flex-1 leading-snug">
            {voiceCaption.characterName && (
              <span className="mr-1.5 hidden font-mono text-[10px] font-extrabold uppercase tracking-wider text-accent sm:inline">
                {voiceCaption.characterName}:
              </span>
            )}
            <span>{voiceCaption.caption}</span>
          </div>
          {voiceCaption.skippable && (
            <button
              type="button"
              onClick={() => soundEngine.stopActiveVoice()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-black/8 px-2 py-1 font-mono text-[10px] font-extrabold text-ink-2 transition hover:bg-danger/15 hover:text-danger dark:bg-white/10"
              data-testid="caption-skip-btn"
            >
              <SkipForward className="h-3 w-3" />
              Skip
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="dot-matrix relative min-h-dvh overflow-x-hidden bg-[var(--color-bg)] text-ink">
      {activeToast && (
        <div
          className={`fixed top-3 right-3 z-50 flex max-w-sm items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-lg ${
            activeToast.appearance === 'error'
              ? 'border-danger/50 bg-rose-950/96 text-rose-100'
              : activeToast.appearance === 'success'
                ? 'border-win/50 bg-emerald-950/96 text-emerald-100'
                : 'border-accent/40 bg-[var(--color-surface)]/98 text-ink'
          }`}
          role="status"
          data-testid="inapp-toast"
        >
          <span className="flex-1">{activeToast.text}</span>
          <button
            type="button"
            onClick={dismissToast}
            className="rounded p-0.5 opacity-70 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {screen.kind === 'arena' && (
        <AmbientAlphabetBg theme={theme} hidden={!settings.showAmbientBg} dimmed />
      )}

      {/* Auto-Upgrade Ready Banner (strictly inside downloaded mobile app; never on desktop or browser tabs) */}
      {installedMobileApp && updateAvailable && !updateDismissed && screen.kind !== 'arena' && (
        <div
          className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 mx-auto w-full max-w-md px-3 md:bottom-4"
          data-testid="app-update-banner"
        >
          <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-accent/45 bg-[var(--color-surface)] px-3.5 py-2.5 shadow-xl">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
                <RefreshCw className={`h-4 w-4 ${applyingUpdate ? 'animate-spin' : ''}`} />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-ink">
                  Update downloaded &amp; ready
                </div>
                <div className="text-[11px] font-medium text-ink-2">
                  Restart to get the latest version — your stats stay safe.
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={applyingUpdate}
                onClick={handleApplyAppUpdate}
                className="btn btn-primary btn-sm whitespace-nowrap"
                data-testid="app-update-restart-btn"
              >
                {applyingUpdate ? 'Updating...' : 'Restart'}
              </button>
              <button
                type="button"
                onClick={() => setUpdateDismissed(true)}
                className="btn btn-ghost btn-sm px-1.5"
                aria-label="Remind me later"
                title="Later"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Voice / Explainer / Roast / Hype Caption Banner (sticky top outside Arena; in-flow above keyboard inside Arena) */}
      {screen.kind !== 'arena' && renderVoiceCaptionBanner(false)}

      <div className="relative z-10">
        {screen.kind === 'home' && pendingBeatChallenge && (
          <div
            className="mx-auto w-full max-w-3xl px-3.5 pt-2.5 sm:px-6 lg:px-8"
            data-testid="beat-challenge-banner"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-accent/45 bg-accent/10 px-3.5 py-2.5 shadow-sm">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent text-[var(--color-accent-ink)]">
                  <Zap className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-ink sm:text-sm">
                    {pendingBeatChallenge.name} challenged you to beat{' '}
                    <span className="font-mono text-accent">
                      {formatMs(pendingBeatChallenge.timeMs)}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] font-semibold text-ink-2">
                    {pendingBeatChallenge.modeLabel} · Live split-for-split ghost ready
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void launchBeatChallengeRace(pendingBeatChallenge)}
                  className="btn btn-primary btn-sm"
                  data-testid="beat-challenge-start-btn"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Race Ghost Now
                </button>
                <button
                  type="button"
                  onClick={() => setPendingBeatChallenge(null)}
                  className="btn btn-ghost btn-sm px-1.5"
                  aria-label="Dismiss challenge banner"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {screen.kind === 'home' && (
          <HomeView
            init={init}
            livePulse={livePulse}
            cup={cup}
            cupLoading={cupLoading}
            cupJoining={cupJoining}
            cupStartingMatch={cupStartingMatch}
            activeTab={homeTab}
            initialModesSub={initialModesSub}
            onSelectTab={(t) => {
              setHomeTab(t);
              if (t === 'cup') void refreshCup(init.postDayKey);
            }}
            theme={theme}
            onToggleTheme={toggleTheme}
            musicEnabled={isMusicUiEnabled}
            onToggleMusic={handleToggleMusic}
            soundMuted={settings.masterMuted}
            onToggleSound={toggleSound}
            settings={settings}
            audioProfile={audioProfile}
            onUpdateSetting={handleUpdateSetting}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenHowToPlay={() => setHowToPlayOpen(true)}
            onUpdatePlayerName={handleUpdatePlayerName}
            onOpenCountryPicker={() => setCountryPickerOpen(true)}
            onRefreshBoards={() => void handleRefreshBoards()}
            refreshingBoards={refreshingBoards}
            onRefreshCup={() => void refreshCup(init.postDayKey)}
            onJoinCup={() => void handleJoinCup()}
            onPlayCupMatch={(m) => void handlePlayCupMatch(m)}
            onStartSoloDaily={() => void launchSoloRace('solo-daily')}
            onStartDuelDaily={() => setActiveQueue('duel-daily')}
            onStartTwistDaily={() => void launchTwistRace()}
            onStartTrollDaily={() => void launchTrollRace()}
            onStartRanked={handleStartRanked}
            onOpenFriendDuel={() => {
              setSharedRoomCode(undefined);
              setFriendOpen(true);
            }}
            onOpenMyChallenges={openChallengesHub}
            onStartSprint={() => void launchSoloRace('sprint')}
            onStartBotDojo={(bot, seqMode, fmt) => void handleStartBotDojo(bot, seqMode, fmt)}
            onOpenFinalBoards={
              init.isPastDayPost ? () => navigateScreen({ kind: 'final-boards' }) : undefined
            }
            onPlayTodayPost={init.isPastDayPost ? handlePlayTodayNavigation : undefined}
            onRequireLogin={handleRequireLogin}
            onTriggerFeature={handleTriggerFeature}
            onReplayFeatureExplainer={handleReplayFeatureExplainer}
          />
        )}

        {screen.kind === 'final-boards' && (
          <div className="mx-auto w-full max-w-3xl pb-8" data-testid="final-boards-screen">
            <div className="flex items-center justify-end px-3 pt-2 sm:px-6">
              <TopAudioControls
                musicEnabled={isMusicUiEnabled}
                onToggleMusic={handleToggleMusic}
                soundMuted={settings.masterMuted}
                onToggleSound={toggleSound}
                compact
              />
            </div>
            <BoardsView
              boards={init.boards}
              cupSummary={init.cupSummary}
              livePulse={livePulse}
              dayKey={init.postDayKey}
              profile={init.profile}
              rankedStanding={init.rankedStanding}
              initialTab="daily"
              archiveDateLabel={init.postDaily.formattedDate}
              onBack={() => goBackScreen({ kind: 'home' })}
              onHome={goHomeScreen}
              onPlayToday={handlePlayTodayNavigation}
              onRefresh={() => void handleRefreshBoards()}
              refreshing={refreshingBoards}
            />
            {init.todayPostUrl && (
              <div className="mx-auto max-w-3xl px-4 pt-3 pb-4 text-center text-xs text-ink-3">
                Today&apos;s challenge link:{' '}
                <button
                  type="button"
                  onClick={handlePlayTodayNavigation}
                  className="cursor-pointer font-semibold text-accent underline"
                >
                  {init.todayPostUrl}
                </button>
              </div>
            )}
          </div>
        )}

        {screen.kind === 'my-challenges' && (
          <Suspense
            fallback={
              <div className="flex min-h-dvh items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-accent" />
              </div>
            }
          >
            <MyChallengesView
            key={`hub-${hubInitialStep}-${hubRefreshSeq}`}
            loggedIn={Boolean(init.profile)}
            remainingQuota={customQuota}
            creating={customCreating}
            createError={customCreateError}
            joiningCodeLoading={joiningCodeLoading}
            refreshSeq={hubRefreshSeq}
            initialStep={hubInitialStep}
            draftParams={customDraftParams}
            recordedDraftGhost={recordedDraftGhost}
            onRecordDraftGhost={(params) => void launchDraftGhostRun(params)}
            onClearDraft={() => {
              setCustomDraftParams(null);
              setRecordedDraftGhost(null);
              setSessionBestDraftGhost(null);
              setHubInitialStep('list');
            }}
            todayPostUrl={init.todayPostUrl}
            musicEnabled={isMusicUiEnabled}
            onToggleMusic={handleToggleMusic}
            soundMuted={settings.masterMuted}
            onToggleSound={toggleSound}
            onOpenChallenge={(challengeId) => void handleOpenChallengeFromMyList(challengeId)}
            onPlayHostSetupRun={(challengeId) => void launchCustomChallengeRun(challengeId, true)}
            onJoinByCode={handleJoinChallengeByCode}
            onCreateChallenge={handleCreateCustomChallenge}
            onRequireLogin={handleRequireLogin}
            onBack={() => {
              goBackScreen({ kind: 'home' });
              void refreshInit();
            }}
              onHome={() => {
                goHomeScreen();
                void refreshInit();
              }}
            />
          </Suspense>
        )}

        {screen.kind === 'custom-challenge' && (
          <Suspense
            fallback={
              <div className="flex min-h-dvh items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-accent" />
              </div>
            }
          >
            <CustomChallengeViewPanel
            view={screen.view}
            profile={init.profile}
            loggedIn={Boolean(init.profile)}
            initialFocusResults={screen.focusResults}
            todayPostUrl={init.todayPostUrl}
            musicEnabled={isMusicUiEnabled}
            onToggleMusic={handleToggleMusic}
            soundMuted={settings.masterMuted}
            onToggleSound={toggleSound}
            onUpdateView={(nextView) =>
              setScreen({ kind: 'custom-challenge', view: nextView, focusResults: false })
            }
            onPlayRun={(challengeId, isHostSetup) =>
              void launchCustomChallengeRun(challengeId, isHostSetup)
            }
            onJoinedLiveRoom={(roomCode) => {
              setSharedRoomCode(roomCode);
              setFriendOpen(true);
            }}
            onBack={openChallengesHub}
            onHome={goHomeScreen}
            onRequireLogin={handleRequireLogin}
          />
          </Suspense>
        )}

        {screen.kind === 'custom-challenge-missing' && (
          <div
            className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-4 p-4"
            data-testid="custom-challenge-missing-screen"
          >
            <ScreenNavBar onBack={openChallengesHub} onHome={goHomeScreen} />
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <div className="card w-full space-y-3 rounded-2xl p-6">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500/15 text-danger">
                  <Swords className="h-5 w-5" />
                </div>
                <h1 className="text-lg font-extrabold text-ink">Challenge unavailable</h1>
                <p className="text-xs font-medium text-ink-2">
                  This challenge has expired, been removed, or is no longer active.
                </p>
                <button
                  type="button"
                  onClick={openChallengesHub}
                  className="btn btn-primary btn-lg w-full"
                  data-testid="missing-challenge-open-hub-btn"
                >
                  <Swords className="h-4 w-4" />
                  Open Challenges Hub
                </button>
              </div>
            </div>
          </div>
        )}

        {screen.kind === 'arena' && (
          <Suspense
            fallback={
              <div className="flex min-h-dvh items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-accent" />
              </div>
            }
          >
            <ArenaView
            session={screen.session}
            settings={settings}
            theme={theme}
            arenaCaptionBanner={renderVoiceCaptionBanner(true)}
            onToggleTheme={toggleTheme}
            audioProfile={audioProfile}
            onChangeAudio={setAudioProfile}
            musicEnabled={isMusicUiEnabled}
            onToggleMusic={handleToggleMusic}
            soundMuted={settings.masterMuted}
            onToggleSound={toggleSound}
            dailySoloKind={init.daily.solo.kind}
            dailyDuelKind={init.daily.duel.kind}
            seenExplainersToday={mergedSeenExplainers}
            onMarkExplainerSeen={handleMarkExplainerSeen}
            showFirstRaceHint={!firstRaceHintSeen}
            onDismissHint={dismissFirstRaceHint}
            onSoloComplete={handleSoloComplete}
            onLiveMatchComplete={handleLiveMatchComplete}
            onDojoComplete={(summary) => {
              if (screen.session.kind !== 'bot-dojo') return;
              setResultSeq((s) => s + 1);
              setScreen({
                kind: 'result',
                payload: {
                  kind: 'dojo',
                  botName: screen.session.bot.name,
                  botElo: screen.session.bot.elo,
                  ...summary,
                },
              });
            }}
            onCupComplete={handleCupComplete}
            onTwistComplete={handleTwistComplete}
            onTrollComplete={handleTrollComplete}
            onSwitchTrollVariant={(variantId) => void launchTrollRace(variantId)}
            onCustomComplete={handleCustomComplete}
            onFriendGhostComplete={handleFriendGhostComplete}
            onLeaveMidRun={(snapshot) => {
              const s = screen.session;
              const fallbackProfile = init.profile ?? createGuestProfile();
              if (s.kind === 'solo') {
                setResultSeq((n) => n + 1);
                setScreen({
                  kind: 'result',
                  payload: {
                    kind: 'solo',
                    mode: s.race.mode,
                    challengeName: s.race.challengeName,
                    dayKey: s.race.dayKey,
                    postNumber: s.race.postNumber ?? init.postNumber,
                    sequence: snapshot.sequence,
                    keyLog: snapshot.keyLog,
                    viewer: s.viewer ?? init.profile,
                    leftEarly: true,
                    data: {
                      accepted: false,
                      unverified: false,
                      timeMs: null,
                      completed: false,
                      passed: false,
                      limitMs: s.race.limitMs,
                      reachedIndex: snapshot.cursor,
                      totalLetters: snapshot.sequence.length,
                      accuracyPct: snapshot.accuracyPct,
                      isOfficialFirstFinish: false,
                      isPractice: s.race.isPractice,
                      isNewPb: false,
                      rank: null,
                      totalPlayers: init.soloStatus.totalPlayers,
                      percentileFaster: null,
                      streak: fallbackProfile.streak,
                      bestStreak: fallbackProfile.bestStreak,
                      ghostsBeaten: 0,
                      ghostsTotal: s.race.ghosts.length,
                      canShare: false,
                      sharedToday: init.soloStatus.sharedToday,
                      profile: fallbackProfile,
                    },
                  },
                });
                return;
              }
              if (s.kind === 'friend-ghost') {
                setResultSeq((n) => n + 1);
                setScreen({
                  kind: 'result',
                  payload: {
                    kind: 'friend-ghost',
                    code: s.code,
                    mode: s.mode,
                    sequenceMode: s.sequenceMode,
                    friendName: s.friendName,
                    friendGhost: s.friendGhost,
                    timeMs: null,
                    won: s.mode === 'race' ? false : null,
                    accuracyPct: snapshot.accuracyPct,
                    completed: false,
                    sequence: [...snapshot.sequence],
                    keyLog: [...snapshot.keyLog],
                    taunts: s.taunts,
                    leftEarly: true,
                  },
                });
                return;
              }
              if (s.kind === 'bot-dojo') {
                setResultSeq((n) => n + 1);
                setScreen({
                  kind: 'result',
                  payload: {
                    kind: 'dojo',
                    botName: s.bot.name,
                    botElo: s.bot.elo,
                    won: false,
                    playerScore: 0,
                    opponentScore: 0,
                    bestSplitMs: 0,
                    avgAccuracyPct: snapshot.accuracyPct,
                    leftEarly: true,
                  },
                });
                return;
              }
              if (s.kind === 'twist') {
                setResultSeq((n) => n + 1);
                setScreen({
                  kind: 'result',
                  payload: {
                    kind: 'twist',
                    twistSession: s.twistSession,
                    dayKey: s.twistSession.dayKey,
                    postNumber: s.twistSession.postNumber ?? init.postNumber,
                    sequence: snapshot.sequence,
                    keyLog: snapshot.keyLog,
                    viewer: s.viewer ?? init.profile,
                    leftEarly: true,
                    data: {
                      accepted: false,
                      timeMs: null,
                      completed: false,
                      passed: false,
                      beatBoss: false,
                      deadAtLetter: null,
                      bossTargetMs: s.twistSession.bossTargetMs,
                      boss: s.twistSession.boss,
                      twist: s.twistSession.twist,
                      limitMs: s.twistSession.limitMs,
                      reachedIndex: snapshot.cursor,
                      totalLetters: snapshot.sequence.length,
                      accuracyPct: snapshot.accuracyPct,
                      isOfficialFirstFinish: false,
                      isPractice: s.twistSession.isPractice,
                      rank: null,
                      totalPlayers: init.twistStatus.totalPlayers,
                      twistStreak: fallbackProfile.twistStreak ?? 0,
                      bestTwistStreak: fallbackProfile.bestTwistStreak ?? 0,
                      beatenByCount: 0,
                      profile: fallbackProfile,
                    },
                  },
                });
                return;
              }
              if (s.kind === 'troll') {
                setResultSeq((n) => n + 1);
                setScreen({
                  kind: 'result',
                  payload: {
                    kind: 'troll',
                    trollSession: s.trollSession,
                    dayKey: s.trollSession.dayKey,
                    postNumber: s.trollSession.postNumber ?? init.postNumber,
                    sequence: snapshot.sequence,
                    keyLog: snapshot.keyLog,
                    viewer: s.viewer ?? init.profile,
                    leftEarly: true,
                    data: {
                      accepted: false,
                      timeMs: null,
                      rawTypingMs: null,
                      completed: false,
                      passed: false,
                      beatGremlin: false,
                      badgeNewlyUnlocked: false,
                      gremlinTargetMs: s.trollSession.gremlinTargetMs,
                      gremlinLine: 'Tap Play again to face The Gremlin.',
                      pranksSurvived: [],
                      penaltyMs: 0,
                      limitMs: s.trollSession.limitMs,
                      reachedIndex: snapshot.cursor,
                      totalLetters: snapshot.sequence.length,
                      accuracyPct: snapshot.accuracyPct,
                      isOfficialFirstFinish: false,
                      isPractice: s.trollSession.isPractice,
                      rank: null,
                      totalPlayers: init.trollStatus?.totalPlayers ?? 0,
                      trollStreak: fallbackProfile.trollStreak ?? 0,
                      bestTrollStreak: fallbackProfile.bestTrollStreak ?? 0,
                      beatenByCount: init.trollStatus?.beatenByCount ?? 0,
                      profile: fallbackProfile,
                    },
                  },
                });
                return;
              }
              if (s.kind === 'custom-challenge') {
                const cs = s.customSession;
                if (cs.isDraftSetup) {
                  setResultSeq((n) => n + 1);
                  setScreen({
                    kind: 'result',
                    payload: {
                      kind: 'custom-challenge',
                      customSession: cs,
                      leftEarly: true,
                      data: {
                        accepted: false,
                        isHostSetup: true,
                        isDraftSetup: true,
                        timeMs: null,
                        completed: false,
                        passed: false,
                        beatHost: false,
                        deadAtLetter: null,
                        reachedIndex: snapshot.cursor,
                        totalLetters: snapshot.sequence.length,
                        accuracyPct: snapshot.accuracyPct,
                      },
                    },
                  });
                  return;
                }
                void apiClient
                  .getCustomChallenge(cs.challengeId)
                  .then((res) => {
                    setResultSeq((n) => n + 1);
                    setScreen({
                      kind: 'result',
                      payload: {
                        kind: 'custom-challenge',
                        customSession: cs,
                        leftEarly: true,
                        data: {
                          accepted: false,
                          isHostSetup: cs.isHostSetup,
                          timeMs: null,
                          completed: false,
                          passed: false,
                          beatHost: false,
                          deadAtLetter: null,
                          reachedIndex: snapshot.cursor,
                          totalLetters: snapshot.sequence.length,
                          accuracyPct: snapshot.accuracyPct,
                          view: res.view,
                        },
                      },
                    });
                  })
                  .catch(() => openChallengesHub());
              }
            }}
            onExitArena={() => {
              if (screen.session.kind === 'custom-challenge') {
                if (screen.session.customSession.isDraftSetup) {
                  setHubInitialStep('create');
                  setScreen({ kind: 'my-challenges' });
                  return;
                }
                const cid = screen.session.customSession.challengeId;
                void apiClient
                  .getCustomChallenge(cid)
                  .then((res) => setScreen({ kind: 'custom-challenge', view: res.view }))
                  .catch(() => openChallengesHub());
                return;
              }
              if (screen.session.kind === 'cup-match') {
                setHomeTab('cup');
                setScreen({ kind: 'home' });
                void refreshInit();
                return;
              }
              if (screen.session.kind === 'solo' && activeBeatChallenge) {
                setPendingBeatChallenge(activeBeatChallenge);
                setActiveBeatChallenge(null);
              }
              goBackScreen({ kind: 'home' });
              void refreshInit();
            }}
            onGoHome={() => {
              goHomeScreen();
              void refreshInit();
            }}
          />
          </Suspense>
        )}

        {screen.kind === 'result' && (
          <div className="flex min-h-dvh flex-col" data-testid="result-screen">
            <div className="mx-auto w-full max-w-2xl px-3 pt-2 sm:px-5">
              <ScreenNavBar
                onBack={() => {
                  if (screen.payload.kind === 'custom-challenge') {
                    if (screen.payload.data.isDraftSetup) {
                      setHubInitialStep('create');
                      setScreen({ kind: 'my-challenges' });
                      return;
                    }
                    if (screen.payload.data.view) {
                      setScreen({ kind: 'custom-challenge', view: screen.payload.data.view });
                      return;
                    }
                    openChallengesHub();
                    return;
                  }
                  if (screen.payload.kind === 'cup') {
                    setHomeTab('cup');
                    setScreen({ kind: 'home' });
                    return;
                  }
                  goBackScreen({ kind: 'home' });
                  void refreshInit();
                }}
                onHome={() => {
                  goHomeScreen();
                  void refreshInit();
                }}
                rightSlot={
                  <TopAudioControls
                    musicEnabled={isMusicUiEnabled}
                    onToggleMusic={handleToggleMusic}
                    soundMuted={settings.masterMuted}
                    onToggleSound={toggleSound}
                    compact
                  />
                }
              />
            </div>
            <div className="flex-1">
              <Suspense
                fallback={
                  <div className="flex min-h-[240px] items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-accent" />
                  </div>
                }
              >
                <ResultView
                key={resultSeq}
                result={screen.payload}
                theme={theme}
                audioProfile={audioProfile}
                todayPostUrl={init.todayPostUrl}
                activeBeatChallenge={activeBeatChallenge}
                postedResultToday={Boolean(init.postedResultToday)}
                onResultPostedToday={() =>
                  setInit((prev) => (prev ? { ...prev, postedResultToday: true } : prev))
                }
                onRematchReady={(newMatch) => void handleLiveMatchFound(newMatch)}
                onOpenCustomChallenge={(nextView) =>
                  setScreen({ kind: 'custom-challenge', view: nextView })
                }
                sessionBestDraftGhost={sessionBestDraftGhost}
                onConfirmDraftGhost={(ghost) => {
                  setRecordedDraftGhost(ghost);
                  setHubInitialStep('create');
                  setHubRefreshSeq((n) => n + 1);
                  setScreen({ kind: 'my-challenges' });
                  showToast({
                    appearance: 'success',
                    text: 'Base ghost set! Review & click Create Challenge to publish.',
                  });
                }}
                onConfirmExistingHostGhost={async (challengeId, ghost) => {
                  const res = await apiClient.confirmCustomHostGhost({ challengeId, ghost });
                  setCustomQuota(res.view.remainingDailyQuota);
                  setHubRefreshSeq((n) => n + 1);
                  showToast({
                    appearance: 'success',
                    text: 'Challenge open & ready to share!',
                  });
                  setScreen({ kind: 'custom-challenge', view: res.view });
                }}
                onBackToDraftForm={() => {
                  setHubInitialStep('create');
                  setScreen({ kind: 'my-challenges' });
                }}
                onPlayAgain={() => {
                  if (screen.payload.kind === 'solo') {
                    if (activeBeatChallenge) {
                      void launchBeatChallengeRace(activeBeatChallenge);
                    } else {
                      void launchSoloRace(screen.payload.mode);
                    }
                  } else if (screen.payload.kind === 'dojo') {
                    if (lastDojo) {
                      void handleStartBotDojo(
                        lastDojo.bot,
                        lastDojo.sequenceMode,
                        lastDojo.seriesFormat
                      );
                    } else {
                      setScreen({ kind: 'home' });
                    }
                  } else if (screen.payload.kind === 'cup') {
                    const nextCupMatch = screen.payload.response.cup.viewerActiveMatch;
                    if (nextCupMatch && nextCupMatch.p1 && nextCupMatch.p2) {
                      void handlePlayCupMatch(nextCupMatch);
                    } else {
                      setHomeTab('cup');
                      setScreen({ kind: 'home' });
                    }
                  } else if (screen.payload.kind === 'twist') {
                    void launchTwistRace();
                  } else if (screen.payload.kind === 'troll') {
                    void launchTrollRace(screen.payload.trollSession.chaosVariant?.id);
                  } else if (screen.payload.kind === 'custom-challenge') {
                    if (screen.payload.customSession.isDraftSetup && customDraftParams) {
                      void launchDraftGhostRun(customDraftParams);
                    } else {
                      void launchCustomChallengeRun(
                        screen.payload.customSession.challengeId,
                        screen.payload.customSession.isHostSetup
                      );
                    }
                  } else if (screen.payload.kind === 'friend-ghost') {
                    const payload = screen.payload;
                    void startFriendGhostRace(
                      {
                        code: payload.code,
                        friendName: payload.friendName,
                        sequenceMode: payload.sequenceMode ?? 'classic',
                      },
                      payload.mode
                    );
                  } else {
                    const mode = screen.payload.match.mode;
                    if (mode === 'duel-daily') setActiveQueue('duel-daily');
                    else if (mode === 'ranked') setActiveQueue('ranked');
                    else setFriendOpen(true);
                  }
                }}
                onNextOpponent={
                  screen.payload.kind === 'match' &&
                  (screen.payload.match.mode === 'duel-daily' ||
                    screen.payload.match.mode === 'ranked')
                    ? () => {
                        const q: QueueType =
                          screen.payload.kind === 'match' && screen.payload.match.mode === 'ranked'
                            ? 'ranked'
                            : 'duel-daily';
                        setScreen({ kind: 'home' });
                        setHomeTab('1v1');
                        setActiveQueue(q);
                      }
                    : undefined
                }
                onOpenBoards={() => {
                  setScreen({ kind: 'home' });
                  setHomeTab('rankings');
                  void handleRefreshBoards();
                }}
                onBackHome={() => {
                  if (screen.payload.kind === 'cup') {
                    setHomeTab('cup');
                  }
                  setActiveBeatChallenge(null);
                  setScreen({ kind: 'home' });
                  void refreshInit();
                }}
              />
              </Suspense>
            </div>
          </div>
        )}
      </div>

      {init.profile && (
        <>
          <Suspense fallback={null}>
            {Boolean(activeQueue) && (
              <QueueOverlay
                queue={activeQueue}
                userId={init.profile.userId}
                challengeName={activeQueue === 'ranked' ? 'Ranked Best of 3' : init.daily.duel.name}
                audioProfile={audioProfile}
                onMatched={handleQueueMatched}
                onCancel={handleQueueCancel}
                onHome={goHomeScreen}
              />
            )}

            {showFriendDialog && (
              <FriendDuelModal
                open={showFriendDialog}
                userId={init.profile.userId}
                initialJoinCode={sharedRoomCode}
                autoCreate={autoCreateFriendRoom}
                todayPostUrl={init.todayPostUrl}
                audioProfile={audioProfile}
                onMatched={handleFriendMatched}
                onRecordGhostForRoom={(room: FriendRoom) => {
                  setAutoCreateFriendRoom(false);
                  void startFriendGhostRace(
                    {
                      code: room.code,
                      friendName: 'Friend',
                      sequenceMode: room.sequenceMode,
                    },
                    'record'
                  );
                }}
                onClose={() => {
                  setFriendOpen(false);
                  setAutoCreateFriendRoom(false);
                  setSharedRoomCode(undefined);
                }}
                onHome={goHomeScreen}
              />
            )}
          </Suspense>

          {offlineFriendOffer && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs"
              role="dialog"
              aria-modal="true"
              aria-label="Race friend's ghost later"
              data-testid="friend-offline-ghost-modal"
            >
              <div className="glass-bezel w-full max-w-sm">
                <div className="glass-chamber space-y-4 p-5 text-center">
                  <ScreenNavBar
                    onBack={() => setOfflineFriendOffer(null)}
                    onHome={goHomeScreen}
                  />
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider text-accent">
                      <Swords className="h-3.5 w-3.5" />
                      Friend Not Online
                    </div>
                    <h2 className="text-lg font-extrabold text-ink">
                      Race {offlineFriendOffer.friendName}&apos;s ghost later?
                    </h2>
                    <p className="text-xs text-ink-2">
                      The 60s ready lobby ended — race their ghost right now or record yours for when they open the invite.
                    </p>
                  </div>

                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      disabled={ghostLoading}
                      onClick={() => void startFriendGhostRace(offlineFriendOffer, 'race')}
                      className="btn btn-primary w-full"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {ghostLoading
                        ? 'Loading Ghost...'
                        : `Race ${offlineFriendOffer.friendName}'s Ghost`}
                    </button>
                    {offlineFriendOffer.code && (
                      <button
                        type="button"
                        disabled={ghostLoading}
                        onClick={() => void startFriendGhostRace(offlineFriendOffer, 'record')}
                        className="btn btn-secondary w-full"
                      >
                        Set My Ghost for Friend
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {countryPickerOpen && (
            <Suspense fallback={null}>
              <CountryPickerModal
                open={countryPickerOpen}
                profile={init.profile}
                onSaved={(updatedProfile, updatedStanding) => {
                  setInit((prev) =>
                    prev ? { ...prev, profile: updatedProfile, rankedStanding: updatedStanding } : prev
                  );
                  setCountryPickerOpen(false);
                  if (pendingRankedQueue) {
                    setPendingRankedQueue(false);
                    setActiveQueue('ranked');
                  }
                }}
                onClose={() => {
                  setCountryPickerOpen(false);
                  setPendingRankedQueue(false);
                }}
                onHome={goHomeScreen}
              />
            </Suspense>
          )}
        </>
      )}

      {activeFeatureExplainer && (
        <Suspense fallback={null}>
          <FeatureExplainerCard
            feature={activeFeatureExplainer.feature}
            announcerName={
              init.voiceState?.announcerName ?? getDailyAnnouncerForDay(init.postDayKey).name
            }
            soundMuted={settings.masterMuted || !settings.voiceEnabled}
            audioStatus={activeFeatureExplainer.audioStatus}
            onDismiss={handleDismissFeatureExplainer}
          />
        </Suspense>
      )}

      {Boolean(cupCeremony) && (
        <Suspense fallback={null}>
          <CupCeremonyModal
            open={Boolean(cupCeremony)}
            dayKey={cupCeremony?.dayKey ?? init.postDayKey}
            outcome={cupCeremony?.outcome ?? null}
            profile={init.profile}
            audioProfile={audioProfile}
            theme={theme}
            postNumber={init.postNumber}
            todayPostUrl={init.todayPostUrl}
            onClose={() => setCupCeremony(null)}
            onHome={goHomeScreen}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onHome={goHomeScreen}
            theme={theme}
            onToggleTheme={toggleTheme}
            audioProfile={audioProfile}
            onChangeAudio={setAudioProfile}
            settings={settings}
            onUpdateSetting={handleUpdateSetting}
            onSelectMusicTrack={handleSelectMusicTrack}
            profile={init.profile}
            onUpdatePlayerName={handleUpdatePlayerName}
            onOpenCountryPicker={() => setCountryPickerOpen(true)}
            onToggleShowRankFlair={(next) => {
              setInit((prev) =>
                prev?.profile
                  ? { ...prev, profile: { ...prev.profile, showRankFlair: next } }
                  : prev
              );
              void apiClient
                .updatePreferences({ showRankFlair: next })
                .then((res) => {
                  if (res.profile) {
                    setInit((prev) => (prev ? { ...prev, profile: res.profile } : prev));
                  }
                })
                .catch(() => showToast('Failed to update flair preference.'));
            }}
            onToggleChallengeLeadAlerts={(next) => {
              setInit((prev) =>
                prev?.profile
                  ? { ...prev, profile: { ...prev.profile, challengeLeadAlerts: next } }
                  : prev
              );
              void apiClient
                .updatePreferences({ challengeLeadAlerts: next })
                .then((res) => {
                  if (res.profile) {
                    setInit((prev) => (prev ? { ...prev, profile: res.profile } : prev));
                  }
                })
                .catch(() => showToast('Failed to update challenge alert preference.'));
            }}
            onRestoreSyncedProfile={({ profile: restoredProfile, settings: restoredSettings }) => {
              setInit((prev) => (prev ? { ...prev, profile: restoredProfile } : prev));
              if (restoredSettings?.keyboardSkin) {
                handleUpdateSetting('keyboardSkin', restoredSettings.keyboardSkin);
              }
              if (restoredSettings?.keyboardCapShape) {
                handleUpdateSetting('keyboardCapShape', restoredSettings.keyboardCapShape);
              }
              if (restoredSettings?.keyboardFinish) {
                handleUpdateSetting('keyboardFinish', restoredSettings.keyboardFinish);
              }
              if (restoredSettings?.keyboardLighting) {
                handleUpdateSetting('keyboardLighting', restoredSettings.keyboardLighting);
              }
              if (typeof restoredSettings?.captionsEnabled === 'boolean') {
                handleUpdateSetting('captionsEnabled', restoredSettings.captionsEnabled);
              }
              if (typeof restoredSettings?.musicEnabled === 'boolean') {
                handleUpdateSetting('musicEnabled', restoredSettings.musicEnabled);
              }
              if (restoredSettings?.musicTrackId) {
                handleSelectMusicTrack(restoredSettings.musicTrackId);
              }
              showToast({
                appearance: 'success',
                text: `Restored ${restoredProfile.username} (${restoredProfile.streak}d streak · ${restoredProfile.rating} Elo)`,
              });
              void refreshInit();
            }}
            updateAvailable={installedMobileApp && Boolean(updateAvailable)}
            applyingUpdate={applyingUpdate}
            onCheckForUpdates={installedMobileApp ? handleCheckForUpdates : undefined}
            onApplyAppUpdate={installedMobileApp ? handleApplyAppUpdate : undefined}
          />
        </Suspense>
      )}
      {howToPlayOpen && (
        <Suspense fallback={null}>
          <HowToPlayModal
            open={howToPlayOpen}
            onClose={handleCloseHowToPlay}
            daily={init.daily}
            twist={init.twistStatus.twist}
          />
        </Suspense>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
