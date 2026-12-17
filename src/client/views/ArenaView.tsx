import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bot,
  Check,
  Flame,
  Ghost,
  Home,
  Loader2,
  Moon,
  Play,
  RotateCcw,
  SkipForward,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  resolveCountdownFrameState,
  type AudioDebugEntry,
  type CountdownSchedule,
} from '../../shared/audioScheduler';
import { generatePresetBotSchedule } from '../../shared/bots';
import { LIVE_MATCH_CONFIG, MATCH_EMOTES } from '../../shared/config';
import { computeGhostCursorAtElapsed } from '../../shared/ghosts';
import {
  QWERTY_ROWS,
  isKeyGuideAllowed,
  remapPhysicalKeyForDisplayedRows,
  resolveEffectiveQwertyRows,
} from '../../shared/qwertyLayout';
import {
  advanceReadyAndCountdownState,
  createInterRoundBreakState,
  getCountdownNumber,
  markPlayerReadyInState,
  type ReadyCountdownState,
} from '../../shared/readyStateMachine';
import {
  applyRuleGatePlaybackState,
  applyRuleGateSequenceFinished,
  applyRuleGateSkip,
  applyRuleGateStep,
  createRuleGateState,
  resolveReadyScreenKeyAction,
  type RuleGateSource,
  type RuleGateState,
} from '../../shared/ruleGate';
import { ALPHABET, generateSequence } from '../../shared/sequences';
import {
  TROLL_ABCD_FLIP_MS,
  TROLL_BLACKOUT_BLINK_MS,
  TROLL_CHAOS_VARIANTS,
  TROLL_COLOR_LIE_MS,
  TROLL_DECOY_MS,
  TROLL_DRUNK_TILT_MS,
  TROLL_FAKE_FINISH_MS,
  TROLL_FAKE_GO_HOLD_MS,
  TROLL_FAKE_GO_PENALTY_MS,
  TROLL_FREEZE_MS,
  TROLL_GHOST_KEY_MS,
  TROLL_MEME_WORDING_MS,
  TROLL_MIRROR_MS,
  TROLL_ROW_FLIP_MS,
  TROLL_SHAKE_MS,
  TROLL_SHUFFLE_MS,
  TROLL_SLOW_MOTION_MS,
  TROLL_TINY_TEXT_MS,
  TROLL_UPSIDE_DOWN_MS,
  buildTrollKeyDisplayMap,
  buildTrollMistakeRoast,
  flipRowsTopBottom,
  getAbcdQwertyRows,
  getDailyTrollVariant,
  scrambleQwertyRows,
  toMockingCase,
} from '../../shared/troll';
import { isTwistDesktopKeyboardDisabled } from '../../shared/twists';
import { getRuleById, resolveRuleIdByModeAndLegacyKind } from '../../shared/rules';
import type {
  AudioProfile,
  BotDojoRoundResult,
  BotDojoSession,
  BotPreset,
  CupFinishMatchResponse,
  CupStartMatchResponse,
  CustomChallengeMode,
  CustomChallengeRecordedGhost,
  CustomChallengeRuleId,
  CustomChallengeView,
  DuelDailyKind,
  FriendTauntConfig,
  GameSettings,
  GhostRun,
  InputIntegrityTelemetry,
  KeyLogEntry,
  MatchEmote,
  MatchState,
  PlayerProfile,
  RaceInputMode,
  RaceStartResponse,
  SequenceMode,
  SeriesFormat,
  SoloDailyKind,
  SoloFinishResponse,
  ThemeMode,
  TrollChaosVariantId,
  TrollFinishResponse,
  TrollPrankSpec,
  TrollStartResponse,
  TwistFinishResponse,
  TwistStartResponse,
} from '../../shared/types';
import { AvatarBadge, AvatarCircle } from '../components/AvatarBadge';
import { KeyRibbon } from '../components/KeyRibbon';
import { RoundBreakPanel, type RoundBreakUiProps } from '../components/RoundBreakPanel';
import { RoundResultOverlay } from '../components/RoundResultOverlay';
import { TopAudioControls } from '../components/TopAudioControls';
import { apiClient, getServerNowMs } from '../engine/apiClient';
import { soundEngine, type ExplainerPlaybackState } from '../engine/soundEngine';
import { triggerHaptic } from '../utils/haptics';
import type { KeyboardPointerMeta } from '../utils/keyboardHitTest';
import {
  isTabHidden,
  startMatchFoundTitleFlash,
  stopMatchFoundTitleFlash,
} from '../utils/tabMatchAlert';
import {
  beginRace,
  computeAccuracy,
  createTypingState,
  extractKeyboardEventLetter,
  extractLetter,
  FALSE_START_STUN_MS,
  formatLimitSeconds,
  formatMs,
  MISTAKE_STUN_MS,
  processTypingKey,
  type TypingState,
} from '../engine/typingEngine';

export type CustomChallengeStartPayload = {
  raceId: string;
  challengeId: string;
  mode?: CustomChallengeMode | undefined;
  canonicalRuleId?: string | undefined;
  explainerClipId?: string | undefined;
  isHostSetup: boolean;
  isDraftSetup?: boolean | undefined;
  ruleId: CustomChallengeRuleId;
  ruleLabel: string;
  ruleDescription: string;
  sequence: string[];
  limitMs: number;
  clickOnly: boolean;
  suddenDeath: boolean;
  blackoutImmediate: boolean;
  mirrored: boolean;
  hostUsername: string;
  hostTimeMs?: number | null | undefined;
  hostGhost: GhostRun | null;
  taunts?: FriendTauntConfig | undefined;
};

export type CustomChallengeFinishPayload = {
  accepted: boolean;
  reason?: string | undefined;
  unverified?: boolean | undefined;
  isHostSetup: boolean;
  isDraftSetup?: boolean | undefined;
  isHostReplay?: boolean | undefined;
  hostReclaimedCrown?: boolean | undefined;
  tookLead?: boolean | undefined;
  timeMs: number | null;
  rawTimeMs?: number | null | undefined;
  overLimit?: boolean | undefined;
  completed: boolean;
  passed: boolean;
  beatHost: boolean;
  deadAtLetter: string | null;
  reachedIndex: number;
  totalLetters: number;
  accuracyPct: number;
  proposedHostGhost?: CustomChallengeRecordedGhost | undefined;
  view?: CustomChallengeView | undefined;
};

export type ArenaSession =
  | {
      kind: 'solo';
      race: RaceStartResponse;
      viewer?: PlayerProfile | null | undefined;
    }
  | {
      kind: 'live-match';
      match: MatchState;
      viewer: PlayerProfile;
    }
  | {
      kind: 'bot-dojo';
      bot: BotPreset;
      sequenceMode: SequenceMode;
      seriesFormat: SeriesFormat;
      dojoSession?: BotDojoSession | null | undefined;
      viewer: PlayerProfile;
    }
  | {
      kind: 'cup-match';
      cupSession: CupStartMatchResponse;
      viewer: PlayerProfile;
    }
  | {
      kind: 'twist';
      twistSession: TwistStartResponse;
      viewer?: PlayerProfile | null | undefined;
    }
  | {
      kind: 'troll';
      trollSession: TrollStartResponse;
      viewer?: PlayerProfile | null | undefined;
    }
  | {
      kind: 'custom-challenge';
      customSession: CustomChallengeStartPayload;
      viewer: PlayerProfile;
    }
  | {
      kind: 'friend-ghost';
      raceKey: string;
      code: string;
      friendName: string;
      friendGhost: GhostRun | null;
      mode: 'race' | 'record';
      sequenceMode: SequenceMode;
      sequence: string[];
      viewer: PlayerProfile;
      taunts?: FriendTauntConfig | undefined;
    };

type ArenaViewProps = {
  session: ArenaSession;
  settings: GameSettings;
  theme: ThemeMode;
  onToggleTheme: () => void;
  audioProfile: AudioProfile;
  onChangeAudio: (audio: AudioProfile) => void;
  musicEnabled: boolean;
  onToggleMusic: () => void;
  soundMuted: boolean;
  onToggleSound: () => void;
  dailySoloKind?: SoloDailyKind | undefined;
  dailyDuelKind?: DuelDailyKind | undefined;
  seenExplainersToday?: Partial<Record<string, boolean>> | undefined;
  onMarkExplainerSeen?: ((ruleId: string) => void) | undefined;
  showFirstRaceHint: boolean;
  onDismissHint: () => void;
  onSoloComplete: (
    res: SoloFinishResponse,
    race: RaceStartResponse,
    keyLog: KeyLogEntry[]
  ) => void;
  onLiveMatchComplete: (
    finalMatch: MatchState,
    reason?: 'cancelled' | 'finished',
    lastRoundKeyLog?: KeyLogEntry[],
    lastRoundSequence?: string[]
  ) => void;
  onDojoComplete: (summary: {
    won: boolean;
    playerScore: number;
    opponentScore: number;
    bestSplitMs: number;
    avgAccuracyPct: number;
  }) => void;
  onCupComplete: (
    res: CupFinishMatchResponse,
    summary: {
      bestSplitMs: number;
      avgAccuracyPct: number;
      lastRoundSequence: string[];
      lastRoundKeyLog: KeyLogEntry[];
    }
  ) => void;
  onTwistComplete: (
    res: TwistFinishResponse,
    twistSession: TwistStartResponse,
    keyLog: KeyLogEntry[]
  ) => void;
  onTrollComplete?: (
    res: TrollFinishResponse,
    trollSession: TrollStartResponse,
    keyLog: KeyLogEntry[]
  ) => void;
  onCustomComplete?: (
    res: CustomChallengeFinishPayload,
    customSession: CustomChallengeStartPayload,
    keyLog: KeyLogEntry[]
  ) => void;
  onFriendGhostComplete?: (summary: {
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
  }) => void;
  onLeaveMidRun?: (snapshot: {
    sequence: string[];
    keyLog: KeyLogEntry[];
    cursor: number;
    mistakes: number;
    accuracyPct: number;
  }) => void;
  onExitArena: () => void;
  onGoHome?: (() => void) | undefined;
  onSwitchTrollVariant?: ((variantId: TrollChaosVariantId) => void) | undefined;
  arenaCaptionBanner?: ReactNode | undefined;
};

type RoundRunnerProps = ArenaViewProps & {
  liveMatch: MatchState | null;
  setLiveMatch: (m: MatchState) => void;
  cupSessionState: CupStartMatchResponse | null;
  setCupSessionState: (next: CupStartMatchResponse) => void;
  dojoSessionState: BotDojoSession | null;
  setDojoSessionState: (next: BotDojoSession) => void;
  dojoRound: number;
  dojoPlayerScore: number;
  dojoBotScore: number;
  dojoBanner: string | null;
  dojoLocalBreakState: ReadyCountdownState | null;
  setDojoLocalBreakState: (next: ReadyCountdownState | null) => void;
  dojoLocalResults: BotDojoRoundResult[];
  onAdvanceLocalDojoRound: (
    wonRound: boolean,
    splitMs: number,
    accPct: number,
    botMs: number,
    completed: boolean,
    playerCursor: number,
    botCursor: number
  ) => void;
  onDojoGuestComplete: (summary: {
    won: boolean;
    playerScore: number;
    opponentScore: number;
    bestSplitMs: number;
    avgAccuracyPct: number;
  }) => void;
  cupRound: number;
  cupPlayerScore: number;
  cupOppScore: number;
  cupBanner: string | null;
  cupSubmitting: boolean;
  cupSubmitError: string | null;
  onRetryCupSubmit: (() => void) | undefined;
};

function ArenaRoundRunner({
  session,
  liveMatch,
  setLiveMatch,
  cupSessionState,
  setCupSessionState,
  dojoSessionState,
  setDojoSessionState,
  dojoRound,
  dojoPlayerScore,
  dojoBotScore,
  dojoBanner,
  dojoLocalBreakState,
  setDojoLocalBreakState,
  dojoLocalResults,
  onAdvanceLocalDojoRound,
  cupRound,
  cupPlayerScore,
  cupOppScore,
  cupBanner,
  cupSubmitting,
  cupSubmitError,
  onRetryCupSubmit,
  settings,
  theme,
  onToggleTheme,
  audioProfile,
  musicEnabled,
  onToggleMusic,
  soundMuted,
  onToggleSound,
  dailySoloKind,
  dailyDuelKind,
  seenExplainersToday,
  onMarkExplainerSeen,
  showFirstRaceHint,
  onDismissHint,
  onSoloComplete,
  onLiveMatchComplete,
  onDojoComplete,
  onCupComplete,
  onTwistComplete,
  onTrollComplete,
  onCustomComplete,
  onFriendGhostComplete,
  onLeaveMidRun,
  onExitArena,
  onGoHome,
  onSwitchTrollVariant,
  arenaCaptionBanner,
}: RoundRunnerProps) {
  const activeCup =
    session.kind === 'cup-match' ? (cupSessionState ?? session.cupSession) : null;
  const activeDojo =
    session.kind === 'bot-dojo' ? (dojoSessionState ?? session.dojoSession ?? null) : null;

  const cupRoundSpec = useMemo(() => {
    if (!activeCup) return null;
    return (
      activeCup.roundsData.find((r) => r.roundNumber === cupRound) ??
      activeCup.roundsData[0] ??
      null
    );
  }, [activeCup, cupRound]);

  const initialSeq = useMemo(() => {
    if (session.kind === 'solo') return session.race.sequence;
    if (session.kind === 'live-match') return liveMatch?.sequence ?? session.match.sequence;
    if (session.kind === 'cup-match') return cupRoundSpec?.sequence ?? generateSequence('classic');
    if (session.kind === 'twist') return session.twistSession.sequence;
    if (session.kind === 'troll') return session.trollSession.sequence;
    if (session.kind === 'custom-challenge') return session.customSession.sequence;
    if (session.kind === 'friend-ghost') return session.sequence;
    if (activeDojo) return activeDojo.sequence;
    return generateSequence(session.sequenceMode);
  }, [activeDojo, cupRoundSpec?.sequence, liveMatch?.sequence, session]);

  const initialMatchStatus =
    session.kind === 'live-match' ? (liveMatch?.status ?? session.match.status) : null;
  const initialCupStatus =
    session.kind === 'cup-match' ? (activeCup?.sessionStatus ?? 'ready') : null;
  const initialDojoStatus =
    session.kind === 'bot-dojo'
      ? activeDojo
        ? activeDojo.status
        : (dojoLocalBreakState?.status ?? 'ready')
      : null;

  const [typingState, setTypingState] = useState<TypingState>(() => {
    const startsInCountdown =
      (session.kind === 'solo' && session.race.serverStartAt !== null) ||
      (session.kind === 'live-match' &&
        (initialMatchStatus === 'countdown' || initialMatchStatus === 'racing')) ||
      (session.kind === 'cup-match' &&
        (initialCupStatus === 'countdown' || initialCupStatus === 'racing')) ||
      (session.kind === 'bot-dojo' &&
        (initialDojoStatus === 'countdown' || initialDojoStatus === 'racing'));
    return createTypingState(initialSeq, startsInCountdown ? 'countdown' : 'ready');
  });

  const [soloStartAtMs, setSoloStartAtMs] = useState<number | null>(() =>
    session.kind === 'solo' ? session.race.serverStartAt : null
  );
  const [dojoStartAtMs, setDojoStartAtMs] = useState<number | null>(() =>
    session.kind === 'bot-dojo' && !activeDojo && dojoLocalBreakState?.status === 'countdown'
      ? dojoLocalBreakState.roundStartAt
      : null
  );
  const [startingGo, setStartingGo] = useState(false);
  const [readyActionPending, setReadyActionPending] = useState(false);
  const [readyLeftSec, setReadyLeftSec] = useState(() =>
    session.kind === 'live-match' && session.match.mode === 'friend' ? 60 : 30
  );

  const [countdownNum, setCountdownNum] = useState<number>(3);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [realtimeRivalCursor, setRealtimeRivalCursor] = useState(0);
  const [botGhostCursor, setBotGhostCursor] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);
  const [stunRatio, setStunRatio] = useState(0);
  const [wrongLetter, setWrongLetter] = useState<string | null>(null);
  const [recentHitLetter, setRecentHitLetter] = useState<string | null>(null);
  const [hitKey, setHitKey] = useState(0);
  const [comboCount, setComboCount] = useState(0);
  const [liveSplitMs, setLiveSplitMs] = useState<number | null>(null);
  const [liveSplitLabel, setLiveSplitLabel] = useState<string>('vs PB');
  const [activeEmotes, setActiveEmotes] = useState<
    Record<string, { emote: MatchEmote; seq: number }>
  >({});
  const [emoteCoolingDown, setEmoteCoolingDown] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [waitingOpponentBanner, setWaitingOpponentBanner] = useState<string | null>(null);
  const [clickOnlyBlockedBanner, setClickOnlyBlockedBanner] = useState<string | null>(null);
  const clickOnlyBannerTimerRef = useRef<number | null>(null);
  const clickOnlyVoiceCooldownRef = useRef<number>(0);
  const usedPointerInputRef = useRef(false);
  const usedKeyboardInputRef = useRef(false);
  const usedTouchPointerRef = useRef(false);
  const usedMousePointerRef = useRef(false);
  const untrustedEventsCountRef = useRef(0);
  const activeKeyDownPerfRef = useRef<Map<string, number>>(new Map());
  const keyHoldDurationsMsRef = useRef<number[]>([]);
  const activePointerDownPerfRef = useRef<Map<number, number>>(new Map());
  const pointerHoldDurationsMsRef = useRef<number[]>([]);
  const pointerCenterOffsetsRef = useRef<number[]>([]);

  const buildInputIntegrityTelemetry = useCallback((): InputIntegrityTelemetry => {
    const webdriverDetected =
      typeof navigator !== 'undefined' &&
      Boolean((navigator as { webdriver?: boolean }).webdriver);
    const hasKb = usedKeyboardInputRef.current;
    const hasTouch = usedTouchPointerRef.current;
    const hasMouse = usedMousePointerRef.current;
    const modalityCount = (hasKb ? 1 : 0) + (hasTouch ? 1 : 0) + (hasMouse ? 1 : 0);
    const pointerTypeSummary: InputIntegrityTelemetry['pointerTypeSummary'] =
      modalityCount > 1
        ? 'mixed'
        : hasKb
          ? 'keyboard'
          : hasTouch
            ? 'touch'
            : hasMouse
              ? 'mouse'
              : undefined;
    return {
      ...(webdriverDetected ? { webdriverDetected: true } : {}),
      ...(untrustedEventsCountRef.current > 0
        ? { untrustedEvents: untrustedEventsCountRef.current }
        : {}),
      ...(keyHoldDurationsMsRef.current.length > 0
        ? { keyHoldDurationsMs: [...keyHoldDurationsMsRef.current] }
        : {}),
      ...(pointerHoldDurationsMsRef.current.length > 0
        ? { pointerHoldDurationsMs: [...pointerHoldDurationsMsRef.current] }
        : {}),
      ...(pointerCenterOffsetsRef.current.length > 0
        ? { pointerCenterOffsets: [...pointerCenterOffsetsRef.current] }
        : {}),
      ...(pointerTypeSummary ? { pointerTypeSummary } : {}),
    };
  }, []);
  const [submittedTimeMs, setSubmittedTimeMs] = useState<number | null>(null);
  const [tooEarlyFlash, setTooEarlyFlash] = useState(false);
  const tooEarlyTimerRef = useRef<number | null>(null);

  // Daily Troll ("The Gremlin") visual/input prank state
  const [fakeGoLabel, setFakeGoLabel] = useState<string | null>(null);
  const [fakeGoPenaltyMs, setFakeGoPenaltyMs] = useState(0);
  const [trollBanner, setTrollBanner] = useState<string | null>(null);
  const [trollFrozen, setTrollFrozen] = useState(false);
  const [trollShuffleActive, setTrollShuffleActive] = useState(false);
  const [trollUpsideDown, setTrollUpsideDown] = useState(false);
  const [trollGhostKey, setTrollGhostKey] = useState(false);
  const [trollMirror, setTrollMirror] = useState(false);
  const [trollBlackoutBlink, setTrollBlackoutBlink] = useState(false);
  const [trollKeySwapPair, setTrollKeySwapPair] = useState<[string, string] | null>(null);
  const [trollInvisibleLetter, setTrollInvisibleLetter] = useState(false);
  const [trollDecoyLetter, setTrollDecoyLetter] = useState<string | null>(null);
  const [trollFakeFinish, setTrollFakeFinish] = useState(false);
  const [trollShake, setTrollShake] = useState(false);
  const [trollTinyText, setTrollTinyText] = useState(false);
  const [trollColorLie, setTrollColorLie] = useState(false);
  const [trollSlowMotion, setTrollSlowMotion] = useState(false);
  const [trollAbcdActive, setTrollAbcdActive] = useState(false);
  const [trollRowFlipActive, setTrollRowFlipActive] = useState(false);
  const [trollMemeCapsActive, setTrollMemeCapsActive] = useState(false);
  const [trollDrunkTiltActive, setTrollDrunkTiltActive] = useState(false);
  const [trollMockingRoast, setTrollMockingRoast] = useState(false);
  const [trollTapScrambleLeft, setTrollTapScrambleLeft] = useState(0);
  const [trollChaosSeq, setTrollChaosSeq] = useState(0);

  // ?audiodebug=1 / ?ruledebug=1 overlay state
  const audioDebugEnabled = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('audiodebug') === '1';
    } catch {
      return false;
    }
  }, []);
  const ruleDebugEnabled = useMemo(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('ruledebug') === '1';
    } catch {
      return false;
    }
  }, []);
  const [audioDebugEntries, setAudioDebugEntries] = useState<AudioDebugEntry[]>([]);

  // v0.0.18 Section 4: Key guide is NEVER shown in scored play; only in Practice when explicitly toggled on.
  const isPracticeSession =
    session.kind === 'bot-dojo' ||
    (session.kind === 'solo' && Boolean(session.race.isPractice)) ||
    (session.kind === 'twist' && Boolean(session.twistSession.isPractice)) ||
    (session.kind === 'troll' && Boolean(session.trollSession.isPractice));
  const showKeyGuide = isKeyGuideAllowed({
    isPracticeMode: isPracticeSession,
    practiceKeyGuideEnabled: Boolean(settings.practiceKeyGuide),
  });

  // v0.0.17 new rule mechanics + Trash Talk mute state
  const requireShift = session.kind === 'solo' && Boolean(session.race.requireShift);
  const typoTaxMs = session.kind === 'solo' ? (session.race.typoTaxMs ?? 0) : 0;
  const memoryFlashMs = session.kind === 'solo' ? (session.race.memoryFlashMs ?? 0) : 0;
  const countdownSprint = session.kind === 'solo' && Boolean(session.race.countdownSprint);
  const isTugOfWar =
    session.kind === 'live-match' &&
    Boolean(liveMatch?.tugOfWar ?? liveMatch?.duelKind === 'tug-of-war');
  const isStealMode =
    session.kind === 'live-match' &&
    Boolean(liveMatch?.stealOnMistake ?? liveMatch?.duelKind === 'steal');
  const isPressureMode =
    session.kind === 'live-match' &&
    Boolean(liveMatch?.pressureShrink ?? liveMatch?.duelKind === 'pressure');
  const isBo7Mixed = session.kind === 'live-match' && Boolean(liveMatch?.mixedBo7);
  const isHandicapMode =
    session.kind === 'live-match' &&
    Boolean(liveMatch?.handicapEnabled || liveMatch?.duelKind === 'handicap');

  const [shiftLocked, setShiftLocked] = useState(false);
  const shiftLockedRef = useRef(false);
  const [shiftHintBanner, setShiftHintBanner] = useState<string | null>(null);
  const [stealBanner, setStealBanner] = useState<string | null>(null);
  const [trashTalkMuted, setTrashTalkMuted] = useState(() => soundEngine.getTrashTalkMuted());
  const friendIntroPlayedRef = useRef(false);

  const handleToggleShift = useCallback(() => {
    setShiftLocked((prev) => {
      const next = !prev;
      shiftLockedRef.current = next;
      return next;
    });
    setShiftHintBanner(null);
  }, []);

  const handleToggleTrashMute = useCallback(() => {
    const next = !trashTalkMuted;
    soundEngine.setTrashTalkMuted(next);
    setTrashTalkMuted(next);
    if (next) {
      soundEngine.stopActiveVoice();
    }
  }, [trashTalkMuted]);

  const trollVariant = useMemo(() => {
    if (session.kind !== 'troll') return null;
    return session.trollSession.chaosVariant ?? getDailyTrollVariant(session.trollSession.dayKey);
  }, [session]);

  const trollShuffledRows = useMemo(() => {
    if (session.kind !== 'troll') return undefined;
    return scrambleQwertyRows(
      `troll-shuffle:${session.trollSession.dayKey}:${trollVariant?.id ?? 'base'}:s${trollChaosSeq}`
    );
  }, [session, trollChaosSeq, trollVariant?.id]);

  const dojoBotSchedule = useMemo(() => {
    if (session.kind !== 'bot-dojo') return null;
    if (activeDojo) return activeDojo.botSchedule;
    return generatePresetBotSchedule(
      session.bot,
      session.sequenceMode,
      initialSeq.length,
      `guest_r${dojoRound}`
    );
  }, [activeDojo, dojoRound, initialSeq.length, session]);

  const typingRef = useRef(typingState);
  const soloStartRef = useRef<number | null>(soloStartAtMs);
  const dojoStartRef = useRef<number | null>(dojoStartAtMs);
  const submittedRef = useRef(false);
  const submitInFlightRef = useRef(false);
  const startingGoRef = useRef(false);
  const terminalNotifiedRef = useRef(false);
  const lastProgressSentAtRef = useRef(0);
  const lastProgressIdxRef = useRef(0);
  const countdownBeepRef = useRef<number | null>(null);
  const last5BeepRef = useRef<number | null>(null);
  const pendingRetryRef = useRef<(() => Promise<void>) | null>(null);
  const comboRef = useRef(0);
  const hapticsEnabledRef = useRef(settings.hapticsEnabled ?? true);
  useEffect(() => {
    hapticsEnabledRef.current = settings.hapticsEnabled ?? true;
  }, [settings.hapticsEnabled]);
  const lastHitPerfRef = useRef<number | null>(null);
  const gapSumRef = useRef(0);
  const gapCountRef = useRef(0);
  const emoteSeqRef = useRef(0);
  const tauntPlayedRef = useRef(false);
  const lastRoundKeyLogRef = useRef<KeyLogEntry[]>([]);
  const hitFlashSeqRef = useRef(0);

  // Daily Troll runtime refs
  const fakeGoStartedPerfRef = useRef<number | null>(null);
  const fakeGoUntilPerfRef = useRef<number | null>(null);
  const fakeGoResolvedRef = useRef(false);
  const fakeGoPenaltyRef = useRef(0);
  const triggeredPranksRef = useRef(new Set<string>());
  const detourInsertedRef = useRef(false);
  const detourKeyIdxRef = useRef<number | null>(null);
  const trollFreezeUntilPerfRef = useRef(0);
  const trollShuffleUntilPerfRef = useRef(0);
  const trollUpsideDownUntilPerfRef = useRef(0);
  const trollGhostKeyUntilPerfRef = useRef(0);
  const trollMirrorUntilPerfRef = useRef(0);
  const trollBlackoutBlinkUntilPerfRef = useRef(0);
  const trollInvisibleUntilPerfRef = useRef(0);
  const trollDecoyUntilPerfRef = useRef(0);
  const trollFakeFinishUntilPerfRef = useRef(0);
  const trollShakeUntilPerfRef = useRef(0);
  const trollTinyTextUntilPerfRef = useRef(0);
  const trollColorLieUntilPerfRef = useRef(0);
  const trollSlowMotionUntilPerfRef = useRef(0);
  const trollAbcdUntilPerfRef = useRef(0);
  const trollRowFlipUntilPerfRef = useRef(0);
  const trollMemeCapsUntilPerfRef = useRef(0);
  const trollDrunkTiltUntilPerfRef = useRef(0);
  const trollMockingUntilPerfRef = useRef(0);
  const trollTapScrambleRemainingRef = useRef(0);
  const trollKeySwapRemainingRef = useRef(0);
  const trollKeySwapPairRef = useRef<[string, string] | null>(null);
  const trollDoubleTapPendingRef = useRef<string | null>(null);

  // Frame-accurate audio-clock countdown refs
  const audioCountdownScheduleRef = useRef<CountdownSchedule | null>(null);
  const audioCountdownCancelRef = useRef<
    ((opts?: { preserveGo?: boolean | undefined }) => void) | null
  >(null);
  const audioDebugLoggedStepsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    void soundEngine.preloadAllAudioReady();
  }, []);

  useEffect(() => {
    typingRef.current = typingState;
  }, [typingState]);

  // Lobby/Menu music plays smoothly on READY & Finished screens; in Countdown/Racing it switches to Battle Mode if enabled, else fades silent
  useEffect(() => {
    const mode =
      typingState.phase === 'ready' || typingState.phase === 'finished' ? 'menu' : 'battle';
    soundEngine.setMusicContext(mode, typingState.phase === 'finished' ? 600 : 350);
    if (typingState.phase === 'ready') {
      void soundEngine.ensureCountdownVoiceReady(2500);
    }
  }, [typingState.phase]);

  const lastBreakSyncAtRef = useRef(0);
  const watchdogForceFiredRef = useRef<number | null>(null);
  const breakRoundSoundPlayedRef = useRef(false);
  const cupSessionGoneRef = useRef(false);
  const cupActiveMatchId = activeCup?.match.matchId ?? null;
  useEffect(() => {
    cupSessionGoneRef.current = false;
  }, [cupActiveMatchId]);

  const enterCountdownIfNeeded = useCallback((seq: string[]) => {
    if (typingRef.current.phase === 'countdown' || typingRef.current.phase === 'racing') {
      return;
    }
    if (
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement.tagName === 'BUTTON'
    ) {
      document.activeElement.blur();
    }
    const cd = createTypingState(seq, 'countdown');
    typingRef.current = cd;
    setTypingState(cd);
  }, []);

  const cupRoundStartAt = activeCup?.roundStartAt ?? null;
  const dojoRoundStartAt = activeDojo?.roundStartAt ?? null;
  const liveRoundStartAt = liveMatch?.roundStartAt ?? null;

  // Schedule entire countdown on AudioContext.currentTime in one burst when entering countdown
  useEffect(() => {
    if (typingState.phase === 'countdown') {
      countdownBeepRef.current = -1;
      audioDebugLoggedStepsRef.current.clear();
      const stepCount =
        session.kind === 'live-match' ||
        (session.kind === 'cup-match' && cupRound > 1) ||
        (session.kind === 'bot-dojo' && dojoRound > 1)
          ? 5
          : 3;
      const isServerTimed =
        session.kind === 'solo' ||
        session.kind === 'live-match' ||
        (session.kind === 'cup-match' && cupRoundStartAt !== null) ||
        (session.kind === 'bot-dojo' && dojoRoundStartAt !== null);
      const targetMs =
        session.kind === 'solo'
          ? soloStartRef.current
          : session.kind === 'live-match'
            ? (liveRoundStartAt ?? session.match.roundStartAt)
            : session.kind === 'cup-match'
              ? (cupRoundStartAt ?? 0)
              : dojoRoundStartAt !== null
                ? dojoRoundStartAt
                : dojoStartRef.current;
      const nowRef = isServerTimed ? getServerNowMs() : Date.now();
      const remMs = targetMs && targetMs > 0 ? targetMs - nowRef : null;
      // If slow network or mid-countdown page reload cut into the countdown, let server clock tick directly
      if (remMs !== null && remMs < stepCount * 1000 - 450) {
        audioCountdownScheduleRef.current = null;
        audioCountdownCancelRef.current = null;
        return undefined;
      }
      const scheduled = soundEngine.scheduleCountdownAudio({
        stepCount,
        profile: audioProfile,
        leadInSec: 0.15,
      });
      if (scheduled) {
        audioCountdownScheduleRef.current = scheduled.schedule;
        audioCountdownCancelRef.current = scheduled.cancel;
      } else {
        audioCountdownScheduleRef.current = null;
        audioCountdownCancelRef.current = null;
      }
      return () => {
        // When transitioning cleanly from 'countdown' -> 'racing', preserve the "GO!"
        // voice clip & SFX so they finish playing instead of getting chopped off!
        const enteringRace = typingRef.current.phase === 'racing';
        audioCountdownCancelRef.current?.({ preserveGo: enteringRace });
        audioCountdownCancelRef.current = null;
        audioCountdownScheduleRef.current = null;
      };
    }
    return undefined;
  }, [
    audioProfile,
    cupRound,
    cupRoundStartAt,
    dojoRound,
    dojoRoundStartAt,
    liveRoundStartAt,
    session,
    typingState.phase,
  ]);

  // Canonical ruleId resolution for READY screens (Solo, 1v1, Twist, Troll, Cup, Custom)
  const activeRuleId = useMemo<string | null>(() => {
    if (session.kind === 'solo') {
      if (session.race.mode !== 'solo-daily') return null;
      return (
        session.race.ruleId ??
        resolveRuleIdByModeAndLegacyKind('solo', dailySoloKind ?? 'beat-the-clock') ??
        'solo:beat-the-clock'
      );
    }
    if (session.kind === 'live-match') {
      const m = liveMatch ?? session.match;
      if (m.ruleId) return m.ruleId;
      return m.mode === 'duel-daily'
        ? (resolveRuleIdByModeAndLegacyKind('1v1', dailyDuelKind ?? 'random-letters') ??
            'duel:random-letters')
        : 'duel:ranked';
    }
    if (session.kind === 'twist') {
      return (
        session.twistSession.ruleId ??
        resolveRuleIdByModeAndLegacyKind('twist', session.twistSession.twist.id) ??
        null
      );
    }
    if (session.kind === 'troll') {
      return session.trollSession.ruleId ?? 'troll:gremlin';
    }
    if (session.kind === 'cup-match' && cupRound === 1) {
      return 'cup:daily';
    }
    if (session.kind === 'custom-challenge') {
      return (
        session.customSession.canonicalRuleId ??
        resolveRuleIdByModeAndLegacyKind('custom', session.customSession.ruleId) ??
        null
      );
    }
    return null;
  }, [cupRound, dailyDuelKind, dailySoloKind, liveMatch, session]);

  const activeRuleDef = useMemo(
    () => (activeRuleId ? getRuleById(activeRuleId) : undefined),
    [activeRuleId]
  );

  // Full list of rule IDs for this session (supports 2-rule combo challenges like Typo Tax + Relay 52)
  const activeRuleIds = useMemo<string[]>(() => {
    const raw: string[] = [];
    if (session.kind === 'solo' && Array.isArray(session.race.ruleIds)) {
      raw.push(...session.race.ruleIds);
    } else if (session.kind === 'live-match' && Array.isArray((liveMatch ?? session.match).ruleIds)) {
      raw.push(...((liveMatch ?? session.match).ruleIds ?? []));
    }
    if (activeRuleId && !raw.includes(activeRuleId)) {
      raw.unshift(activeRuleId);
    }
    return raw.filter((id) => Boolean(getRuleById(id)));
  }, [activeRuleId, liveMatch, session]);

  // Unique per-day seen key: dayKey + challenge id (handled by parent seenExplainersToday keyed per day)
  const ruleSeenKey = useMemo<string | null>(() => {
    if (activeRuleIds.length === 0) return null;
    if (session.kind === 'custom-challenge') {
      return `custom:${session.customSession.challengeId}`;
    }
    return activeRuleIds.join('+');
  }, [activeRuleIds, session]);

  const [voicePlaying, setVoicePlaying] = useState(() => soundEngine.isVoicePlaying());
  const [hearRulesStatus, setHearRulesStatus] = useState<'idle' | ExplainerPlaybackState>('idle');
  const [ruleAutoPlay, setRuleAutoPlay] = useState<RuleGateState | null>(null);
  const [roundOverlay, setRoundOverlay] = useState<{
    key: string;
    roundNumber: number;
    outcome: 'win' | 'lose' | 'draw';
    selfTimeMs: number | null;
    oppTimeMs: number | null;
    oppName: string;
    selfScore: number;
    oppScore: number;
  } | null>(null);

  const ruleAutoPlayCancelledRef = useRef(false);
  const triggerStartGoRef = useRef<(() => Promise<void>) | null>(null);
  const triggerBreakOrReadyRef = useRef<(() => Promise<void>) | null>(null);
  const shownRoundOverlayKeysRef = useRef<Set<string>>(new Set());
  const roundOverlayTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return soundEngine.subscribeVoicePlaying(setVoicePlaying);
  }, []);

  useEffect(() => {
    return () => {
      if (roundOverlayTimerRef.current !== null) {
        window.clearTimeout(roundOverlayTimerRef.current);
        roundOverlayTimerRef.current = null;
      }
      if (tooEarlyTimerRef.current !== null) {
        window.clearTimeout(tooEarlyTimerRef.current);
        tooEarlyTimerRef.current = null;
      }
      if (clickOnlyBannerTimerRef.current !== null) {
        window.clearTimeout(clickOnlyBannerTimerRef.current);
        clickOnlyBannerTimerRef.current = null;
      }
    };
  }, []);

  const isVoiceMutedForRules =
    audioProfile === 'mute' ||
    settings.masterMuted ||
    !settings.voiceEnabled ||
    settings.voiceVolume <= 0.01;

  const startRuleCardPlayback = useCallback(
    (ruleIds: string[], source: RuleGateSource, options?: { startReady?: boolean }) => {
      if (ruleIds.length === 0) return;
      ruleAutoPlayCancelledRef.current = false;
      const startReady = Boolean(options?.startReady);
      const voiceOff = startReady || isVoiceMutedForRules;

      setRuleAutoPlay(createRuleGateState(ruleIds, { voiceOff, source, startReady }));

      if (startReady) {
        setHearRulesStatus('idle');
        return;
      }
      if (voiceOff) {
        setHearRulesStatus('fallback');
        return;
      }

      setHearRulesStatus('loading');
      soundEngine.unlockFromGesture();
      void soundEngine
        .playRuleExplainerSequence(ruleIds, {
          skippable: true,
          suppressCaption: true,
          loadTimeoutMs: 3000,
          onPlaybackState: (pbState) => {
            if (ruleAutoPlayCancelledRef.current) return;
            setHearRulesStatus(pbState);
            setRuleAutoPlay((prev) => applyRuleGatePlaybackState(prev, pbState));
          },
          onStep: (idx) => {
            if (!ruleAutoPlayCancelledRef.current) {
              setRuleAutoPlay((prev) => applyRuleGateStep(prev, idx));
            }
          },
        })
        .then((outcomes) => {
          if (ruleAutoPlayCancelledRef.current) return;
          const anyPlayed = outcomes.some((o) => o.ok);
          setHearRulesStatus(anyPlayed ? 'idle' : 'fallback');
          // Rule card stays on screen with big Start button — never auto-start countdown.
          setRuleAutoPlay((prev) => applyRuleGateSequenceFinished(prev, outcomes));
        });
    },
    [isVoiceMutedForRules]
  );

  // Show the rule card and play today's rule clip(s) once per day per challenge.
  // Never auto-starts the countdown when voice ends, is skipped, or falls back to Captions only.
  useEffect(() => {
    if (!ruleSeenKey || activeRuleIds.length === 0 || tauntPlayedRef.current) return;
    const isOnReadyScreen =
      typingState.phase === 'ready' ||
      (session.kind === 'live-match' && initialMatchStatus === 'ready-check');
    if (!isOnReadyScreen) return;

    const alreadySeen =
      Boolean(seenExplainersToday?.[ruleSeenKey]) ||
      (activeRuleId ? Boolean(seenExplainersToday?.[activeRuleId]) : false);
    tauntPlayedRef.current = true;
    if (alreadySeen) {
      if (session.kind === 'cup-match' && cupRound === 1) {
        queueMicrotask(() => {
          startRuleCardPlayback(activeRuleIds, 'entry', { startReady: true });
        });
      }
      return;
    }

    onMarkExplainerSeen?.(ruleSeenKey);
    if (activeRuleId && activeRuleId !== ruleSeenKey) {
      onMarkExplainerSeen?.(activeRuleId);
    }

    queueMicrotask(() => {
      startRuleCardPlayback(activeRuleIds, 'entry');
    });
  }, [
    activeRuleId,
    activeRuleIds,
    cupRound,
    initialMatchStatus,
    onMarkExplainerSeen,
    ruleSeenKey,
    seenExplainersToday,
    session.kind,
    startRuleCardPlayback,
    typingState.phase,
  ]);

  const handleSkipRuleAutoPlay = useCallback(() => {
    ruleAutoPlayCancelledRef.current = true;
    soundEngine.unlockFromGesture();
    soundEngine.stopActiveVoice();
    setHearRulesStatus('idle');
    // Stop voice and keep the rule card + Start button on screen.
    setRuleAutoPlay((prev) => applyRuleGateSkip(prev));
  }, []);

  const handleStartFromRuleCard = useCallback(() => {
    ruleAutoPlayCancelledRef.current = true;
    soundEngine.unlockFromGesture();
    soundEngine.stopActiveVoice();
    setHearRulesStatus('idle');
    if (session.kind === 'live-match') {
      void triggerBreakOrReadyRef.current?.();
      return;
    }
    setRuleAutoPlay(null);
    void triggerStartGoRef.current?.();
  }, [session.kind]);

  const handleSkipRoundOverlay = useCallback(() => {
    if (roundOverlayTimerRef.current !== null) {
      window.clearTimeout(roundOverlayTimerRef.current);
      roundOverlayTimerRef.current = null;
    }
    soundEngine.stopActiveVoice();
    setRoundOverlay(null);
  }, []);

  // Friend Ghost READY screen auto-plays friend's Intro Taunt unless muted
  useEffect(() => {
    if (
      session.kind !== 'friend-ghost' ||
      session.mode !== 'race' ||
      typingState.phase !== 'ready' ||
      friendIntroPlayedRef.current
    ) {
      return;
    }
    const introId = session.taunts?.introId;
    if (!introId) return;
    friendIntroPlayedRef.current = true;
    void soundEngine.playFriendTauntById(introId, session.friendName, session.taunts?.customNote);
  }, [session, typingState.phase]);

  const handleHearRules = useCallback(() => {
    if (activeRuleIds.length === 0) return;
    startRuleCardPlayback(activeRuleIds, 'hear-rules');
  }, [activeRuleIds, startRuleCardPlayback]);

  const handleSkipVoice = useCallback(() => {
    ruleAutoPlayCancelledRef.current = true;
    soundEngine.stopActiveVoice();
    setHearRulesStatus('idle');
    setRuleAutoPlay((prev) => applyRuleGateSkip(prev));
  }, []);

  useEffect(() => {
    soloStartRef.current = soloStartAtMs;
  }, [soloStartAtMs]);

  useEffect(() => {
    dojoStartRef.current = dojoStartAtMs;
  }, [dojoStartAtMs]);

  const viewerUserId =
    session.kind === 'live-match' ||
    session.kind === 'bot-dojo' ||
    session.kind === 'cup-match' ||
    session.kind === 'custom-challenge' ||
    session.kind === 'friend-ghost'
      ? session.viewer.userId
      : session.kind === 'twist' || session.kind === 'troll'
        ? (session.viewer?.userId ?? 'player')
        : 'solo';
  const selfHandicapMs =
    isHandicapMode && liveMatch ? Math.max(0, liveMatch.handicapMsByUser?.[viewerUserId] ?? 0) : 0;

  const limitMs =
    session.kind === 'solo'
      ? session.race.limitMs
      : session.kind === 'live-match'
        ? (liveMatch?.roundLimitMs ?? session.match.roundLimitMs)
        : session.kind === 'cup-match'
          ? (activeCup?.limitMs ?? session.cupSession.limitMs)
          : session.kind === 'bot-dojo'
            ? (activeDojo?.limitMs ?? 35_000)
            : session.kind === 'twist'
              ? session.twistSession.limitMs
              : session.kind === 'troll'
                ? session.trollSession.limitMs
                : session.kind === 'custom-challenge'
                  ? session.customSession.limitMs
                  : 30_000;

  const showEmoteBubble = useCallback((userId: string, emote: MatchEmote) => {
    const seq = ++emoteSeqRef.current;
    setActiveEmotes((prev) => ({ ...prev, [userId]: { emote, seq } }));
    window.setTimeout(() => {
      setActiveEmotes((prev) => {
        if (prev[userId]?.seq !== seq) return prev;
        const copy = { ...prev };
        delete copy[userId];
        return copy;
      });
    }, 2200);
  }, []);

  const handleTerminalLiveMatch = useCallback(
    (finalMatch: MatchState, reason: 'cancelled' | 'finished') => {
      if (terminalNotifiedRef.current) return;
      terminalNotifiedRef.current = true;
      if (reason === 'finished') {
        soundEngine.playFinish(audioProfile);
        triggerHaptic('finish', hapticsEnabledRef.current);
      }
      onDismissHint();
      onLiveMatchComplete(
        finalMatch,
        reason,
        lastRoundKeyLogRef.current,
        typingRef.current.sequence
      );
    },
    [audioProfile, onDismissHint, onLiveMatchComplete]
  );

  const submitSoloAttempt = useCallback(
    async (stateSnapshot: TypingState, timedOut: boolean) => {
      if (session.kind !== 'solo' || submittedRef.current) return;
      submittedRef.current = true;
      lastRoundKeyLogRef.current = stateSnapshot.keyLog;

      const exec = async () => {
        if (submitInFlightRef.current) return;
        submitInFlightRef.current = true;
        setSubmitting(true);
        setSubmitError(null);
        try {
          const inputMode: RaceInputMode =
            usedKeyboardInputRef.current && usedPointerInputRef.current
              ? 'mixed'
              : usedKeyboardInputRef.current
                ? 'keyboard'
                : 'pointer';
          const res = await apiClient.finishSoloRace({
            raceId: session.race.raceId,
            mode: session.race.mode,
            keyLog: stateSnapshot.keyLog,
            mistakes: stateSnapshot.mistakes,
            falseStarted: stateSnapshot.falseStarted,
            timedOut,
            practiceGuideUsed: showKeyGuide,
            inputMode,
            inputIntegrity: buildInputIntegrityTelemetry(),
          });
          if (res.timeMs !== null) {
            setSubmittedTimeMs(res.timeMs);
          }
          soundEngine.playFinish(audioProfile);
        triggerHaptic('finish', hapticsEnabledRef.current);
          onDismissHint();
          onSoloComplete(res, session.race, stateSnapshot.keyLog);
        } catch (err) {
          setSubmitError(
            err instanceof Error
              ? err.message
              : 'Network error while saving official score. Tap Retry.'
          );
        } finally {
          submitInFlightRef.current = false;
          setSubmitting(false);
        }
      };

      pendingRetryRef.current = exec;
      await exec();
    },
    [audioProfile, buildInputIntegrityTelemetry, onDismissHint, onSoloComplete, session, showKeyGuide]
  );

  const submitTwistAttempt = useCallback(
    async (stateSnapshot: TypingState, timedOut: boolean, deadAtLetter?: string | null) => {
      if (session.kind !== 'twist' || submittedRef.current) return;
      submittedRef.current = true;
      lastRoundKeyLogRef.current = stateSnapshot.keyLog;

      const exec = async () => {
        if (submitInFlightRef.current) return;
        submitInFlightRef.current = true;
        setSubmitting(true);
        setSubmitError(null);
        try {
          const inputMode: RaceInputMode =
            usedKeyboardInputRef.current && usedPointerInputRef.current
              ? 'mixed'
              : usedKeyboardInputRef.current
                ? 'keyboard'
                : 'pointer';
          const res = await apiClient.finishTwist({
            raceId: session.twistSession.raceId,
            keyLog: stateSnapshot.keyLog,
            mistakes: stateSnapshot.mistakes,
            falseStarted: stateSnapshot.falseStarted,
            timedOut,
            deadAtLetter: deadAtLetter ?? null,
            practiceGuideUsed: showKeyGuide,
            inputMode,
            inputIntegrity: buildInputIntegrityTelemetry(),
          });
          soundEngine.playFinish(audioProfile);
        triggerHaptic('finish', hapticsEnabledRef.current);
          onDismissHint();
          onTwistComplete(res, session.twistSession, stateSnapshot.keyLog);
        } catch (err) {
          setSubmitError(
            err instanceof Error
              ? err.message
              : 'Network error while saving Twist run. Tap Retry.'
          );
        } finally {
          submitInFlightRef.current = false;
          setSubmitting(false);
        }
      };

      pendingRetryRef.current = exec;
      await exec();
    },
    [audioProfile, buildInputIntegrityTelemetry, onDismissHint, onTwistComplete, session, showKeyGuide]
  );

  const submitLiveMatchRound = useCallback(
    async (stateSnapshot: TypingState, timedOut: boolean) => {
      if (session.kind !== 'live-match' || !liveMatch || submittedRef.current) return;
      submittedRef.current = true;
      lastRoundKeyLogRef.current = stateSnapshot.keyLog;

      const exec = async () => {
        setSubmitting(true);
        setSubmitError(null);
        try {
          const inputMode: RaceInputMode =
            usedKeyboardInputRef.current && usedPointerInputRef.current
              ? 'mixed'
              : usedKeyboardInputRef.current
                ? 'keyboard'
                : 'pointer';
          const res = await apiClient.finishMatchRound({
            matchId: liveMatch.matchId,
            round: liveMatch.currentRound,
            keyLog: stateSnapshot.keyLog,
            falseStarted: stateSnapshot.falseStarted,
            timedOut,
            inputMode,
            inputIntegrity: buildInputIntegrityTelemetry(),
          });
          setLiveMatch(res.match);
          const opp = res.match.players.find((p) => p.userId !== viewerUserId);
          if (opp) {
            const resolvedOppCursor =
              res.match.submissions?.[opp.userId]?.cursor ??
              (res.match.status === 'round-over'
                ? res.match.roundHistory[res.match.roundHistory.length - 1]?.players?.[opp.userId]?.cursor
                : res.match.lastProgressIndex?.[opp.userId]);
            if (typeof resolvedOppCursor === 'number') {
              if (opp.isBot) setBotGhostCursor(resolvedOppCursor);
              else setRealtimeRivalCursor(resolvedOppCursor);
            }
          }
          const resolvedSelfTime =
            res.match.submissions?.[viewerUserId]?.validTimeMs ??
            res.match.roundHistory[res.match.roundHistory.length - 1]?.players?.[viewerUserId]?.validTimeMs ??
            null;
          if (resolvedSelfTime !== null) {
            setSubmittedTimeMs(resolvedSelfTime);
          }
          if (res.match.status === 'finished') {
            handleTerminalLiveMatch(res.match, 'finished');
          } else if (res.match.status === 'cancelled') {
            handleTerminalLiveMatch(res.match, 'cancelled');
          } else if (res.match.status !== 'round-over') {
            setWaitingOpponentBanner('Submitted! Waiting for opponent...');
          }
        } catch (err) {
          setSubmitError(
            err instanceof Error ? err.message : 'Network error submitting round. Tap Retry.'
          );
        } finally {
          setSubmitting(false);
        }
      };

      pendingRetryRef.current = exec;
      await exec();
    },
    [
      buildInputIntegrityTelemetry,
      handleTerminalLiveMatch,
      liveMatch,
      session.kind,
      setLiveMatch,
      viewerUserId,
    ]
  );

  const submitCupRoundAttempt = useCallback(
    async (stateSnapshot: TypingState, timedOut: boolean) => {
      if (session.kind !== 'cup-match' || !activeCup || submittedRef.current) return;
      submittedRef.current = true;
      lastRoundKeyLogRef.current = stateSnapshot.keyLog;

      const exec = async () => {
        setSubmitting(true);
        setSubmitError(null);
        try {
          const inputMode: RaceInputMode =
            usedKeyboardInputRef.current && usedPointerInputRef.current
              ? 'mixed'
              : usedKeyboardInputRef.current
                ? 'keyboard'
                : 'pointer';
          const res = await apiClient.finishCupRound({
            dayKey: activeCup.cupDayKey,
            matchId: activeCup.match.matchId,
            round: cupRound,
            keyLog: stateSnapshot.keyLog,
            falseStarted: stateSnapshot.falseStarted,
            timedOut,
            practiceGuideUsed: showKeyGuide,
            inputMode,
            inputIntegrity: buildInputIntegrityTelemetry(),
          });
          if (res.finished && res.finishResponse) {
            soundEngine.playFinish(audioProfile);
        triggerHaptic('finish', hapticsEnabledRef.current);
            onDismissHint();
            const rr = res.session.roundResults ?? [];
            const validTimes = rr
              .map((r) => r.playerTimeMs ?? activeCup.limitMs)
              .filter((t) => Number.isFinite(t));
            const avgAcc =
              rr.length > 0
                ? Math.round((rr.reduce((sum, r) => sum + r.playerAccuracyPct, 0) / rr.length) * 10) /
                  10
                : computeAccuracy(stateSnapshot.cursor, stateSnapshot.mistakes);
            onCupComplete(res.finishResponse, {
              bestSplitMs: validTimes.length > 0 ? Math.min(...validTimes) : activeCup.limitMs,
              avgAccuracyPct: avgAcc,
              lastRoundSequence: stateSnapshot.sequence,
              lastRoundKeyLog: stateSnapshot.keyLog,
            });
          } else {
            const lastRes = res.session.roundResults?.[res.session.roundResults.length - 1];
            if (lastRes?.playerTimeMs !== null && lastRes?.playerTimeMs !== undefined) {
              setSubmittedTimeMs(lastRes.playerTimeMs);
            }
            if (lastRes?.oppCursor !== undefined) {
              setBotGhostCursor(lastRes.oppCursor);
            }
            soundEngine.playRoundEnd(Boolean(lastRes?.won), audioProfile);
            setCupSessionState(res.session);
          }
        } catch (err) {
          setSubmitError(
            err instanceof Error ? err.message : 'Network error submitting Cup round. Tap Retry.'
          );
        } finally {
          setSubmitting(false);
        }
      };

      pendingRetryRef.current = exec;
      await exec();
    },
    [
      activeCup,
      audioProfile,
      buildInputIntegrityTelemetry,
      cupRound,
      onCupComplete,
      onDismissHint,
      session.kind,
      setCupSessionState,
      showKeyGuide,
    ]
  );

  const submitDojoRoundAttempt = useCallback(
    async (stateSnapshot: TypingState, timedOut: boolean) => {
      if (session.kind !== 'bot-dojo' || submittedRef.current) return;
      submittedRef.current = true;
      lastRoundKeyLogRef.current = stateSnapshot.keyLog;

      if (!activeDojo && dojoBotSchedule) {
        const completed = !timedOut && stateSnapshot.cursor >= stateSnapshot.sequence.length;
        const lastKeyMs = stateSnapshot.keyLog[stateSnapshot.keyLog.length - 1]?.[1];
        const rawTime =
          completed && stateSnapshot.startTimeMs !== null && stateSnapshot.finishTimeMs !== null
            ? Math.max(100, lastKeyMs ?? Math.round(stateSnapshot.finishTimeMs - stateSnapshot.startTimeMs))
            : session.bot.targetMs;
        if (completed) {
          setSubmittedTimeMs(rawTime);
        }
        setBotGhostCursor(stateSnapshot.sequence.length);
        const wonRound = completed && rawTime <= dojoBotSchedule.totalMs;
        const acc = computeAccuracy(stateSnapshot.cursor, stateSnapshot.mistakes);
        soundEngine.playRoundEnd(wonRound, audioProfile);
        onAdvanceLocalDojoRound(
          wonRound,
          rawTime,
          acc,
          dojoBotSchedule.totalMs,
          completed,
          stateSnapshot.cursor,
          stateSnapshot.sequence.length
        );
        return;
      }

      if (!activeDojo) return;
      const exec = async () => {
        setSubmitting(true);
        setSubmitError(null);
        try {
          const res = await apiClient.finishDojoRound({
            dojoId: activeDojo.dojoId,
            round: dojoRound,
            keyLog: stateSnapshot.keyLog,
            falseStarted: stateSnapshot.falseStarted,
            timedOut,
          });
          if (res.finished && res.summary) {
            soundEngine.playFinish(audioProfile);
        triggerHaptic('finish', hapticsEnabledRef.current);
            onDismissHint();
            onDojoComplete(res.summary);
          } else {
            const lastRes = res.session.roundResults[res.session.roundResults.length - 1];
            if (lastRes?.playerTimeMs !== null && lastRes?.playerTimeMs !== undefined) {
              setSubmittedTimeMs(lastRes.playerTimeMs);
            }
            if (lastRes?.botCursor !== undefined) {
              setBotGhostCursor(lastRes.botCursor);
            }
            soundEngine.playRoundEnd(Boolean(lastRes?.won), audioProfile);
            setDojoSessionState(res.session);
          }
        } catch (err) {
          setSubmitError(
            err instanceof Error ? err.message : 'Network error submitting round. Tap Retry.'
          );
        } finally {
          setSubmitting(false);
        }
      };

      pendingRetryRef.current = exec;
      await exec();
    },
    [
      activeDojo,
      audioProfile,
      dojoBotSchedule,
      dojoRound,
      onAdvanceLocalDojoRound,
      onDismissHint,
      onDojoComplete,
      session,
      setDojoSessionState,
    ]
  );

  const submitTrollAttempt = useCallback(
    async (stateSnapshot: TypingState, timedOut: boolean) => {
      if (session.kind !== 'troll' || submittedRef.current) return;
      submittedRef.current = true;

      const exec = async () => {
        if (submitInFlightRef.current) return;
        submitInFlightRef.current = true;
        setSubmitting(true);
        setSubmitError(null);
        try {
          const inputMode: RaceInputMode =
            usedKeyboardInputRef.current && usedPointerInputRef.current
              ? 'mixed'
              : usedKeyboardInputRef.current
                ? 'keyboard'
                : 'pointer';
          const res = await apiClient.finishTroll({
            raceId: session.trollSession.raceId,
            keyLog: stateSnapshot.keyLog,
            mistakes: stateSnapshot.mistakes,
            falseStarted: stateSnapshot.falseStarted,
            timedOut,
            fakeGoPenaltyMs: fakeGoPenaltyRef.current,
            practiceGuideUsed: showKeyGuide,
            inputMode,
            inputIntegrity: buildInputIntegrityTelemetry(),
          });
          soundEngine.playFinish(audioProfile);
        triggerHaptic('finish', hapticsEnabledRef.current);
          onDismissHint();
          onTrollComplete?.(res, session.trollSession, stateSnapshot.keyLog);
        } catch (err) {
          setSubmitError(
            err instanceof Error
              ? err.message
              : 'Network error while saving Daily Troll run. Tap Retry.'
          );
        } finally {
          submitInFlightRef.current = false;
          setSubmitting(false);
        }
      };

      pendingRetryRef.current = exec;
      await exec();
    },
    [audioProfile, buildInputIntegrityTelemetry, onDismissHint, onTrollComplete, session, showKeyGuide]
  );

  const submitCustomAttempt = useCallback(
    async (stateSnapshot: TypingState, timedOut: boolean) => {
      if (session.kind !== 'custom-challenge' || submittedRef.current) return;
      submittedRef.current = true;

      const exec = async () => {
        if (submitInFlightRef.current) return;
        submitInFlightRef.current = true;
        setSubmitting(true);
        setSubmitError(null);
        try {
          const inputMode: RaceInputMode =
            usedKeyboardInputRef.current && usedPointerInputRef.current
              ? 'mixed'
              : usedKeyboardInputRef.current
                ? 'keyboard'
                : 'pointer';
          const inputIntegrity = buildInputIntegrityTelemetry();
          const res: CustomChallengeFinishPayload = session.customSession.isDraftSetup
            ? await apiClient.finishDraftGhostRun({
                raceId: session.customSession.raceId,
                keyLog: stateSnapshot.keyLog,
                mistakes: stateSnapshot.mistakes,
                falseStarted: stateSnapshot.falseStarted,
                timedOut,
                inputMode,
                inputIntegrity,
              })
            : await apiClient.finishCustomChallenge({
                raceId: session.customSession.raceId,
                keyLog: stateSnapshot.keyLog,
                mistakes: stateSnapshot.mistakes,
                falseStarted: stateSnapshot.falseStarted,
                timedOut,
                inputMode,
                inputIntegrity,
                deferHostLock: session.customSession.isHostSetup,
              });
          soundEngine.playFinish(audioProfile);
        triggerHaptic('finish', hapticsEnabledRef.current);
          onDismissHint();
          onCustomComplete?.(res, session.customSession, stateSnapshot.keyLog);
        } catch (err) {
          setSubmitError(
            err instanceof Error
              ? err.message
              : 'Network error while submitting challenge run. Tap Retry.'
          );
        } finally {
          submitInFlightRef.current = false;
          setSubmitting(false);
        }
      };

      pendingRetryRef.current = exec;
      await exec();
    },
    [audioProfile, buildInputIntegrityTelemetry, onCustomComplete, onDismissHint, session]
  );

  const submitFriendGhostAttempt = useCallback(
    async (stateSnapshot: TypingState, timedOut: boolean) => {
      if (session.kind !== 'friend-ghost' || submittedRef.current) return;
      submittedRef.current = true;

      const completed = !timedOut && stateSnapshot.cursor >= stateSnapshot.sequence.length;
      const lastKeyMs = stateSnapshot.keyLog[stateSnapshot.keyLog.length - 1]?.[1];
      const elapsed =
        stateSnapshot.startTimeMs !== null && stateSnapshot.finishTimeMs !== null
          ? Math.max(100, lastKeyMs ?? Math.round(stateSnapshot.finishTimeMs - stateSnapshot.startTimeMs))
          : null;
      const acc = computeAccuracy(stateSnapshot.cursor, stateSnapshot.mistakes);

      const exec = async () => {
        setSubmitting(true);
        setSubmitError(null);
        try {
          soundEngine.playFinish(audioProfile);
          triggerHaptic('finish', hapticsEnabledRef.current);
          onDismissHint();
          const won =
            session.mode === 'race' && completed && elapsed !== null && session.friendGhost
              ? elapsed <= session.friendGhost.totalMs
              : session.mode === 'race'
                ? false
                : null;
          onFriendGhostComplete?.({
            code: session.code,
            mode: session.mode,
            sequenceMode: session.sequenceMode,
            friendName: session.friendName,
            friendGhost: session.friendGhost,
            timeMs: completed ? elapsed : null,
            won,
            accuracyPct: acc,
            completed,
            sequence: [...stateSnapshot.sequence],
            keyLog: [...stateSnapshot.keyLog],
            taunts: session.taunts,
          });
        } catch (err) {
          setSubmitError(
            err instanceof Error ? err.message : 'Unable to finish friend ghost run. Tap Retry.'
          );
        } finally {
          setSubmitting(false);
        }
      };

      pendingRetryRef.current = exec;
      await exec();
    },
    [audioProfile, onDismissHint, onFriendGhostComplete, session]
  );

  const triggerStartGo = useCallback(async () => {
    soundEngine.unlockFromGesture();
    void soundEngine.ensureCountdownVoiceReady(1800);
    soundEngine.stopActiveVoice();
    if (typingRef.current.phase !== 'ready' || startingGoRef.current) return;

    if (session.kind === 'solo') {
      startingGoRef.current = true;
      setStartingGo(true);
      setSubmitError(null);
      try {
        const res = await apiClient.triggerRaceGo(session.race.raceId);
        soloStartRef.current = res.serverStartAt;
        setSoloStartAtMs(res.serverStartAt);
        const countdownState = createTypingState(typingRef.current.sequence, 'countdown');
        typingRef.current = countdownState;
        setTypingState(countdownState);
      } catch (err) {
        startingGoRef.current = false;
        setSubmitError(err instanceof Error ? err.message : 'Failed to start race.');
      } finally {
        setStartingGo(false);
      }
      return;
    }

    if (session.kind === 'cup-match' && activeCup) {
      if (activeCup.sessionStatus === 'round-break') return;
      startingGoRef.current = true;
      setStartingGo(true);
      setSubmitError(null);
      try {
        const res = await apiClient.startCupRound(
          activeCup.match.matchId,
          cupRound,
          activeCup.cupDayKey
        );
        setCupSessionState(res.session);
        const countdownState = createTypingState(typingRef.current.sequence, 'countdown');
        typingRef.current = countdownState;
        setTypingState(countdownState);
      } catch (err) {
        startingGoRef.current = false;
        setSubmitError(err instanceof Error ? err.message : 'Failed to start Cup round.');
      } finally {
        setStartingGo(false);
      }
      return;
    }

    if (session.kind === 'bot-dojo' && activeDojo) {
      if (activeDojo.status === 'round-break') return;
      startingGoRef.current = true;
      setStartingGo(true);
      setSubmitError(null);
      try {
        const res = await apiClient.startDojoRound(activeDojo.dojoId, dojoRound);
        setDojoSessionState(res.session);
        const countdownState = createTypingState(typingRef.current.sequence, 'countdown');
        typingRef.current = countdownState;
        setTypingState(countdownState);
      } catch (err) {
        startingGoRef.current = false;
        setSubmitError(err instanceof Error ? err.message : 'Failed to start Dojo round.');
      } finally {
        setStartingGo(false);
      }
      return;
    }

    if (
      session.kind === 'bot-dojo' ||
      session.kind === 'twist' ||
      session.kind === 'troll' ||
      session.kind === 'custom-challenge' ||
      session.kind === 'friend-ghost'
    ) {
      startingGoRef.current = true;
      const startAt = Date.now() + 3000;
      dojoStartRef.current = startAt;
      setDojoStartAtMs(startAt);
      const countdownState = createTypingState(typingRef.current.sequence, 'countdown');
      typingRef.current = countdownState;
      setTypingState(countdownState);
    }
  }, [activeCup, activeDojo, cupRound, dojoRound, session, setCupSessionState, setDojoSessionState]);

  const triggerBreakOrReady = useCallback(async () => {
    soundEngine.unlockFromGesture();
    soundEngine.stopActiveVoice();
    if (readyActionPending) return;

    if (session.kind === 'live-match' && liveMatch) {
      if (
        (liveMatch.status !== 'ready-check' && liveMatch.status !== 'round-over') ||
        liveMatch.readyBy?.[viewerUserId]
      ) {
        return;
      }
      setReadyActionPending(true);
      setSubmitError(null);
      try {
        const res = await apiClient.readyMatch(liveMatch.matchId);
        setLiveMatch(res.match);
        if (res.match.status === 'cancelled') {
          handleTerminalLiveMatch(res.match, 'cancelled');
        } else if (res.match.status === 'countdown' || res.match.status === 'racing') {
          enterCountdownIfNeeded(res.match.sequence);
        }
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Failed to confirm READY.');
      } finally {
        setReadyActionPending(false);
      }
      return;
    }

    if (session.kind === 'cup-match' && activeCup) {
      if (activeCup.sessionStatus !== 'round-break' || activeCup.readyBy?.[viewerUserId]) return;
      setReadyActionPending(true);
      setSubmitError(null);
      try {
        const res = await apiClient.readyCupMatch(activeCup.match.matchId, activeCup.cupDayKey);
        setCupSessionState(res.session);
        if (res.session.sessionStatus === 'countdown' || res.session.sessionStatus === 'racing') {
          enterCountdownIfNeeded(cupRoundSpec?.sequence ?? typingRef.current.sequence);
        }
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Failed to confirm READY.');
      } finally {
        setReadyActionPending(false);
      }
      return;
    }

    if (session.kind === 'bot-dojo') {
      if (activeDojo) {
        if (activeDojo.status !== 'round-break' || activeDojo.readyBy?.[viewerUserId]) return;
        setReadyActionPending(true);
        setSubmitError(null);
        try {
          const res = await apiClient.readyDojo(activeDojo.dojoId);
          setDojoSessionState(res.session);
          if (res.session.status === 'countdown' || res.session.status === 'racing') {
            enterCountdownIfNeeded(res.session.sequence);
          }
        } catch (err) {
          setSubmitError(err instanceof Error ? err.message : 'Failed to confirm READY.');
        } finally {
          setReadyActionPending(false);
        }
      } else if (dojoLocalBreakState?.status === 'round-over') {
        const next = markPlayerReadyInState({
          state: dojoLocalBreakState,
          userId: viewerUserId,
          nowMs: Date.now(),
          countdownMs: LIVE_MATCH_CONFIG.readyCountdownMs,
        });
        setDojoLocalBreakState(next);
        if (next.status === 'countdown' && next.roundStartAt > 0) {
          dojoStartRef.current = next.roundStartAt;
          setDojoStartAtMs(next.roundStartAt);
          enterCountdownIfNeeded(typingRef.current.sequence);
        }
      }
    }
  }, [
    activeCup,
    activeDojo,
    cupRoundSpec,
    dojoLocalBreakState,
    enterCountdownIfNeeded,
    handleTerminalLiveMatch,
    liveMatch,
    readyActionPending,
    session.kind,
    setCupSessionState,
    setDojoLocalBreakState,
    setDojoSessionState,
    setLiveMatch,
    viewerUserId,
  ]);

  useEffect(() => {
    triggerStartGoRef.current = triggerStartGo;
  }, [triggerStartGo]);

  useEffect(() => {
    triggerBreakOrReadyRef.current = triggerBreakOrReady;
  }, [triggerBreakOrReady]);

  const handleSendEmote = useCallback(
    async (emote: MatchEmote) => {
      if (session.kind !== 'live-match' || !liveMatch || emoteCoolingDown) return;
      soundEngine.unlockFromGesture();
      setEmoteCoolingDown(true);
      window.setTimeout(() => setEmoteCoolingDown(false), LIVE_MATCH_CONFIG.emoteCooldownMs);
      showEmoteBubble(viewerUserId, emote);
      try {
        await apiClient.sendEmote(liveMatch.matchId, emote);
      } catch {
        // Ignore transient emote delivery failure
      }
    },
    [emoteCoolingDown, liveMatch, session.kind, showEmoteBubble, viewerUserId]
  );

  // Real-time WebSocket + HTTP heartbeat/poll fallback for live-match
  useEffect(() => {
    if (session.kind !== 'live-match') return;
    const matchId = session.match.matchId;
    let active = true;

    const syncLiveStatusToTyping = (m: MatchState) => {
      if (m.status !== 'racing') {
        setWaitingOpponentBanner(null);
      }
      if (m.status === 'countdown' || (m.status === 'racing' && typingRef.current.phase === 'ready')) {
        enterCountdownIfNeeded(m.sequence);
      }
    };

    const applyRemoteMatch = (m: MatchState) => {
      if (!active) return;
      setLiveMatch(m);
      const opp = m.players.find((p) => p.userId !== viewerUserId);
      if (opp && !opp.isBot && m.status !== 'round-over') {
        const oppProgress =
          m.submissions?.[opp.userId]?.cursor ?? m.lastProgressIndex?.[opp.userId];
        if (typeof oppProgress === 'number') {
          setRealtimeRivalCursor(oppProgress);
        }
      }
      syncLiveStatusToTyping(m);
      if (m.status === 'finished') {
        handleTerminalLiveMatch(m, 'finished');
      } else if (m.status === 'cancelled') {
        handleTerminalLiveMatch(m, 'cancelled');
      }
    };

    const unsubWs = apiClient.subscribeMatch(matchId, {
      onMatch: (m) => applyRemoteMatch(m),
      onProgress: (uid, index) => {
        if (!active || uid === viewerUserId) return;
        setRealtimeRivalCursor((prev) => Math.max(prev, index));
      },
      onEmote: (uid, emote) => {
        if (!active || uid === viewerUserId) return;
        showEmoteBubble(uid, emote);
      },
    });

    // Use lightweight WebSocket keep-alive pings (0 Worker HTTP requests, 20:1 DO hibernation)
    // while the match socket is open, falling back immediately to 2s HTTP heartbeats if WS drops
    // or for local offline bot matches. Every 30s (15th tick) runs a safety HTTP sync.
    let hbTick = 0;
    const hbTimer = window.setInterval(() => {
      if (!active) return;
      hbTick += 1;
      if (apiClient.isMatchRealtimeConnected(matchId)) {
        if (hbTick % 15 !== 0) {
          if (hbTick % 3 === 0) {
            if (!apiClient.trySendMatchWsPing(matchId)) {
              void apiClient
                .sendHeartbeat(matchId)
                .then((res) => applyRemoteMatch(res.match))
                .catch(() => undefined);
            }
          }
          return;
        }
      }
      void apiClient
        .sendHeartbeat(matchId)
        .then((res) => applyRemoteMatch(res.match))
        .catch(() => undefined);
    }, LIVE_MATCH_CONFIG.heartbeatIntervalMs);

    return () => {
      active = false;
      unsubWs();
      window.clearInterval(hbTimer);
    };
  }, [
    enterCountdownIfNeeded,
    handleTerminalLiveMatch,
    session,
    setLiveMatch,
    showEmoteBubble,
    viewerUserId,
  ]);

  // Keep Ready Check away-presence, title flash, and Break/Ready countdown accurate across hidden tab switches
  useEffect(() => {
    if (session.kind !== 'live-match' || !liveMatch) {
      stopMatchFoundTitleFlash();
      return;
    }
    const matchId = liveMatch.matchId;
    const status = liveMatch.status;
    if (status === 'ready-check' && isTabHidden()) {
      startMatchFoundTitleFlash();
    } else if (status !== 'ready-check') {
      stopMatchFoundTitleFlash();
    }

    const syncClockAndPresence = () => {
      const hidden = isTabHidden();
      if (!hidden) {
        stopMatchFoundTitleFlash();
      }
      if (status === 'ready-check' || status === 'round-over') {
        const deadline =
          liveMatch.awayDeadlineAt && liveMatch.awayDeadlineAt > 0 && status === 'ready-check'
            ? Math.min(liveMatch.readyDeadlineAt, liveMatch.awayDeadlineAt)
            : liveMatch.readyDeadlineAt;
        if (deadline > 0) {
          setReadyLeftSec(Math.max(0, Math.ceil((deadline - getServerNowMs()) / 1000)));
        }
      }
      if (status === 'ready-check') {
        void apiClient
          .setMatchPresence(matchId, hidden)
          .then((res) => {
            setLiveMatch(res.match);
            if (res.match.status === 'countdown' || (res.match.status === 'racing' && typingRef.current.phase === 'ready')) {
              enterCountdownIfNeeded(res.match.sequence);
            } else if (res.match.status === 'cancelled') {
              handleTerminalLiveMatch(res.match, 'cancelled');
            }
          })
          .catch(() => undefined);
      }
    };

    const onVisibility = () => {
      syncClockAndPresence();
    };
    const onFocus = () => {
      if (!isTabHidden()) syncClockAndPresence();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    const bgTimer =
      status === 'ready-check' || status === 'round-over'
        ? window.setInterval(() => {
            const deadline =
              liveMatch.awayDeadlineAt && liveMatch.awayDeadlineAt > 0 && status === 'ready-check'
                ? Math.min(liveMatch.readyDeadlineAt, liveMatch.awayDeadlineAt)
                : liveMatch.readyDeadlineAt;
            if (deadline > 0) {
              setReadyLeftSec(Math.max(0, Math.ceil((deadline - getServerNowMs()) / 1000)));
            }
          }, 500)
        : null;

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      if (bgTimer !== null) window.clearInterval(bgTimer);
      stopMatchFoundTitleFlash();
    };
  }, [
    enterCountdownIfNeeded,
    handleTerminalLiveMatch,
    liveMatch,
    session.kind,
    setLiveMatch,
  ]);

  // Fast HTTP poll during ready-check, round-over, waiting banner, or un-socketed human races
  useEffect(() => {
    if (
      session.kind !== 'live-match' ||
      !liveMatch ||
      liveMatch.status === 'finished' ||
      liveMatch.status === 'cancelled'
    ) {
      return;
    }
    const opp = liveMatch.players.find((p) => p.userId !== viewerUserId);
    const needsRaceHttpFallback =
      Boolean(opp && !opp.isBot) &&
      (liveMatch.status === 'countdown' || liveMatch.status === 'racing') &&
      !apiClient.isMatchRealtimeConnected(liveMatch.matchId);
    const needsPoll =
      liveMatch.status === 'ready-check' ||
      liveMatch.status === 'round-over' ||
      Boolean(waitingOpponentBanner) ||
      needsRaceHttpFallback;
    if (!needsPoll) return;

    let active = true;
    const timer = window.setInterval(() => {
      void apiClient
        .getMatchState(liveMatch.matchId)
        .then((res) => {
          if (!active) return;
          setLiveMatch(res.match);
          const opp = res.match.players.find((p) => p.userId !== viewerUserId);
          if (opp && !opp.isBot && res.match.status !== 'round-over') {
            const oppProgress =
              res.match.submissions?.[opp.userId]?.cursor ??
              res.match.lastProgressIndex?.[opp.userId];
            if (typeof oppProgress === 'number') {
              setRealtimeRivalCursor(oppProgress);
            }
          }
          if (
            res.match.status === 'countdown' ||
            (res.match.status === 'racing' && typingRef.current.phase === 'ready')
          ) {
            enterCountdownIfNeeded(res.match.sequence);
          }
          if (res.match.status === 'finished') {
            handleTerminalLiveMatch(res.match, 'finished');
          } else if (res.match.status === 'cancelled') {
            handleTerminalLiveMatch(res.match, 'cancelled');
          }
        })
        .catch(() => undefined);
    }, 500);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    enterCountdownIfNeeded,
    handleTerminalLiveMatch,
    liveMatch,
    session.kind,
    setLiveMatch,
    viewerUserId,
    waitingOpponentBanner,
  ]);

  // Poll Cup / Bot Dojo break state frequently so delayed bot Ready and break expiry advance immediately
  useEffect(() => {
    if (session.kind === 'cup-match' && activeCup) {
      if (
        (activeCup.sessionStatus !== 'round-break' && activeCup.sessionStatus !== 'countdown') ||
        submittedRef.current ||
        cupSessionGoneRef.current
      ) {
        return;
      }
      let active = true;
      const timer = window.setInterval(() => {
        if (!active || submittedRef.current || cupSessionGoneRef.current || typingRef.current.phase !== 'ready') {
          return;
        }
        void apiClient
          .getCupMatchState(activeCup.match.matchId, activeCup.cupDayKey)
          .then((res) => {
            if (!active || submittedRef.current) return;
            setCupSessionState(res.session);
            if (
              res.session.sessionStatus === 'countdown' ||
              (res.session.sessionStatus === 'racing' && typingRef.current.phase === 'ready')
            ) {
              enterCountdownIfNeeded(cupRoundSpec?.sequence ?? typingRef.current.sequence);
            }
          })
          .catch((err) => {
            if (err instanceof Error && /not found|finished/i.test(err.message)) {
              cupSessionGoneRef.current = true;
              active = false;
            }
          });
      }, 350);
      return () => {
        active = false;
        window.clearInterval(timer);
      };
    }

    if (session.kind === 'bot-dojo' && activeDojo) {
      if (activeDojo.status !== 'round-break' && activeDojo.status !== 'countdown') {
        return;
      }
      let active = true;
      const timer = window.setInterval(() => {
        void apiClient
          .getDojoState(activeDojo.dojoId)
          .then((res) => {
            if (!active) return;
            setDojoSessionState(res.session);
            if (
              res.session.status === 'countdown' ||
              (res.session.status === 'racing' && typingRef.current.phase === 'ready')
            ) {
              enterCountdownIfNeeded(res.session.sequence);
            }
          })
          .catch(() => undefined);
      }, 350);
      return () => {
        active = false;
        window.clearInterval(timer);
      };
    }

    if (
      session.kind === 'bot-dojo' &&
      !activeDojo &&
      dojoLocalBreakState?.status === 'round-over'
    ) {
      const timer = window.setInterval(() => {
        const next = advanceReadyAndCountdownState({
          state: dojoLocalBreakState,
          nowMs: Date.now(),
          countdownMs: LIVE_MATCH_CONFIG.readyCountdownMs,
        });
        if (next !== dojoLocalBreakState) {
          setDojoLocalBreakState(next);
          if (next.status === 'countdown' && next.roundStartAt > 0) {
            dojoStartRef.current = next.roundStartAt;
            setDojoStartAtMs(next.roundStartAt);
            enterCountdownIfNeeded(typingRef.current.sequence);
          }
        }
      }, 350);
      return () => window.clearInterval(timer);
    }

    return undefined;
  }, [
    activeCup,
    activeDojo,
    cupRoundSpec,
    dojoLocalBreakState,
    enterCountdownIfNeeded,
    session.kind,
    setCupSessionState,
    setDojoLocalBreakState,
    setDojoSessionState,
  ]);

  useEffect(() => {
    if (
      session.kind === 'bot-dojo' &&
      !activeDojo &&
      dojoLocalBreakState?.status === 'countdown' &&
      dojoLocalBreakState.roundStartAt > 0
    ) {
      dojoStartRef.current = dojoLocalBreakState.roundStartAt;
      enterCountdownIfNeeded(typingRef.current.sequence);
    }
  }, [activeDojo, dojoLocalBreakState, enterCountdownIfNeeded, session.kind]);

  // Reset per-round deadline sync trigger when entering a new ready/break deadline
  useEffect(() => {
    lastBreakSyncAtRef.current = 0;
    watchdogForceFiredRef.current = null;
    if (
      !breakRoundSoundPlayedRef.current &&
      ((session.kind === 'live-match' &&
        liveMatch?.status === 'round-over' &&
        liveMatch.roundHistory.length > 0) ||
        (session.kind === 'cup-match' &&
          activeCup?.sessionStatus === 'round-break' &&
          (activeCup.roundResults?.length ?? 0) > 0) ||
        (session.kind === 'bot-dojo' &&
          activeDojo?.status === 'round-break' &&
          activeDojo.roundResults.length > 0))
    ) {
      breakRoundSoundPlayedRef.current = true;
    }
  }, [activeCup, activeDojo, liveMatch, session.kind]);

  // Main animation frame tick: break / ready-check countdown, GO countdown, elapsed, ghosts, bots, last-5s tick
  useEffect(() => {
    let raf = 0;

    const tick = () => {
      const st = typingRef.current;
      const nowServer = getServerNowMs();

      if (
        session.kind === 'live-match' &&
        (liveMatch?.status === 'ready-check' || liveMatch?.status === 'round-over')
      ) {
        const deadline =
          liveMatch.status === 'ready-check' &&
          liveMatch.awayDeadlineAt &&
          liveMatch.awayDeadlineAt > 0
            ? Math.min(liveMatch.readyDeadlineAt, liveMatch.awayDeadlineAt)
            : liveMatch.readyDeadlineAt;
        const left = Math.max(0, Math.ceil((deadline - nowServer) / 1000));
        setReadyLeftSec((prev) => (prev === left ? prev : left));
        if (liveMatch.status === 'round-over' && deadline > 0 && nowServer >= deadline) {
          if (
            nowServer >= deadline + 2000 &&
            watchdogForceFiredRef.current !== deadline
          ) {
            watchdogForceFiredRef.current = deadline;
            const forcedStart = getServerNowMs() + LIVE_MATCH_CONFIG.readyCountdownMs;
            void apiClient.readyMatch(liveMatch.matchId).then((res) => {
              setLiveMatch(res.match);
            }).catch(() => undefined);
            setLiveMatch({
              ...liveMatch,
              status: 'countdown',
              roundStartAt: forcedStart,
            });
            enterCountdownIfNeeded(liveMatch.sequence);
          } else if (nowServer - lastBreakSyncAtRef.current >= 450) {
            lastBreakSyncAtRef.current = nowServer;
            void apiClient
              .getMatchState(liveMatch.matchId)
              .then((res) => {
                setLiveMatch(res.match);
                const opp = res.match.players.find((p) => p.userId !== viewerUserId);
                if (opp && !opp.isBot && res.match.status !== 'round-over') {
                  const oppProgress =
                    res.match.submissions?.[opp.userId]?.cursor ??
                    res.match.lastProgressIndex?.[opp.userId];
                  if (typeof oppProgress === 'number') {
                    setRealtimeRivalCursor(oppProgress);
                  }
                }
                if (
                  res.match.status === 'countdown' ||
                  (res.match.status === 'racing' && typingRef.current.phase === 'ready')
                ) {
                  enterCountdownIfNeeded(res.match.sequence);
                }
              })
              .catch(() => undefined);
          }
        }
      } else if (session.kind === 'cup-match' && activeCup?.sessionStatus === 'round-break') {
        const deadline = activeCup.breakDeadlineAt ?? 0;
        const left = Math.max(0, Math.ceil((deadline - nowServer) / 1000));
        setReadyLeftSec((prev) => (prev === left ? prev : left));
        if (deadline > 0 && nowServer >= deadline) {
          if (nowServer >= deadline + 2000 && watchdogForceFiredRef.current !== deadline) {
            watchdogForceFiredRef.current = deadline;
            void apiClient
              .startCupRound(activeCup.match.matchId, cupRound, activeCup.cupDayKey)
              .then((res) => {
                setCupSessionState(res.session);
              })
              .catch(() => undefined);
            setCupSessionState({
              ...activeCup,
              sessionStatus: 'countdown',
              roundStartAt: getServerNowMs() + LIVE_MATCH_CONFIG.readyCountdownMs,
            });
            enterCountdownIfNeeded(cupRoundSpec?.sequence ?? typingRef.current.sequence);
          } else if (
            !submittedRef.current &&
            !cupSessionGoneRef.current &&
            typingRef.current.phase === 'ready' &&
            nowServer - lastBreakSyncAtRef.current >= 450
          ) {
            lastBreakSyncAtRef.current = nowServer;
            void apiClient
              .getCupMatchState(activeCup.match.matchId, activeCup.cupDayKey)
              .then((res) => {
                if (submittedRef.current) return;
                setCupSessionState(res.session);
                if (
                  res.session.sessionStatus === 'countdown' ||
                  (res.session.sessionStatus === 'racing' && typingRef.current.phase === 'ready')
                ) {
                  enterCountdownIfNeeded(cupRoundSpec?.sequence ?? typingRef.current.sequence);
                }
              })
              .catch((err) => {
                if (err instanceof Error && /not found|finished/i.test(err.message)) {
                  cupSessionGoneRef.current = true;
                }
              });
          }
        }
      } else if (session.kind === 'bot-dojo') {
        if (activeDojo?.status === 'round-break') {
          const deadline = activeDojo.breakDeadlineAt;
          const left = Math.max(0, Math.ceil((deadline - nowServer) / 1000));
          setReadyLeftSec((prev) => (prev === left ? prev : left));
          if (deadline > 0 && nowServer >= deadline) {
            if (nowServer >= deadline + 2000 && watchdogForceFiredRef.current !== deadline) {
              watchdogForceFiredRef.current = deadline;
              void apiClient
                .startDojoRound(activeDojo.dojoId, dojoRound)
                .then((res) => {
                  setDojoSessionState(res.session);
                })
                .catch(() => undefined);
              setDojoSessionState({
                ...activeDojo,
                status: 'countdown',
                roundStartAt: getServerNowMs() + LIVE_MATCH_CONFIG.readyCountdownMs,
              });
              enterCountdownIfNeeded(activeDojo.sequence);
            } else if (nowServer - lastBreakSyncAtRef.current >= 450) {
              lastBreakSyncAtRef.current = nowServer;
              void apiClient
                .getDojoState(activeDojo.dojoId)
                .then((res) => {
                  setDojoSessionState(res.session);
                  if (
                    res.session.status === 'countdown' ||
                    (res.session.status === 'racing' && typingRef.current.phase === 'ready')
                  ) {
                    enterCountdownIfNeeded(res.session.sequence);
                  }
                })
                .catch(() => undefined);
            }
          }
        } else if (!activeDojo && dojoLocalBreakState?.status === 'round-over') {
          const nowLocal = Date.now();
          const deadline = dojoLocalBreakState.readyDeadlineAt;
          const left = Math.max(0, Math.ceil((deadline - nowLocal) / 1000));
          setReadyLeftSec((prev) => (prev === left ? prev : left));
          if (deadline > 0 && nowLocal >= deadline) {
            const next =
              nowLocal >= deadline + 2000 && watchdogForceFiredRef.current !== deadline
                ? {
                    ...dojoLocalBreakState,
                    status: 'countdown' as const,
                    roundStartAt: nowLocal + LIVE_MATCH_CONFIG.readyCountdownMs,
                  }
                : advanceReadyAndCountdownState({
                    state: dojoLocalBreakState,
                    nowMs: nowLocal,
                    countdownMs: LIVE_MATCH_CONFIG.readyCountdownMs,
                  });
            if (nowLocal >= deadline + 2000) {
              watchdogForceFiredRef.current = deadline;
            }
            if (next !== dojoLocalBreakState) {
              setDojoLocalBreakState(next);
              if (next.status === 'countdown' && next.roundStartAt > 0) {
                dojoStartRef.current = next.roundStartAt;
                setDojoStartAtMs(next.roundStartAt);
                enterCountdownIfNeeded(typingRef.current.sequence);
              }
            }
          }
        }
      }

      const targetStartMs =
        session.kind === 'solo'
          ? soloStartRef.current
          : session.kind === 'live-match'
            ? (liveMatch?.roundStartAt ?? session.match.roundStartAt)
            : session.kind === 'cup-match'
              ? (activeCup?.roundStartAt ?? 0)
              : session.kind === 'bot-dojo' && activeDojo
                ? activeDojo.roundStartAt
                : dojoStartRef.current;

      const isServerTimed =
        session.kind === 'solo' ||
        session.kind === 'live-match' ||
        (session.kind === 'cup-match' && Boolean(activeCup)) ||
        (session.kind === 'bot-dojo' && Boolean(activeDojo));
      const refNow = isServerTimed ? nowServer : Date.now();

      if (st.phase === 'countdown') {
        const audioSched = audioCountdownScheduleRef.current;
        const audioClockSec = soundEngine.getAudioClockSec();
        const useAudioClock = Boolean(audioSched && audioClockSec !== null);

        let isGoNow: boolean;
        let activeStepNum: number;
        let elapsedSinceGoMs = 0;

        if (useAudioClock && audioSched && audioClockSec !== null) {
          const frame = resolveCountdownFrameState(audioSched, audioClockSec);
          activeStepNum = frame.stepNum;
          isGoNow = frame.isGo;
          elapsedSinceGoMs = frame.elapsedSinceGoMs;

          if (frame.started && !audioDebugLoggedStepsRef.current.has(frame.stepNum)) {
            audioDebugLoggedStepsRef.current.add(frame.stepNum);
            const driftMs = Math.round((audioClockSec - frame.scheduledVisualSec) * 10000) / 10;
            const entry: AudioDebugEntry = {
              stepNum: frame.stepNum,
              label: frame.label,
              scheduledVisualSec: Math.round(frame.scheduledVisualSec * 10000) / 10000,
              actualFrameSec: Math.round(audioClockSec * 10000) / 10000,
              driftMs,
            };
            if (typeof window !== 'undefined') {
              const win = window as unknown as { __atozAudioDebug?: AudioDebugEntry[] };
              win.__atozAudioDebug = [...(win.__atozAudioDebug ?? []), entry].slice(-12);
            }
            if (audioDebugEnabled) {
              setAudioDebugEntries((prev) => [...prev, entry].slice(-8));
            }
          }
        } else if (targetStartMs !== null && targetStartMs > 0) {
          const maxCdSec =
            session.kind === 'live-match' ||
            (session.kind === 'cup-match' && cupRound > 1) ||
            (session.kind === 'bot-dojo' && dojoRound > 1)
              ? 5
              : 3;
          const ceilSec = getCountdownNumber(targetStartMs, refNow, maxCdSec);
          activeStepNum = ceilSec;
          isGoNow = ceilSec <= 0;
          if (!isGoNow && countdownBeepRef.current !== ceilSec) {
            countdownBeepRef.current = ceilSec;
            soundEngine.playCountdownTick(ceilSec, audioProfile);
          }
        } else {
          // Waiting for schedule
          raf = requestAnimationFrame(tick);
          return;
        }

        // For server-timed rounds, never begin typing before server roundStartAt even if slow audio drifts early
        if (isGoNow && isServerTimed && targetStartMs !== null && targetStartMs > 0 && refNow < targetStartMs) {
          isGoNow = false;
          activeStepNum = Math.min(5, Math.max(1, Math.ceil((targetStartMs - refNow) / 1000)));
        }

        if (!isGoNow) {
          setCountdownNum((prev) => (prev === activeStepNum ? prev : activeStepNum));
        } else {
          const perfNow = performance.now();
          const fakeGoPrank =
            session.kind === 'troll'
              ? session.trollSession.pranks.find((p) => p.kind === 'fake-go')
              : undefined;

          if (fakeGoPrank && !fakeGoResolvedRef.current) {
            if (fakeGoStartedPerfRef.current === null) {
              fakeGoStartedPerfRef.current = perfNow;
              fakeGoUntilPerfRef.current = perfNow + TROLL_FAKE_GO_HOLD_MS;
              setCountdownNum(0);
              setFakeGoLabel('GO!');
              if (!useAudioClock && countdownBeepRef.current !== 0) {
                countdownBeepRef.current = 0;
                soundEngine.playCountdownTick(0, audioProfile);
              }
            } else if (
              perfNow - fakeGoStartedPerfRef.current >= 360 &&
              fakeGoUntilPerfRef.current !== null &&
              perfNow < fakeGoUntilPerfRef.current
            ) {
              if (!triggeredPranksRef.current.has('fake-go')) {
                triggeredPranksRef.current.add('fake-go');
                setFakeGoLabel('lol no — HOLD!');
                setTrollBanner('🃏 Fake GO! lol no — wait for real GO!');
                soundEngine.playFalseStart(audioProfile);
                void soundEngine.playVoiceLine('gremlin_fake_go', {
                  captionOverride: `The Gremlin: "${fakeGoPrank.taunt}"`,
                });
              }
            } else if (
              fakeGoUntilPerfRef.current !== null &&
              perfNow >= fakeGoUntilPerfRef.current
            ) {
              fakeGoResolvedRef.current = true;
              setFakeGoLabel(null);
              setTrollBanner(null);
              countdownBeepRef.current = -1;
              soundEngine.playCountdownTick(0, audioProfile);
              const started = beginRace(st, perfNow);
              typingRef.current = started;
              setTypingState(started);
            }
          } else {
            setCountdownNum(0);
            if (!useAudioClock && countdownBeepRef.current !== 0) {
              countdownBeepRef.current = 0;
              soundEngine.playCountdownTick(0, audioProfile);
            }
            const serverElapsedMs =
              isServerTimed && targetStartMs !== null && targetStartMs > 0
                ? Math.max(0, refNow - targetStartMs)
                : null;
            const resumeOffsetMs =
              elapsedSinceGoMs > 0
                ? serverElapsedMs !== null
                  ? Math.min(elapsedSinceGoMs, serverElapsedMs)
                  : elapsedSinceGoMs
                : serverElapsedMs !== null && serverElapsedMs > 50
                  ? serverElapsedMs
                  : 0;
            const started = beginRace(st, Math.max(0, perfNow - resumeOffsetMs));
            typingRef.current = started;
            setTypingState(started);
          }
        }
      } else if (st.phase === 'racing') {
        const perfNow = performance.now();
        const raceElapsed =
          st.startTimeMs !== null ? Math.max(0, perfNow - st.startTimeMs) : 0;
        setElapsedMs(raceElapsed);

        if (session.kind === 'troll') {
          const isFrozen = perfNow < trollFreezeUntilPerfRef.current;
          const isShuffled = perfNow < trollShuffleUntilPerfRef.current;
          const isUpsideDown = perfNow < trollUpsideDownUntilPerfRef.current;
          const isGhostKey = perfNow < trollGhostKeyUntilPerfRef.current;
          const isMirror = perfNow < trollMirrorUntilPerfRef.current;
          const isBlackoutBlink = perfNow < trollBlackoutBlinkUntilPerfRef.current;
          const isInvisible = perfNow < trollInvisibleUntilPerfRef.current;
          const isDecoy = perfNow < trollDecoyUntilPerfRef.current;
          const isFakeFinish = perfNow < trollFakeFinishUntilPerfRef.current;
          const isShake = perfNow < trollShakeUntilPerfRef.current;
          const isTinyText = perfNow < trollTinyTextUntilPerfRef.current;
          const isColorLie = perfNow < trollColorLieUntilPerfRef.current;
          const isSlowMo = perfNow < trollSlowMotionUntilPerfRef.current;
          const isAbcd = perfNow < trollAbcdUntilPerfRef.current;
          const isRowFlip = perfNow < trollRowFlipUntilPerfRef.current;
          const isMemeCaps = perfNow < trollMemeCapsUntilPerfRef.current;
          const isDrunkTilt = perfNow < trollDrunkTiltUntilPerfRef.current;
          const isMocking = perfNow < trollMockingUntilPerfRef.current;

          setTrollFrozen((prev) => (prev === isFrozen ? prev : isFrozen));
          setTrollShuffleActive((prev) => (prev === isShuffled ? prev : isShuffled));
          setTrollUpsideDown((prev) => (prev === isUpsideDown ? prev : isUpsideDown));
          setTrollGhostKey((prev) => (prev === isGhostKey ? prev : isGhostKey));
          setTrollMirror((prev) => (prev === isMirror ? prev : isMirror));
          setTrollBlackoutBlink((prev) => (prev === isBlackoutBlink ? prev : isBlackoutBlink));
          setTrollInvisibleLetter((prev) => (prev === isInvisible ? prev : isInvisible));
          if (!isDecoy) setTrollDecoyLetter((prev) => (prev === null ? null : null));
          setTrollFakeFinish((prev) => (prev === isFakeFinish ? prev : isFakeFinish));
          setTrollShake((prev) => (prev === isShake ? prev : isShake));
          setTrollTinyText((prev) => (prev === isTinyText ? prev : isTinyText));
          setTrollColorLie((prev) => (prev === isColorLie ? prev : isColorLie));
          setTrollSlowMotion((prev) => (prev === isSlowMo ? prev : isSlowMo));
          setTrollAbcdActive((prev) => (prev === isAbcd ? prev : isAbcd));
          setTrollRowFlipActive((prev) => (prev === isRowFlip ? prev : isRowFlip));
          setTrollMemeCapsActive((prev) => (prev === isMemeCaps ? prev : isMemeCaps));
          setTrollDrunkTiltActive((prev) => (prev === isDrunkTilt ? prev : isDrunkTilt));
          setTrollMockingRoast((prev) => (prev === isMocking ? prev : isMocking));
        }

        if (perfNow < st.stunnedUntilMs) {
          const denom =
            st.falseStarted && st.keyLog.length === 0 ? FALSE_START_STUN_MS : MISTAKE_STUN_MS;
          setStunRatio((st.stunnedUntilMs - perfNow) / denom);
        } else {
          setStunRatio(0);
          setWrongLetter((prev) => (prev === null ? null : null));
        }

        if (session.kind === 'live-match' && liveMatch) {
          const opp = liveMatch.players.find((p) => p.userId !== viewerUserId);
          if (opp?.isBot) {
            const botSched = liveMatch.botSchedules?.[liveMatch.currentRound];
            if (botSched) {
              let bIdx = 0;
              for (const ev of botSched.events) {
                if (ev.atMs > raceElapsed) break;
                if (ev.type === 'key') bIdx = ev.index;
              }
              setBotGhostCursor(bIdx);
            }
          }
        } else if (session.kind === 'bot-dojo' && dojoBotSchedule) {
          let bIdx = 0;
          for (const ev of dojoBotSchedule.events) {
            if (ev.atMs > raceElapsed) break;
            if (ev.type === 'key') bIdx = ev.index;
          }
          setBotGhostCursor(bIdx);
        } else if (session.kind === 'cup-match' && cupRoundSpec) {
          const cIdx = computeGhostCursorAtElapsed(cupRoundSpec.ghost.offsetsMs, raceElapsed);
          setBotGhostCursor(cIdx);
        } else if (session.kind === 'twist') {
          const bIdx = computeGhostCursorAtElapsed(
            session.twistSession.bossGhost.offsetsMs,
            raceElapsed
          );
          setBotGhostCursor(bIdx);
        } else if (session.kind === 'troll') {
          const gIdx = computeGhostCursorAtElapsed(
            session.trollSession.gremlinGhost.offsetsMs,
            raceElapsed
          );
          setBotGhostCursor(gIdx);
        } else if (session.kind === 'custom-challenge' && session.customSession.hostGhost) {
          const hIdx = computeGhostCursorAtElapsed(
            session.customSession.hostGhost.offsetsMs,
            raceElapsed
          );
          setBotGhostCursor(hIdx);
        } else if (session.kind === 'friend-ghost' && session.friendGhost) {
          const fIdx = computeGhostCursorAtElapsed(session.friendGhost.offsetsMs, raceElapsed);
          setBotGhostCursor(fIdx);
        }

        if (limitMs !== null) {
          const remMs = limitMs - raceElapsed;
          if (remMs > 0 && remMs <= 5000) {
            const secLeft = Math.ceil(remMs / 1000);
            if (secLeft >= 1 && secLeft <= 5 && last5BeepRef.current !== secLeft) {
              last5BeepRef.current = secLeft;
              soundEngine.playLast5Tick(audioProfile);
            }
          }

          if (raceElapsed >= limitMs) {
            const timedOutState: TypingState = {
              ...st,
              phase: 'finished',
              finishTimeMs: perfNow,
            };
            typingRef.current = timedOutState;
            setTypingState(timedOutState);
            setElapsedMs(limitMs);
            setStunRatio(0);
            if (session.kind === 'solo') {
              void submitSoloAttempt(timedOutState, true);
            } else if (session.kind === 'twist') {
              void submitTwistAttempt(timedOutState, true, null);
            } else if (session.kind === 'troll') {
              void submitTrollAttempt(timedOutState, true);
            } else if (session.kind === 'custom-challenge') {
              void submitCustomAttempt(timedOutState, true);
            } else if (session.kind === 'friend-ghost') {
              void submitFriendGhostAttempt(timedOutState, true);
            } else if (session.kind === 'live-match') {
              void submitLiveMatchRound(timedOutState, true);
            } else if (session.kind === 'cup-match') {
              void submitCupRoundAttempt(timedOutState, true);
            } else if (session.kind === 'bot-dojo') {
              void submitDojoRoundAttempt(timedOutState, true);
            }
          }
        }
      } else {
        setStunRatio(0);
        if (st.phase === 'finished' && st.startTimeMs !== null) {
          const perfNow = performance.now();
          const postRaceElapsed = Math.max(0, perfNow - st.startTimeMs);
          if (session.kind === 'live-match' && liveMatch) {
            const opp = liveMatch.players.find((p) => p.userId !== viewerUserId);
            if (opp?.isBot) {
              const botSub = liveMatch.submissions?.[opp.userId];
              if (botSub) {
                setBotGhostCursor(botSub.cursor);
              } else {
                const botSched = liveMatch.botSchedules?.[liveMatch.currentRound];
                if (botSched) {
                  let bIdx = 0;
                  for (const ev of botSched.events) {
                    if (ev.atMs > postRaceElapsed) break;
                    if (ev.type === 'key') bIdx = ev.index;
                  }
                  setBotGhostCursor(bIdx);
                }
              }
            }
          } else if (session.kind === 'bot-dojo' && dojoBotSchedule) {
            let bIdx = 0;
            for (const ev of dojoBotSchedule.events) {
              if (ev.atMs > postRaceElapsed) break;
              if (ev.type === 'key') bIdx = ev.index;
            }
            setBotGhostCursor(bIdx);
          } else if (session.kind === 'cup-match' && cupRoundSpec) {
            setBotGhostCursor(
              computeGhostCursorAtElapsed(cupRoundSpec.ghost.offsetsMs, postRaceElapsed)
            );
          } else if (session.kind === 'twist') {
            setBotGhostCursor(
              computeGhostCursorAtElapsed(session.twistSession.bossGhost.offsetsMs, postRaceElapsed)
            );
          } else if (session.kind === 'troll') {
            setBotGhostCursor(
              computeGhostCursorAtElapsed(
                session.trollSession.gremlinGhost.offsetsMs,
                postRaceElapsed
              )
            );
          } else if (session.kind === 'custom-challenge' && session.customSession.hostGhost) {
            setBotGhostCursor(
              computeGhostCursorAtElapsed(
                session.customSession.hostGhost.offsetsMs,
                postRaceElapsed
              )
            );
          } else if (session.kind === 'friend-ghost' && session.friendGhost) {
            setBotGhostCursor(
              computeGhostCursorAtElapsed(session.friendGhost.offsetsMs, postRaceElapsed)
            );
          }
        }
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    activeCup,
    activeDojo,
    audioDebugEnabled,
    audioProfile,
    cupRound,
    cupRoundSpec,
    dojoBotSchedule,
    dojoLocalBreakState,
    dojoRound,
    enterCountdownIfNeeded,
    limitMs,
    liveMatch,
    session,
    setCupSessionState,
    setDojoLocalBreakState,
    setDojoSessionState,
    setLiveMatch,
    submitCupRoundAttempt,
    submitCustomAttempt,
    submitDojoRoundAttempt,
    submitFriendGhostAttempt,
    submitLiveMatchRound,
    submitSoloAttempt,
    submitTrollAttempt,
    submitTwistAttempt,
    viewerUserId,
  ]);

  const resolveCountdownGoTransition = useCallback((): {
    started: boolean;
    elapsedSinceGoMs: number;
  } => {
    if (
      session.kind === 'troll' &&
      session.trollSession.pranks.some((p) => p.kind === 'fake-go') &&
      !fakeGoResolvedRef.current
    ) {
      return { started: false, elapsedSinceGoMs: 0 };
    }

    const targetStartMs =
      session.kind === 'solo'
        ? soloStartRef.current
        : session.kind === 'live-match'
          ? (liveMatch?.roundStartAt ?? session.match.roundStartAt)
          : session.kind === 'cup-match'
            ? (activeCup?.roundStartAt ?? 0)
            : session.kind === 'bot-dojo' && activeDojo
              ? activeDojo.roundStartAt
              : dojoStartRef.current;

    const isServerTimed =
      session.kind === 'solo' ||
      session.kind === 'live-match' ||
      (session.kind === 'cup-match' && Boolean(activeCup)) ||
      (session.kind === 'bot-dojo' && Boolean(activeDojo));
    const refNow = isServerTimed ? getServerNowMs() : Date.now();

    if (isServerTimed && targetStartMs !== null && targetStartMs > 0 && refNow < targetStartMs) {
      return { started: false, elapsedSinceGoMs: 0 };
    }

    const audioSched = audioCountdownScheduleRef.current;
    const audioClockSec = soundEngine.getAudioClockSec();
    if (audioSched && audioClockSec !== null) {
      const frame = resolveCountdownFrameState(audioSched, audioClockSec);
      if (!frame.isGo) {
        return { started: false, elapsedSinceGoMs: 0 };
      }
      const rawElapsed = Math.max(0, frame.elapsedSinceGoMs);
      const maxServerElapsed =
        isServerTimed && targetStartMs !== null && targetStartMs > 0
          ? Math.max(0, refNow - targetStartMs)
          : null;
      return {
        started: true,
        elapsedSinceGoMs:
          maxServerElapsed !== null ? Math.min(rawElapsed, maxServerElapsed) : rawElapsed,
      };
    }

    if (targetStartMs !== null && targetStartMs > 0 && refNow >= targetStartMs) {
      return { started: true, elapsedSinceGoMs: Math.max(0, refNow - targetStartMs) };
    }

    return { started: false, elapsedSinceGoMs: 0 };
  }, [activeCup, activeDojo, liveMatch, session]);

  const handleLetterInput = useCallback(
    (
      rawKey: string,
      keyDownTsPerf?: number,
      opts?: {
        shiftSatisfied?: boolean | undefined;
        inputMethod?: 'keyboard' | 'pointer' | undefined;
        pointerMeta?: KeyboardPointerMeta | undefined;
      }
    ) => {
      const keyTs = keyDownTsPerf ?? performance.now();
      let current = typingRef.current;

      // Keypresses or clicks before pressing Start never count as errors or false starts.
      if (current.phase === 'ready') {
        return;
      }

      // If GO! has already started according to the audio/server clock before the next
      // animation frame runs, promote immediately so taps on frame 0 of GO! never drop.
      if (current.phase === 'countdown') {
        const goNow = resolveCountdownGoTransition();
        if (goNow.started) {
          const started = beginRace(current, Math.max(0, keyTs - goNow.elapsedSinceGoMs));
          typingRef.current = started;
          current = started;
          setCountdownNum(0);
          setTypingState(started);
        }
      }

      // Schedule sound FIRST before any state mutation so key -> audio latency stays < 15ms
      const cleaned = extractLetter(rawKey);
      if (current.phase === 'racing' && cleaned !== null) {
        if (opts?.inputMethod === 'keyboard') {
          usedKeyboardInputRef.current = true;
        } else if (opts?.inputMethod === 'pointer') {
          usedPointerInputRef.current = true;
          const pType = opts.pointerMeta?.pointerType;
          if (pType === 'touch' || pType === 'pen') {
            usedTouchPointerRef.current = true;
          } else if (pType === 'mouse' || pType === 'click') {
            usedMousePointerRef.current = true;
          }
          if (typeof opts.pointerMeta?.pointerId === 'number') {
            activePointerDownPerfRef.current.set(opts.pointerMeta.pointerId, keyTs);
          }
          if (
            typeof opts.pointerMeta?.centerOffsetNorm === 'number' &&
            pointerCenterOffsetsRef.current.length < 64
          ) {
            pointerCenterOffsetsRef.current.push(opts.pointerMeta.centerOffsetNorm);
          }
        }
      }
      const shiftSatisfied =
        !requireShift || Boolean(opts?.shiftSatisfied || shiftLockedRef.current);

      if (requireShift && current.phase === 'racing' && cleaned !== null && !shiftSatisfied) {
        soundEngine.playFalseStart(audioProfile);
        setWrongLetter(cleaned);
        setShakeKey((k) => k + 1);
        setShiftHintBanner('⇧ Capitals Only: hold SHIFT or tap CAPS LOCK ON!');
        return;
      }

      if (shiftHintBanner) {
        setShiftHintBanner(null);
      }

      const isImmediateHit =
        current.phase === 'racing' &&
        keyTs >= current.stunnedUntilMs &&
        cleaned !== null &&
        cleaned === current.sequence[current.cursor];
      if (isImmediateHit) {
        soundEngine.playKeyHit(current.cursor, audioProfile, keyTs, comboRef.current);
        if (opts?.inputMethod === 'pointer') {
          triggerHaptic('hit', hapticsEnabledRef.current);
        }
        window.dispatchEvent(new CustomEvent('atoz:keypulse', { detail: { char: cleaned } }));
      } else {
        soundEngine.unlockFromGesture();
      }

      // Daily Troll: Freeze lock & Fake GO early-tap trap (+1s penalty)
      if (session.kind === 'troll') {
        if (current.phase === 'racing' && keyTs < trollFreezeUntilPerfRef.current) {
          soundEngine.playFalseStart(audioProfile);
          setShakeKey((k) => k + 1);
          return;
        }
        if (
          current.phase === 'countdown' &&
          fakeGoStartedPerfRef.current !== null &&
          !fakeGoResolvedRef.current &&
          cleaned
        ) {
          if (fakeGoPenaltyRef.current === 0) {
            fakeGoPenaltyRef.current = TROLL_FAKE_GO_PENALTY_MS;
            setFakeGoPenaltyMs(TROLL_FAKE_GO_PENALTY_MS);
            setTrollBanner('🃏 Gotcha! Typed on Fake GO (+1.000s penalty)');
          }
          soundEngine.playFalseStart(audioProfile);
          setWrongLetter(cleaned);
          setShakeKey((k) => k + 1);
          return;
        }
      }

      const outcome = processTypingKey(
        current,
        rawKey,
        keyTs,
        typoTaxMs > 0 ? { mistakeStunMs: 0 } : undefined
      );
      if (outcome.type === 'ignored' || outcome.type === 'stunned-locked') {
        if (current.phase === 'countdown' && cleaned !== null) {
          setTooEarlyFlash(true);
          if (tooEarlyTimerRef.current !== null) {
            window.clearTimeout(tooEarlyTimerRef.current);
          }
          tooEarlyTimerRef.current = window.setTimeout(() => {
            tooEarlyTimerRef.current = null;
            setTooEarlyFlash(false);
          }, 800);
        }
        return;
      }

      if (outcome.type === 'false-start') {
        typingRef.current = outcome.state;
        setTypingState(outcome.state);
        soundEngine.playFalseStart(audioProfile);
        setWrongLetter(cleaned);
        setShakeKey((k) => k + 1);
        return;
      }

      if (outcome.type === 'miss') {
        const isSuddenDeathMode =
          (session.kind === 'solo' && Boolean(session.race.suddenDeath)) ||
          (session.kind === 'live-match' && Boolean(liveMatch?.suddenDeath)) ||
          (session.kind === 'twist' && session.twistSession.twist.suddenDeath) ||
          (session.kind === 'custom-challenge' && session.customSession.suddenDeath);
        if (isSuddenDeathMode) {
          const deadLetter = current.sequence[current.cursor] ?? null;
          const diedState: TypingState = {
            ...outcome.state,
            phase: 'finished',
            finishTimeMs: keyTs,
            stunnedUntilMs: 0,
          };
          typingRef.current = diedState;
          setTypingState(diedState);
          comboRef.current = 0;
          setComboCount(0);
          soundEngine.playStun(audioProfile);
          triggerHaptic('mistake', hapticsEnabledRef.current);
          setStunRatio(0);
          setWrongLetter(outcome.pressedKey);
          setShakeKey((k) => k + 1);
          if (session.kind === 'solo') {
            void submitSoloAttempt(diedState, false);
          } else if (session.kind === 'live-match') {
            void submitLiveMatchRound(diedState, true);
          } else if (session.kind === 'twist') {
            void submitTwistAttempt(diedState, false, deadLetter);
          } else {
            void submitCustomAttempt(diedState, false);
          }
          return;
        }
        typingRef.current = outcome.state;
        setTypingState(outcome.state);
        comboRef.current = 0;
        setComboCount(0);
        soundEngine.playStun(audioProfile);
        triggerHaptic('mistake', hapticsEnabledRef.current);
        setStunRatio(typoTaxMs > 0 ? 0 : 1);
        setWrongLetter(outcome.pressedKey);
        setShakeKey((k) => k + 1);
        if (isStealMode) {
          setStealBanner('💔 Missed! Rival gains +1 letter lead');
          window.setTimeout(() => setStealBanner(null), 1500);
        } else if (session.kind === 'troll') {
          setTrollBanner(
            buildTrollMistakeRoast(
              outcome.state.mistakes,
              outcome.pressedKey || (outcome.state.sequence[outcome.state.cursor] ?? '')
            )
          );
        }
        return;
      }

      // Hit! Apply Daily Troll prank trigger (all 18 pranks)
      let hitState = outcome.state;
      let prankEndedFastForward = false;
      if (session.kind === 'troll' && cleaned) {
        if (trollDoubleTapPendingRef.current === cleaned) {
          // First tap consumed — require hitting the same letter a second time!
          trollDoubleTapPendingRef.current = null;
          hitState = {
            ...hitState,
            cursor: Math.max(0, hitState.cursor - 1),
          };
          prankEndedFastForward = true;
          setTrollBanner(`⚡ DOUBLE TAP! Hit ${cleaned} one more time!`);
        } else {
          if (trollKeySwapRemainingRef.current > 0) {
            trollKeySwapRemainingRef.current -= 1;
            if (trollKeySwapRemainingRef.current <= 0) {
              trollKeySwapPairRef.current = null;
              setTrollKeySwapPair(null);
            }
          }

          const hitIdx = hitState.cursor - 1;
          const hitDetourTile = detourKeyIdxRef.current !== null && hitIdx === detourKeyIdxRef.current;
          if (hitDetourTile) {
            detourKeyIdxRef.current = null;
          }
          const matchedPrank: TrollPrankSpec | undefined = hitDetourTile
            ? undefined
            : session.trollSession.pranks.find(
                (p) =>
                  p.kind !== 'fake-go' &&
                  p.triggerLetter === cleaned &&
                  !triggeredPranksRef.current.has(p.kind)
              );

          if (matchedPrank) {
            triggeredPranksRef.current.add(matchedPrank.kind);
            void soundEngine.playVoiceLine(matchedPrank.voiceCategory, {
              captionOverride: `The Gremlin: "${matchedPrank.taunt}"`,
            });

            if (matchedPrank.kind === 'rewind') {
              hitState = {
                ...hitState,
                cursor: Math.max(0, hitState.cursor - 2),
              };
              prankEndedFastForward = true;
              setTrollBanner('⏪ REWIND! Gremlin rolled you back 2 letters!');
              soundEngine.playFalseStart(audioProfile);
            } else if (matchedPrank.kind === 'detour' && !detourInsertedRef.current) {
              detourInsertedRef.current = true;
              detourKeyIdxRef.current = hitIdx + 1;
              const extraKey = matchedPrank.detourLetter ?? 'Q';
              const nextSeq = [...hitState.sequence];
              nextSeq.splice(hitIdx + 1, 0, extraKey);
              hitState = {
                ...hitState,
                sequence: nextSeq,
              };
              prankEndedFastForward = true;
              setTrollBanner(`🔀 DETOUR! Hit ${extraKey} next!`);
            } else if (matchedPrank.kind === 'freeze') {
              trollFreezeUntilPerfRef.current = keyTs + TROLL_FREEZE_MS;
              setTrollFrozen(true);
              setTrollBanner('❄️ ICE FREEZE! Locked for 1s!');
            } else if (matchedPrank.kind === 'shuffle') {
              trollShuffleUntilPerfRef.current = keyTs + TROLL_SHUFFLE_MS;
              setTrollShuffleActive(true);
              setTrollBanner('🎲 SHUFFLED! Keyboard scrambled 3s!');
            } else if (matchedPrank.kind === 'upside-down') {
              trollUpsideDownUntilPerfRef.current = keyTs + TROLL_UPSIDE_DOWN_MS;
              setTrollUpsideDown(true);
              setTrollBanner('🙃 UPSIDE DOWN! 180° flip for 2.2s!');
            } else if (matchedPrank.kind === 'ghost-key') {
              trollGhostKeyUntilPerfRef.current = keyTs + TROLL_GHOST_KEY_MS;
              setTrollGhostKey(true);
              setTrollBanner('👻 GHOST KEY! Next key turned ghostly!');
            } else if (matchedPrank.kind === 'mirror') {
              trollMirrorUntilPerfRef.current = keyTs + TROLL_MIRROR_MS;
              setTrollMirror(true);
              setTrollBanner('🪞 MIRROR BOARD! Left is right for 2.4s!');
            } else if (matchedPrank.kind === 'blackout-blink') {
              trollBlackoutBlinkUntilPerfRef.current = keyTs + TROLL_BLACKOUT_BLINK_MS;
              setTrollBlackoutBlink(true);
              setTrollBanner('🌑 BLACKOUT BLINK! Lights out for 0.6s!');
            } else if (matchedPrank.kind === 'key-swap') {
              const targetNext = hitState.sequence[hitState.cursor] ?? 'Z';
              const swapChar = matchedPrank.swapWithLetter ?? 'X';
              const pair: [string, string] = [targetNext, swapChar];
              trollKeySwapRemainingRef.current = 3;
              trollKeySwapPairRef.current = pair;
              setTrollKeySwapPair(pair);
              setTrollBanner(`🔁 KEY SWAP! ${targetNext} ↔ ${swapChar} swapped for 3 letters!`);
            } else if (matchedPrank.kind === 'double-tap') {
              const targetNext = hitState.sequence[hitState.cursor] ?? null;
              trollDoubleTapPendingRef.current = targetNext;
              setTrollBanner(`⚡ DOUBLE TAP! Hit ${targetNext ?? 'next letter'} TWICE!`);
            } else if (matchedPrank.kind === 'invisible-letter') {
              trollInvisibleUntilPerfRef.current = keyTs + TROLL_GHOST_KEY_MS;
              setTrollInvisibleLetter(true);
              setTrollBanner('🫥 INVISIBLE LETTER! Prompt hidden — trust your ABCs!');
            } else if (matchedPrank.kind === 'decoy') {
              trollDecoyUntilPerfRef.current = keyTs + TROLL_DECOY_MS;
              setTrollDecoyLetter(matchedPrank.decoyLetter ?? 'K');
              setTrollBanner(`✨ DECOY! Do NOT press ${matchedPrank.decoyLetter ?? 'K'}!`);
            } else if (matchedPrank.kind === 'fake-finish') {
              trollFakeFinishUntilPerfRef.current = keyTs + TROLL_FAKE_FINISH_MS;
              setTrollFakeFinish(true);
              setTrollBanner('🏆 FINISHED! ...PSYCH! You still forgot Z!');
            } else if (matchedPrank.kind === 'shake') {
              trollShakeUntilPerfRef.current = keyTs + TROLL_SHAKE_MS;
              setTrollShake(true);
              setTrollBanner('🌋 BOARD QUAKE! Hang onto your keys!');
            } else if (matchedPrank.kind === 'tiny-text') {
              trollTinyTextUntilPerfRef.current = keyTs + TROLL_TINY_TEXT_MS;
              setTrollTinyText(true);
              setTrollBanner('🔍 MICRO LETTERS! Squint harder!');
            } else if (matchedPrank.kind === 'color-lie') {
              trollColorLieUntilPerfRef.current = keyTs + TROLL_COLOR_LIE_MS;
              setTrollColorLie(true);
              setTrollBanner('🎨 COLOR LIE! Red is green now!');
            } else if (matchedPrank.kind === 'slow-motion') {
              trollSlowMotionUntilPerfRef.current = keyTs + TROLL_SLOW_MOTION_MS;
              setTrollSlowMotion(true);
              setTrollBanner('🐌 SLUDGE KEYS! Everything feels heavy!');
            } else if (matchedPrank.kind === 'tap-scramble') {
              trollTapScrambleRemainingRef.current = 6;
              setTrollTapScrambleLeft(6);
              setTrollChaosSeq((s) => s + 1);
              setTrollBanner('🔀 SWITCH ON CLICK! Every tap scrambles all letters (6x)!');
            } else if (matchedPrank.kind === 'abcd-flip') {
              trollAbcdUntilPerfRef.current = keyTs + TROLL_ABCD_FLIP_MS;
              setTrollAbcdActive(true);
              setTrollBanner('🔠 ABCD SOUP! QWERTY temporarily deleted!');
            } else if (matchedPrank.kind === 'meme-wording') {
              trollMemeCapsUntilPerfRef.current = keyTs + TROLL_MEME_WORDING_MS;
              setTrollMemeCapsActive(true);
              setTrollBanner('🗣️ BRAINROT KEYS! Ignore BRUH & NOPE, click fast!');
            } else if (matchedPrank.kind === 'row-flip') {
              trollRowFlipUntilPerfRef.current = keyTs + TROLL_ROW_FLIP_MS;
              setTrollRowFlipActive(true);
              setTrollBanner('🙃 TOP-BOTTOM FLIP! Bottom row moved upstairs!');
            } else if (matchedPrank.kind === 'drunk-tilt') {
              trollDrunkTiltUntilPerfRef.current = keyTs + TROLL_DRUNK_TILT_MS;
              setTrollDrunkTiltActive(true);
              setTrollBanner('🌀 OHIO SPIN! Steady your aim, dizzy thumbs!');
            } else if (matchedPrank.kind === 'meme-roast') {
              const targetNext = hitState.sequence[hitState.cursor] ?? 'Z';
              const swapChar = matchedPrank.swapWithLetter ?? 'X';
              const pair: [string, string] = [targetNext, swapChar];
              trollKeySwapRemainingRef.current = 3;
              trollKeySwapPairRef.current = pair;
              setTrollKeySwapPair(pair);
              trollColorLieUntilPerfRef.current = keyTs + TROLL_COLOR_LIE_MS;
              trollMockingUntilPerfRef.current = keyTs + TROLL_COLOR_LIE_MS;
              setTrollColorLie(true);
              setTrollMockingRoast(true);
              setTrollBanner(`💀 EmOtIoNaL DaMaGe! ${targetNext} ↔ ${swapChar} swapped!`);
            }
          }

          if (trollTapScrambleRemainingRef.current > 0 && !matchedPrank) {
            trollTapScrambleRemainingRef.current -= 1;
            setTrollTapScrambleLeft(trollTapScrambleRemainingRef.current);
            setTrollChaosSeq((s) => s + 1);
            setTrollBanner(
              trollTapScrambleRemainingRef.current > 0
                ? `🔀 SWITCHED! (${trollTapScrambleRemainingRef.current} shuffles left)`
                : '🔀 Chaos settled — finish fast!'
            );
          } else if (
            trollVariant?.scrambleEveryTap &&
            (!matchedPrank || matchedPrank.kind !== 'tap-scramble')
          ) {
            setTrollChaosSeq((s) => s + 1);
          }
        }
      }

      if (countdownSprint && hitState.sequence.length - hitState.cursor < 26) {
        hitState = {
          ...hitState,
          phase: 'racing',
          finishTimeMs: null,
          sequence: [...hitState.sequence, ...ALPHABET],
        };
      }

      typingRef.current = hitState;
      setTypingState(hitState);
      setStunRatio(0);
      setWrongLetter(null);
      if (cleaned) {
        const hitSeq = ++hitFlashSeqRef.current;
        setRecentHitLetter(cleaned);
        setHitKey((k) => k + 1);
        window.setTimeout(() => {
          if (hitFlashSeqRef.current === hitSeq) {
            setRecentHitLetter(null);
          }
        }, 220);
      }

      // Fast-hit combo tracking
      const prevHit = lastHitPerfRef.current;
      lastHitPerfRef.current = keyTs;
      let nextCombo = 1;
      if (prevHit !== null) {
        const gap = Math.max(20, keyTs - prevHit);
        const avgGap =
          gapCountRef.current > 0 ? gapSumRef.current / gapCountRef.current : 260;
        gapSumRef.current += gap;
        gapCountRef.current += 1;
        if (gap < avgGap) {
          nextCombo = comboRef.current + 1;
        }
      } else {
        nextCombo = 1;
      }
      comboRef.current = nextCombo;
      setComboCount(nextCombo);
      if (nextCombo >= 5) {
        soundEngine.playComboTick(nextCombo, audioProfile);
      }
      if (nextCombo === 10 || nextCombo === 20) {
        triggerHaptic('combo', hapticsEnabledRef.current);
      }

      // Live split delta vs PB / #1 Ghost / Boss / Gremlin / Host
      if (hitState.startTimeMs !== null) {
        const hitIdx = hitState.cursor - 1;
        let targetOffsets: readonly number[] | null = null;
        let targetLabel = 'vs PB';
        if (session.kind === 'solo') {
          if (session.race.pbOffsetsMs && session.race.pbOffsetsMs.length > hitIdx) {
            targetOffsets = session.race.pbOffsetsMs;
            targetLabel = 'vs PB';
          } else if (session.race.ghosts[0]?.offsetsMs && session.race.ghosts[0].offsetsMs.length > hitIdx) {
            targetOffsets = session.race.ghosts[0].offsetsMs;
            targetLabel = 'vs #1';
          }
        } else if (session.kind === 'twist' && session.twistSession.bossGhost?.offsetsMs) {
          targetOffsets = session.twistSession.bossGhost.offsetsMs;
          targetLabel = 'vs Boss';
        } else if (session.kind === 'troll' && session.trollSession.gremlinGhost?.offsetsMs) {
          targetOffsets = session.trollSession.gremlinGhost.offsetsMs;
          targetLabel = 'vs Gremlin';
        } else if (session.kind === 'custom-challenge' && session.customSession.hostGhost?.offsetsMs) {
          targetOffsets = session.customSession.hostGhost.offsetsMs;
          targetLabel = 'vs Host';
        } else if (session.kind === 'cup-match' && cupRoundSpec?.ghost?.offsetsMs?.length) {
          targetOffsets = cupRoundSpec.ghost.offsetsMs;
          targetLabel =
            activeCup?.opponentSource === 'human-ghost' ? 'vs Contender' : 'vs Bot Ghost';
        }
        const ghostTarget = targetOffsets?.[hitIdx];
        if (ghostTarget !== undefined) {
          setLiveSplitMs(Math.round(keyTs - hitState.startTimeMs - ghostTarget));
          setLiveSplitLabel(targetLabel);
        }
      }

      if (session.kind === 'live-match' && liveMatch) {
        const nowMs = Date.now();
        if (
          outcome.completed ||
          (hitState.cursor > lastProgressIdxRef.current &&
            nowMs - lastProgressSentAtRef.current >= LIVE_MATCH_CONFIG.progressThrottleMs)
        ) {
          lastProgressSentAtRef.current = nowMs;
          lastProgressIdxRef.current = hitState.cursor;
          void apiClient.sendProgress(liveMatch.matchId, hitState.cursor).catch(() => undefined);
        }
      }

      const effectivelyCompleted =
        outcome.completed &&
        !countdownSprint &&
        !prankEndedFastForward &&
        hitState.cursor >= hitState.sequence.length;
      if (effectivelyCompleted) {
        const finalKeyMs = hitState.keyLog[hitState.keyLog.length - 1]?.[1];
        if (finalKeyMs !== undefined) {
          setElapsedMs(finalKeyMs);
        }
        soundEngine.playFinish(audioProfile);
        triggerHaptic('finish', hapticsEnabledRef.current);
        if (session.kind === 'solo') {
          void submitSoloAttempt(hitState, false);
        } else if (session.kind === 'twist') {
          void submitTwistAttempt(hitState, false, null);
        } else if (session.kind === 'troll') {
          void submitTrollAttempt(hitState, false);
        } else if (session.kind === 'custom-challenge') {
          void submitCustomAttempt(hitState, false);
        } else if (session.kind === 'friend-ghost') {
          void submitFriendGhostAttempt(hitState, false);
        } else if (session.kind === 'live-match') {
          void submitLiveMatchRound(hitState, false);
        } else if (session.kind === 'bot-dojo' && dojoBotSchedule) {
          void submitDojoRoundAttempt(hitState, false);
        } else if (session.kind === 'cup-match' && cupRoundSpec) {
          void submitCupRoundAttempt(hitState, false);
        }
      }
    },
    [
      activeCup?.opponentSource,
      audioProfile,
      countdownSprint,
      cupRoundSpec,
      dojoBotSchedule,
      liveMatch,
      requireShift,
      resolveCountdownGoTransition,
      isStealMode,
      shiftHintBanner,
      session,
      submitCupRoundAttempt,
      submitCustomAttempt,
      submitDojoRoundAttempt,
      submitFriendGhostAttempt,
      submitLiveMatchRound,
      submitSoloAttempt,
      submitTrollAttempt,
      submitTwistAttempt,
      trollVariant,
      typoTaxMs,
    ]
  );

  const isClickOnlyMode =
    (session.kind === 'solo' &&
      Boolean(session.race.clickOnly || session.race.mirrored)) ||
    (session.kind === 'live-match' &&
      Boolean(liveMatch?.clickOnly || liveMatch?.mirrored)) ||
    (session.kind === 'twist' &&
      (isTwistDesktopKeyboardDisabled(session.twistSession.twist) ||
        session.twistSession.twist.mirrored)) ||
    (session.kind === 'troll' && session.trollSession.clickOnly !== false) ||
    (session.kind === 'custom-challenge' &&
      Boolean(session.customSession.clickOnly || session.customSession.mirrored));

  const showClickOnlyKeyboardWarning = useCallback(() => {
    setClickOnlyBlockedBanner('Real keyboard is off. Click the keys on screen.');
    const now = Date.now();
    if (now - clickOnlyVoiceCooldownRef.current > 3500) {
      clickOnlyVoiceCooldownRef.current = now;
      void soundEngine.playVoiceLine('mouse_only_keyboard_off');
    }
    if (clickOnlyBannerTimerRef.current !== null) {
      window.clearTimeout(clickOnlyBannerTimerRef.current);
    }
    clickOnlyBannerTimerRef.current = window.setTimeout(() => {
      clickOnlyBannerTimerRef.current = null;
      setClickOnlyBlockedBanner(null);
    }, 1800);
  }, []);

  const showHardwareKeyboardRequiredWarning = useCallback(() => {
    if (typingRef.current.phase !== 'countdown' && typingRef.current.phase !== 'racing') {
      return;
    }
    setClickOnlyBlockedBanner('Hardware keyboard required. Type on your physical keyboard.');
    if (clickOnlyBannerTimerRef.current !== null) {
      window.clearTimeout(clickOnlyBannerTimerRef.current);
    }
    clickOnlyBannerTimerRef.current = window.setTimeout(() => {
      clickOnlyBannerTimerRef.current = null;
      setClickOnlyBlockedBanner(null);
    }, 2000);
  }, []);

  const handleUntrustedInputEvent = useCallback(() => {
    if (typingRef.current.phase === 'countdown' || typingRef.current.phase === 'racing') {
      untrustedEventsCountRef.current += 1;
    }
  }, []);

  const handlePointerRelease = useCallback((pointerId: number, tsPerf: number) => {
    const downTs = activePointerDownPerfRef.current.get(pointerId);
    if (downTs === undefined) return;
    activePointerDownPerfRef.current.delete(pointerId);
    if (pointerHoldDurationsMsRef.current.length < 64) {
      pointerHoldDurationsMsRef.current.push(Math.max(0, Math.round(tsPerf - downTs)));
    }
  }, []);

  const isLiveReadyCheck = session.kind === 'live-match' && liveMatch?.status === 'ready-check';
  const isLiveRoundBreak = session.kind === 'live-match' && liveMatch?.status === 'round-over';
  const isCupRoundBreak = session.kind === 'cup-match' && activeCup?.sessionStatus === 'round-break';
  const isDojoRoundBreak =
    session.kind === 'bot-dojo' &&
    (activeDojo?.status === 'round-break' ||
      (!activeDojo && dojoLocalBreakState?.status === 'round-over'));
  const isRoundBreak = isLiveRoundBreak || isCupRoundBreak || isDojoRoundBreak;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.isTrusted) {
        if (typingRef.current.phase === 'countdown' || typingRef.current.phase === 'racing') {
          untrustedEventsCountRef.current += 1;
        }
        return;
      }
      if (e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const keyTs = performance.now();
      if (typingRef.current.phase === 'ready') {
        const activeEl =
          typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
        const focusedInteractive = activeEl?.closest(
          'button, a, input, select, textarea, [role="button"]'
        ) as HTMLElement | null;
        const focusedOtherControl = Boolean(
          focusedInteractive &&
            focusedInteractive.dataset?.testid !== 'rule-start-btn' &&
            focusedInteractive.dataset?.testid !== 'round-result-overlay'
        );
        const selfIsReady =
          session.kind === 'live-match' && liveMatch
            ? Boolean(liveMatch.readyBy?.[viewerUserId])
            : session.kind === 'cup-match' && activeCup
              ? Boolean(activeCup.readyBy?.[viewerUserId])
              : false;
        const action = resolveReadyScreenKeyAction(e.key, {
          hasRoundOverlay: Boolean(roundOverlay),
          hasRuleCard: Boolean(ruleAutoPlay),
          isLiveReadyCheck,
          isRoundBreak,
          selfReady: selfIsReady,
          focusedOtherControl,
        });
        if (action === 'dismiss-round-overlay') {
          if (focusedInteractive?.dataset?.testid === 'round-result-overlay') {
            return;
          }
          e.preventDefault();
          handleSkipRoundOverlay();
          return;
        }
        if (action === 'start-from-rule-card') {
          e.preventDefault();
          handleStartFromRuleCard();
          return;
        }
        if (action === 'start') {
          e.preventDefault();
          if (isLiveReadyCheck || isRoundBreak) {
            void triggerBreakOrReady();
          } else {
            void triggerStartGo();
          }
          return;
        }
        if (
          !focusedOtherControl &&
          (e.key === ' ' || e.key === 'Spacebar' || extractLetter(e.key))
        ) {
          e.preventDefault();
        }
        return;
      }

      if (e.key === ' ') {
        e.preventDefault();
        return;
      }

      const letter = extractKeyboardEventLetter(e);
      if (!letter) return;
      e.preventDefault();
      if (isClickOnlyMode) {
        if (typingRef.current.phase === 'countdown' || typingRef.current.phase === 'racing') {
          showClickOnlyKeyboardWarning();
        }
        return;
      }
      let effectiveLetter = letter;
      if (session.kind === 'troll' && typingRef.current.phase === 'racing') {
        const shuffleOn = keyTs < trollShuffleUntilPerfRef.current;
        const swapPair = trollKeySwapPairRef.current;
        const mirrorOn = keyTs < trollMirrorUntilPerfRef.current;
        const abcdOn = keyTs < trollAbcdUntilPerfRef.current || Boolean(trollVariant?.abcdLayout);
        const rowFlipOn =
          keyTs < trollRowFlipUntilPerfRef.current || Boolean(trollVariant?.flipRowsVertical);
        if (shuffleOn || swapPair || mirrorOn || abcdOn || rowFlipOn) {
          const baseShuffled = shuffleOn
            ? trollShuffledRows
            : abcdOn
              ? getAbcdQwertyRows()
              : null;
          let displayedRows = resolveEffectiveQwertyRows({
            shuffledRows: baseShuffled,
            keySwapPair: swapPair,
            mirrored: mirrorOn,
          });
          if (rowFlipOn) {
            displayedRows = flipRowsTopBottom(displayedRows);
          }
          effectiveLetter = remapPhysicalKeyForDisplayedRows(letter, displayedRows);
        }
      }
      if (typingRef.current.phase === 'racing' || typingRef.current.phase === 'countdown') {
        activeKeyDownPerfRef.current.set(e.code || letter, keyTs);
      }
      handleLetterInput(effectiveLetter, keyTs, {
        shiftSatisfied: e.shiftKey || e.getModifierState('CapsLock'),
        inputMethod: 'keyboard',
      });
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!e.isTrusted || e.isComposing || isClickOnlyMode) {
        return;
      }
      const keyId = e.code || extractKeyboardEventLetter(e) || '';
      if (keyId) {
        const downTs = activeKeyDownPerfRef.current.get(keyId);
        if (downTs !== undefined) {
          activeKeyDownPerfRef.current.delete(keyId);
          if (
            (typingRef.current.phase === 'racing' || typingRef.current.phase === 'finished') &&
            keyHoldDurationsMsRef.current.length < 64
          ) {
            keyHoldDurationsMsRef.current.push(Math.max(0, Math.round(performance.now() - downTs)));
          }
        }
      }
      if (settings.keyUpSound && typingRef.current.phase === 'racing' && extractLetter(e.key)) {
        soundEngine.playKeyUp(audioProfile);
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (typingRef.current.phase !== 'finished') {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('paste', onPaste);
    };
  }, [
    activeCup,
    audioProfile,
    handleLetterInput,
    handleSkipRoundOverlay,
    handleStartFromRuleCard,
    isClickOnlyMode,
    isLiveReadyCheck,
    isRoundBreak,
    liveMatch,
    roundOverlay,
    ruleAutoPlay,
    session.kind,
    settings.keyUpSound,
    showClickOnlyKeyboardWarning,
    triggerBreakOrReady,
    triggerStartGo,
    trollShuffledRows,
    trollVariant?.abcdLayout,
    trollVariant?.flipRowsVertical,
    viewerUserId,
  ]);

  // Auto-focus primary Start button on Ready screens (when focus isn't already on another control)
  useEffect(() => {
    if (typingState.phase !== 'ready' || roundOverlay) return undefined;
    const rafId = window.requestAnimationFrame(() => {
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        active !== document.body &&
        active.closest('button, a, input, select, textarea')
      ) {
        return;
      }
      const btn = document.querySelector<HTMLButtonElement>(
        '[data-testid="rule-start-btn"]:not([disabled])'
      );
      btn?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [typingState.phase, roundOverlay, ruleAutoPlay?.phase, isLiveReadyCheck, isRoundBreak]);

  // Note: We intentionally do NOT forfeit on `pagehide` so page reloads during an inter-round
  // break or live match restore right back into the active match via /api/init.
  // Explicit Leave forfeits immediately, and silent tab closes are detected by the server's
  // heartbeat disconnect timeout.

  const abandonActiveSeriesIfNeeded = async () => {
    if (
      session.kind === 'live-match' &&
      liveMatch &&
      liveMatch.status !== 'finished' &&
      liveMatch.status !== 'cancelled'
    ) {
      try {
        await apiClient.forfeitMatch(liveMatch.matchId);
      } catch {
        // Ignore network errors while exiting
      }
    } else if (
      session.kind === 'cup-match' &&
      activeCup &&
      activeCup.sessionStatus !== 'finished'
    ) {
      try {
        await apiClient.abandonCupMatch(activeCup.match.matchId, activeCup.cupDayKey);
      } catch {
        // Ignore network errors while exiting
      }
    } else if (
      session.kind === 'bot-dojo' &&
      activeDojo &&
      activeDojo.status !== 'finished'
    ) {
      try {
        await apiClient.abandonDojo();
      } catch {
        // Ignore network errors while exiting
      }
    }
  };

  const handleLeaveClick = async () => {
    soundEngine.stopActiveVoice();
    soundEngine.cancelScheduledCountdown({ preserveGo: false });
    const midRun =
      typingState.phase === 'countdown' || typingState.phase === 'racing' || isRoundBreak;
    const challengeSupportsLeaveSummary =
      session.kind === 'solo' ||
      session.kind === 'twist' ||
      session.kind === 'troll' ||
      session.kind === 'custom-challenge' ||
      session.kind === 'friend-ghost' ||
      session.kind === 'bot-dojo';

    await abandonActiveSeriesIfNeeded();

    if (midRun && challengeSupportsLeaveSummary && onLeaveMidRun) {
      submittedRef.current = true;
      onLeaveMidRun({
        sequence: [...typingState.sequence],
        keyLog: [...typingState.keyLog],
        cursor: typingState.cursor,
        mistakes: typingState.mistakes,
        accuracyPct: computeAccuracy(typingState.cursor, typingState.mistakes),
      });
      return;
    }

    onExitArena();
  };

  const handleGoHomeClick = async () => {
    soundEngine.cancelScheduledCountdown();
    soundEngine.stopActiveVoice();
    await abandonActiveSeriesIfNeeded();
    (onGoHome ?? onExitArena)();
  };

  const selfPlayer =
    session.kind === 'live-match' && liveMatch
      ? (liveMatch.players.find((p) => p.userId === viewerUserId) ?? session.viewer)
      : session.viewer ?? null;

  const oppPlayer =
    session.kind === 'live-match' && liveMatch
      ? liveMatch.players.find((p) => p.userId !== viewerUserId)
      : session.kind === 'bot-dojo'
        ? {
            userId: session.bot.id,
            username: session.bot.name,
            avatarUrl: null,
            isBot: true,
          }
        : session.kind === 'cup-match'
          ? {
              userId: session.cupSession.opponent.userId,
              username: session.cupSession.againstPacer
                ? `Pacer (${session.cupSession.opponent.username})`
                : session.cupSession.opponentSource === 'human-ghost'
                  ? `${session.cupSession.opponent.username} (Ghost)`
                  : session.cupSession.opponent.username,
              avatarUrl: session.cupSession.againstPacer
                ? null
                : session.cupSession.opponent.avatarUrl,
              isBot: session.cupSession.againstPacer || session.cupSession.opponent.isBot,
            }
          : session.kind === 'twist'
            ? {
                userId: session.twistSession.boss.id,
                username: `${session.twistSession.boss.name} (${formatMs(session.twistSession.bossTargetMs)})`,
                avatarUrl: null,
                isBot: true,
              }
            : session.kind === 'troll'
              ? {
                  userId: session.trollSession.gremlinGhost.userId,
                  username: `The Gremlin (${formatMs(session.trollSession.gremlinTargetMs)})`,
                  avatarUrl: null,
                  isBot: true,
                }
              : session.kind === 'custom-challenge' && session.customSession.hostGhost
                ? {
                    userId: session.customSession.hostGhost.userId,
                    username: `${session.customSession.hostUsername} (${formatMs(session.customSession.hostGhost.totalMs)})`,
                    avatarUrl: session.customSession.hostGhost.avatarUrl,
                    isBot: false,
                  }
                : session.kind === 'friend-ghost' && session.friendGhost
                  ? {
                      userId: session.friendGhost.userId,
                      username: `${session.friendName} (${formatMs(session.friendGhost.totalMs)})`,
                      avatarUrl: session.friendGhost.avatarUrl,
                      isBot: false,
                    }
                  : null;

  const isBotOpp =
    Boolean(oppPlayer?.isBot) ||
    session.kind === 'cup-match' ||
    session.kind === 'twist' ||
    session.kind === 'troll' ||
    session.kind === 'custom-challenge' ||
    session.kind === 'friend-ghost';
  const rivalCursor = isBotOpp ? botGhostCursor : realtimeRivalCursor;
  const stunned = typingState.phase === 'racing' && stunRatio > 0;
  const twistMirrored =
    (session.kind === 'solo' && Boolean(session.race.mirrored)) ||
    (session.kind === 'twist' && session.twistSession.twist.mirrored) ||
    (session.kind === 'live-match' && Boolean(liveMatch?.mirrored)) ||
    (session.kind === 'custom-challenge' && session.customSession.mirrored) ||
    trollMirror;
  const blindAfterIndex =
    session.kind === 'solo'
      ? session.race.blindAfterIndex
      : session.kind === 'twist'
        ? session.twistSession.twist.blindAfterIndex
        : undefined;
  const blindAfterActive =
    blindAfterIndex !== undefined &&
    blindAfterIndex !== null &&
    typingState.phase === 'racing' &&
    typingState.cursor >= blindAfterIndex;
  const memoryHidden =
    memoryFlashMs > 0 && typingState.phase === 'racing' && elapsedMs >= memoryFlashMs;
  const tugDelta = isTugOfWar ? Math.max(-10, Math.min(10, typingState.cursor - rivalCursor)) : 0;
  const tugPct = Math.round(((tugDelta + 10) / 20) * 100);
  const pressureTrailing =
    isPressureMode && typingState.phase === 'racing' && typingState.cursor < rivalCursor;

  const twistBlackoutActive =
    (session.kind === 'twist' &&
      session.twistSession.twist.blackoutAfterMs !== null &&
      typingState.phase === 'racing' &&
      elapsedMs >= session.twistSession.twist.blackoutAfterMs) ||
    (session.kind === 'custom-challenge' &&
      session.customSession.blackoutImmediate &&
      typingState.phase === 'racing') ||
    blindAfterActive ||
    trollBlackoutBlink ||
    trollGhostKey;

  const trollShuffleScrambled =
    session.kind === 'troll' &&
    (trollShuffleActive ||
      trollTapScrambleLeft > 0 ||
      (Boolean(trollVariant?.scrambleEveryTap) && trollChaosSeq > 0));
  const trollShuffleShaking = trollShake;
  const trollAbcdLayoutOn =
    session.kind === 'troll' && (trollAbcdActive || Boolean(trollVariant?.abcdLayout));
  const trollRowFlippedOn =
    session.kind === 'troll' && (trollRowFlipActive || Boolean(trollVariant?.flipRowsVertical));
  const trollEffectiveCustomRows = useMemo(() => {
    if (session.kind !== 'troll') return undefined;
    const anyCustom =
      trollShuffleScrambled ||
      trollAbcdLayoutOn ||
      trollRowFlippedOn ||
      Boolean(trollKeySwapPair) ||
      trollMirror;
    if (!anyCustom) return undefined;
    const baseShuffled = trollShuffleScrambled
      ? trollShuffledRows
      : trollAbcdLayoutOn
        ? getAbcdQwertyRows()
        : QWERTY_ROWS.map((r) => [...r]);
    const resolved = resolveEffectiveQwertyRows({
      shuffledRows: baseShuffled,
      keySwapPair: trollKeySwapPair,
      mirrored: trollMirror,
    });
    return trollRowFlippedOn ? flipRowsTopBottom(resolved) : resolved;
  }, [
    session.kind,
    trollAbcdLayoutOn,
    trollKeySwapPair,
    trollMirror,
    trollRowFlippedOn,
    trollShuffleScrambled,
    trollShuffledRows,
  ]);

  const trollKeyDisplayMap = useMemo(() => {
    if (session.kind !== 'troll') return undefined;
    const memeKeycaps = trollMemeCapsActive || Boolean(trollVariant?.memeKeycaps);
    const crookedTilt = trollDrunkTiltActive || Boolean(trollVariant?.upsideDownTilt);
    if (!memeKeycaps && !crookedTilt) return undefined;
    const nextTarget = typingState.sequence[typingState.cursor] ?? 'Z';
    const upcoming = typingState.sequence.slice(typingState.cursor + 1, typingState.cursor + 4);
    return buildTrollKeyDisplayMap({
      seed: `${session.trollSession.dayKey}:${trollVariant?.id ?? 'base'}:c${typingState.cursor}:s${trollChaosSeq}`,
      targetLetter: nextTarget,
      upcomingLetters: upcoming,
      memeKeycaps,
      crookedTilt,
    });
  }, [
    session,
    trollChaosSeq,
    trollDrunkTiltActive,
    trollMemeCapsActive,
    trollVariant?.id,
    trollVariant?.memeKeycaps,
    trollVariant?.upsideDownTilt,
    typingState.cursor,
    typingState.sequence,
  ]);

  const selfScore =
    session.kind === 'live-match' && liveMatch
      ? (liveMatch.scores[viewerUserId] ?? 0)
      : session.kind === 'cup-match'
        ? cupPlayerScore
        : dojoPlayerScore;
  const oppScore =
    session.kind === 'live-match' && liveMatch && oppPlayer
      ? (liveMatch.scores[oppPlayer.userId] ?? 0)
      : session.kind === 'cup-match'
        ? cupOppScore
        : dojoBotScore;

  const totalLetters = typingState.sequence.length;
  const accuracy = computeAccuracy(
    Math.max(typingState.cursor, typingState.keyTimestampsMs.length),
    typingState.mistakes
  );
  const targetLetter = typingState.sequence[typingState.cursor] ?? '✓';
  const nextLetter = typingState.sequence[typingState.cursor + 1] ?? null;

  const isLast5Sec =
    typingState.phase === 'racing' && limitMs !== null && limitMs - elapsedMs <= 5000;

  const soloGhosts = useMemo(() => {
    if (session.kind !== 'solo' || !settings.showGhosts) return [];
    return session.race.ghosts.slice(0, 3);
  }, [session, settings.showGhosts]);

  const selfReady =
    session.kind === 'live-match' && liveMatch
      ? Boolean(liveMatch.readyBy?.[viewerUserId])
      : session.kind === 'cup-match' && activeCup
        ? Boolean(activeCup.readyBy?.[viewerUserId])
        : session.kind === 'bot-dojo'
          ? activeDojo
            ? Boolean(activeDojo.readyBy?.[viewerUserId])
            : Boolean(dojoLocalBreakState?.readyBy?.[viewerUserId])
          : false;
  const oppReady =
    session.kind === 'live-match' && liveMatch && oppPlayer
      ? Boolean(liveMatch.readyBy?.[oppPlayer.userId])
      : session.kind === 'cup-match' && activeCup && oppPlayer
        ? Boolean(activeCup.readyBy?.[oppPlayer.userId])
        : session.kind === 'bot-dojo'
          ? activeDojo
            ? Boolean(activeDojo.readyBy?.[session.bot.id])
            : Boolean(dojoLocalBreakState?.readyBy?.[session.bot.id])
          : false;
  const keyboardModeBadge = useMemo<string | null>(() => {
    if (session.kind === 'solo') {
      return session.race.mode === 'sprint' ? 'SPRINT' : 'SOLO';
    }
    if (session.kind === 'twist') return 'TWIST';
    if (session.kind === 'troll') return trollVariant?.badge ?? 'TROLL';
    if (session.kind === 'cup-match') return 'CUP';
    if (session.kind === 'bot-dojo') return 'DOJO';
    return '1v1';
  }, [session, trollVariant?.badge]);

  const isReadyCheck = isLiveReadyCheck;

  type RoundBreakData = Omit<
    RoundBreakUiProps,
    'onReady' | 'canHearRules' | 'voicePlaying' | 'onHearRules' | 'onSkipVoice'
  >;

  let roundBreakData: RoundBreakData | null = null;
  if (isRoundBreak) {
    if (session.kind === 'live-match' && liveMatch && liveMatch.status === 'round-over') {
      const lastRound = liveMatch.roundHistory[liveMatch.roundHistory.length - 1];
      const completedRound = lastRound?.roundNumber ?? Math.max(1, liveMatch.currentRound - 1);
      const selfTimeMs = lastRound?.players[viewerUserId]?.validTimeMs ?? null;
      const oppTimeMs = oppPlayer
        ? (lastRound?.players[oppPlayer.userId]?.validTimeMs ?? null)
        : null;
      roundBreakData = {
        completedRound,
        nextRound: liveMatch.currentRound,
        seriesFormat: liveMatch.seriesFormat,
        selfName: selfPlayer?.username ?? 'You',
        oppName: oppPlayer?.username ?? 'Opponent',
        selfScore: liveMatch.scores[viewerUserId] ?? 0,
        oppScore: oppPlayer ? (liveMatch.scores[oppPlayer.userId] ?? 0) : 0,
        selfTimeMs,
        oppTimeMs,
        wonRound: lastRound?.winnerUserId === viewerUserId,
        replayed: Boolean(lastRound?.replayed),
        breakLeftSec: readyLeftSec,
        selfReady: Boolean(liveMatch.readyBy?.[viewerUserId]),
        oppReady: oppPlayer ? Boolean(liveMatch.readyBy?.[oppPlayer.userId]) : false,
        oppIsInstantBot: Boolean(oppPlayer?.isBot),
        pending: readyActionPending,
        nextRoundLabel: liveMatch.mixedBo7
          ? (liveMatch.nextRoundRuleLabel ?? liveMatch.sequenceMode)
          : undefined,
      };
    } else if (
      session.kind === 'cup-match' &&
      activeCup &&
      activeCup.sessionStatus === 'round-break'
    ) {
      const results = activeCup.roundResults ?? [];
      const lastRound = results[results.length - 1];
      const completedRound = lastRound?.roundNumber ?? Math.max(1, cupRound - 1);
      roundBreakData = {
        completedRound,
        nextRound: activeCup.currentRound ?? cupRound,
        seriesFormat: activeCup.seriesFormat,
        selfName: selfPlayer?.username ?? 'You',
        oppName: oppPlayer?.username ?? 'Opponent',
        selfScore: activeCup.playerScore ?? cupPlayerScore,
        oppScore: activeCup.opponentScore ?? cupOppScore,
        selfTimeMs: lastRound?.playerTimeMs ?? null,
        oppTimeMs: lastRound?.ghostTimeMs ?? null,
        wonRound: Boolean(lastRound?.won),
        replayed: false,
        breakLeftSec: readyLeftSec,
        selfReady: Boolean(activeCup.readyBy?.[viewerUserId]),
        oppReady,
        oppIsInstantBot: false,
        pending: readyActionPending,
        nextRoundLabel: activeCup.match.roundLabel,
      };
    } else if (session.kind === 'bot-dojo') {
      const results = activeDojo ? activeDojo.roundResults : dojoLocalResults;
      const lastRound = results[results.length - 1];
      const completedRound = lastRound?.roundNumber ?? Math.max(1, dojoRound - 1);
      roundBreakData = {
        completedRound,
        nextRound: activeDojo ? activeDojo.currentRound : dojoRound,
        seriesFormat: activeDojo ? activeDojo.seriesFormat : session.seriesFormat,
        selfName: selfPlayer?.username ?? 'You',
        oppName: session.bot.name,
        selfScore: activeDojo ? activeDojo.playerScore : dojoPlayerScore,
        oppScore: activeDojo ? activeDojo.botScore : dojoBotScore,
        selfTimeMs: lastRound?.playerTimeMs ?? null,
        oppTimeMs: lastRound?.botTimeMs ?? null,
        wonRound: Boolean(lastRound?.won),
        replayed: false,
        breakLeftSec: readyLeftSec,
        selfReady: activeDojo
          ? Boolean(activeDojo.readyBy?.[viewerUserId])
          : Boolean(dojoLocalBreakState?.readyBy?.[viewerUserId]),
        oppReady,
        oppIsInstantBot: false,
        pending: readyActionPending,
      };
    }
  }

  // Final round cursors shown during inter-round break so both lanes display completed counts (e.g. 26/26)
  const oppPlayerUserId = oppPlayer?.userId ?? null;
  const completedRoundCursors = useMemo(() => {
    if (!isRoundBreak) return null;
    if (session.kind === 'live-match' && liveMatch) {
      const last = liveMatch.roundHistory[liveMatch.roundHistory.length - 1];
      if (!last) return null;
      return {
        selfCursor: last.players[viewerUserId]?.cursor ?? last.letterCount,
        oppCursor: oppPlayerUserId ? (last.players[oppPlayerUserId]?.cursor ?? last.letterCount) : 0,
        total: last.letterCount,
      };
    }
    if (session.kind === 'cup-match' && activeCup) {
      const last = activeCup.roundResults?.[activeCup.roundResults.length - 1];
      if (!last) return null;
      const prevLen =
        activeCup.roundsData.find((r) => r.roundNumber === last.roundNumber)?.sequence.length ??
        typingState.sequence.length;
      return {
        selfCursor: last.playerCursor ?? (last.playerTimeMs !== null ? prevLen : 0),
        oppCursor: last.oppCursor ?? prevLen,
        total: prevLen,
      };
    }
    if (session.kind === 'bot-dojo') {
      const results = activeDojo ? activeDojo.roundResults : dojoLocalResults;
      const last = results[results.length - 1];
      if (!last) return null;
      const len = typingState.sequence.length;
      return {
        selfCursor: last.playerCursor ?? (last.playerTimeMs !== null ? len : 0),
        oppCursor: last.botCursor ?? len,
        total: len,
      };
    }
    return null;
  }, [
    activeCup,
    activeDojo,
    dojoLocalResults,
    isRoundBreak,
    liveMatch,
    oppPlayerUserId,
    session.kind,
    typingState.sequence.length,
    viewerUserId,
  ]);

  const displayTotalLetters = completedRoundCursors?.total ?? totalLetters;
  const displaySelfCursor = completedRoundCursors?.selfCursor ?? typingState.cursor;
  const baseRivalCursor = completedRoundCursors?.oppCursor ?? rivalCursor;
  const displayRivalCursor =
    completedRoundCursors || !isStealMode
      ? baseRivalCursor
      : Math.min(displayTotalLetters, baseRivalCursor + typingState.mistakes);
  const displayPlayerPct = countdownSprint
    ? limitMs && typingState.phase === 'racing'
      ? Math.min(100, Math.round((elapsedMs / Math.max(1, limitMs)) * 100))
      : 0
    : Math.round((displaySelfCursor / Math.max(1, displayTotalLetters)) * 100);
  const displayRivalPct = Math.round(
    (displayRivalCursor / Math.max(1, displayTotalLetters)) * 100
  );
  const displayRivalLetter =
    displayRivalCursor >= displayTotalLetters
      ? '✓'
      : (typingState.sequence[displayRivalCursor] ?? 'A');

  // v0.0.31 Part 5: Show full-screen ~2.5s Round Result overlay BEFORE RoundBreakPanel
  // on non-final rounds in multi-round matches (never on 1-round Bo1 days or match-deciding round).
  const roundBreakOverlayKey =
    isRoundBreak && roundBreakData && roundBreakData.seriesFormat > 1
      ? `${session.kind}:${roundBreakData.completedRound}:${roundBreakData.selfScore}-${roundBreakData.oppScore}:${
          roundBreakData.replayed ? 'draw' : roundBreakData.wonRound ? 'win' : 'lose'
        }`
      : null;

  useEffect(() => {
    if (!roundBreakOverlayKey || !roundBreakData || roundBreakData.seriesFormat <= 1) return;
    if (shownRoundOverlayKeysRef.current.has(roundBreakOverlayKey)) return;
    shownRoundOverlayKeysRef.current.add(roundBreakOverlayKey);

    const outcome: 'win' | 'lose' | 'draw' = roundBreakData.replayed
      ? 'draw'
      : roundBreakData.wonRound
        ? 'win'
        : 'lose';

    setRoundOverlay({
      key: roundBreakOverlayKey,
      roundNumber: roundBreakData.completedRound,
      outcome,
      selfTimeMs: roundBreakData.selfTimeMs,
      oppTimeMs: roundBreakData.oppTimeMs,
      oppName: roundBreakData.oppName,
      selfScore: roundBreakData.selfScore,
      oppScore: roundBreakData.oppScore,
    });

    if (outcome !== 'draw') {
      soundEngine.playRoundEnd(outcome === 'win', audioProfile);
    }
    const voiceOff =
      audioProfile === 'mute' ||
      settings.masterMuted ||
      !settings.voiceEnabled ||
      settings.voiceVolume <= 0.01;
    if (!voiceOff) {
      void soundEngine.playRoundResultVoice(roundBreakData.completedRound, outcome);
    }

    if (roundOverlayTimerRef.current !== null) {
      window.clearTimeout(roundOverlayTimerRef.current);
    }
    roundOverlayTimerRef.current = window.setTimeout(() => {
      roundOverlayTimerRef.current = null;
      setRoundOverlay(null);
    }, 2500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundBreakOverlayKey]);

  const headerTitle =
    session.kind === 'solo'
      ? session.race.challengeName
      : session.kind === 'live-match'
        ? liveMatch?.unrankedBotFallback && liveMatch.mode !== 'duel-daily'
          ? 'Unranked: vs bot'
          : liveMatch?.mode === 'duel-daily'
            ? liveMatch.seriesFormat === 1
              ? '1v1 Daily · 1 round'
              : `1v1 Daily · Round ${liveMatch.currentRound}`
            : liveMatch?.mode === 'friend'
              ? liveMatch.seriesFormat === 1
                ? 'Friend Duel · 1 round'
                : `Friend Duel · Round ${liveMatch.currentRound}`
              : liveMatch?.seriesFormat === 1
                ? 'Ranked 1v1 · 1 round'
                : `Ranked 1v1 · Round ${liveMatch?.currentRound ?? 1}`
        : session.kind === 'cup-match'
          ? `${session.cupSession.match.roundLabel} · R${cupRound}/${session.cupSession.seriesFormat}`
          : session.kind === 'twist'
            ? `Daily Twist · ${session.twistSession.twist.name}`
            : session.kind === 'troll'
              ? `Daily Troll · ${trollVariant?.name ?? 'The Gremlin'}`
              : session.kind === 'custom-challenge'
                ? `Challenge · ${session.customSession.ruleLabel}`
                : session.kind === 'friend-ghost'
                  ? session.mode === 'record'
                    ? `Record Ghost · Room ${session.code}`
                    : `Ghost 1v1 vs ${session.friendName}`
                  : `Dojo vs ${session.bot.name} · Round ${dojoRound}`;

  const renderTrollReadyCard = (includeClickNotice: boolean) => {
    if (session.kind !== 'troll' || !trollVariant) return null;
    return (
      <div
        className="w-full max-w-xl space-y-2 rounded-2xl border border-lime-400/35 bg-lime-500/10 px-3.5 py-2.5 text-center"
        data-testid="troll-ready-card"
      >
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-wider text-lime-700 dark:text-lime-300">
          <span>
            {trollVariant.badge} · {session.trollSession.pranks.length} Secret Pranks
            {session.trollSession.difficultyLabel
              ? ` (${session.trollSession.difficultyLabel})`
              : ''}
          </span>
          <span className="text-ink-3">·</span>
          <span>Target {formatMs(session.trollSession.gremlinTargetMs)}</span>
        </div>
        <div className="text-xs font-semibold text-ink">{trollVariant.tagline}</div>
        {includeClickNotice && isClickOnlyMode && (
          <div
            className="rounded-xl bg-amber-500/15 px-3 py-1 text-xs font-extrabold text-amber-700 dark:text-amber-300"
            data-testid="click-only-rule-notice"
          >
            Mouse / touch only — physical keyboard disabled so you feel every flip!
          </div>
        )}
        {onSwitchTrollVariant && (
          <div className="space-y-1 pt-0.5" data-testid="troll-variant-switcher">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-3">
              {session.trollSession.isPractice
                ? 'Try Any Chaos Variant (Practice)'
                : 'Today’s Ranked Chaos · Or try another mode'}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1">
              {TROLL_CHAOS_VARIANTS.map((v) => {
                const selected = trollVariant.id === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onSwitchTrollVariant(v.id)}
                    data-testid={`troll-variant-btn-${v.id}`}
                    className={`cursor-pointer rounded-full px-2.5 py-0.5 font-mono text-[10px] font-extrabold transition ${
                      selected
                        ? 'bg-accent text-[var(--color-accent-ink)] shadow-xs'
                        : 'subtile text-ink-2 hover:border-accent hover:text-ink'
                    }`}
                  >
                    {v.badge}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderCupReadyCard = (inRuleCard = false) => {
    if (session.kind !== 'cup-match' || !activeCup) return null;
    const isHumanGhost = activeCup.opponentSource === 'human-ghost';
    return (
      <div
        className={`${
          inRuleCard ? 'w-full' : 'mx-auto w-full max-w-xl'
        } space-y-2 rounded-2xl border border-accent/35 bg-accent/10 px-3.5 py-2.5 text-center`}
        data-testid="cup-ready-card"
      >
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-wider text-accent">
          <span className="inline-flex items-center gap-1">
            <Trophy className="h-3.5 w-3.5 text-amber-500" />
            {activeCup.match.roundLabel}
          </span>
          <span className="text-ink-3">·</span>
          <span>Bo{activeCup.seriesFormat}</span>
          {typeof activeCup.opponentTargetMs === 'number' && activeCup.opponentTargetMs > 0 && (
            <>
              <span className="text-ink-3">·</span>
              <span className="font-mono text-win">
                Avg Ghost {formatMs(activeCup.opponentTargetMs)}
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-ink">
          <span>
            vs <strong className="font-extrabold">{activeCup.opponent.username}</strong>
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-extrabold ${
              isHumanGhost
                ? 'bg-emerald-500/15 text-win'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            {isHumanGhost ? (
              <>
                <Ghost className="h-3 w-3" />
                Live Human Contender Ghost
              </>
            ) : (
              <>
                <Bot className="h-3 w-3" />
                Calibrated Cup Bot
              </>
            )}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`dot-matrix flex h-dvh w-full flex-col justify-between overflow-hidden bg-[var(--color-bg)] px-2 py-1.5 sm:px-5 sm:py-4 ${
        trollShuffleShaking ? 'animate-troll-shake' : ''
      }`}
    >
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2">
        {typingState.phase === 'ready' && !isReadyCheck && !isRoundBreak ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleLeaveClick()}
              className="btn btn-ghost btn-sm px-2 text-xs"
              aria-label="Back"
              data-testid="nav-back-btn"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
            <button
              type="button"
              onClick={() => void handleGoHomeClick()}
              className="btn btn-ghost btn-sm px-2 text-xs"
              aria-label="Home"
              data-testid="nav-home-btn"
            >
              <Home className="h-3.5 w-3.5" />
              Home
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handleLeaveClick()}
            className="btn btn-ghost btn-sm px-2 text-xs"
            data-testid="arena-leave-btn"
          >
            <ArrowLeft className="h-4 w-4" />
            Leave
          </button>
        )}

        <div className="min-w-0 text-center">
          <div className="truncate font-mono text-xs font-extrabold uppercase tracking-wider text-accent">
            {headerTitle}
          </div>
          {session.kind === 'solo' && session.race.isPractice && (
            <div className="text-[10px] font-bold text-ink-3">Practice Attempt</div>
          )}
          {session.kind === 'twist' && session.twistSession.isPractice && (
            <div className="text-[10px] font-bold text-ink-3">Practice Twist</div>
          )}
        </div>

        <div className="flex items-center gap-1">
          <TopAudioControls
            musicEnabled={musicEnabled}
            onToggleMusic={onToggleMusic}
            soundMuted={soundMuted}
            onToggleSound={onToggleSound}
            compact
          />

          <button
            type="button"
            onClick={onToggleTheme}
            className="btn btn-ghost btn-sm px-2"
            title="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <div
        className="mx-auto w-full max-w-4xl space-y-1.5 sm:space-y-2"
        data-testid="arena-stage"
        data-phase={typingState.phase}
        data-cursor={typingState.cursor}
      >
        {/* Timer + live stats */}
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-baseline gap-2">
            <span
              className={`font-mono text-3xl font-extrabold tracking-tight sm:text-4xl ${
                typingState.phase === 'countdown'
                  ? 'text-accent'
                  : isLast5Sec
                    ? 'text-danger'
                    : 'text-ink'
              }`}
            >
              {isRoundBreak && roundBreakData && roundBreakData.selfTimeMs !== null
                ? formatMs(roundBreakData.selfTimeMs)
                : typingState.phase === 'ready'
                  ? countdownSprint
                    ? '10.0s'
                    : '0.000s'
                  : typingState.phase === 'countdown'
                    ? fakeGoLabel
                      ? fakeGoLabel
                      : countdownNum > 0
                        ? `${countdownNum}...`
                        : 'GO!'
                    : countdownSprint && limitMs !== null
                      ? `${Math.max(0, (limitMs - elapsedMs) / 1000).toFixed(1)}s`
                      : formatMs(
                          submittedTimeMs ??
                            elapsedMs +
                              (typoTaxMs > 0 ? typingState.mistakes * typoTaxMs : 0) +
                              fakeGoPenaltyMs
                        )}
            </span>
            {typoTaxMs > 0 && typingState.mistakes > 0 && (
              <span className="rounded-full bg-rose-500/20 px-2 py-0.5 font-mono text-xs font-extrabold text-danger">
                +{((typingState.mistakes * typoTaxMs) / 1000).toFixed(1)}s tax
              </span>
            )}
            {countdownSprint && (
              <span
                className="rounded-full bg-accent/15 px-2.5 py-0.5 font-mono text-xs font-extrabold text-accent"
                data-testid="countdown-sprint-count"
              >
                {typingState.cursor} letters
              </span>
            )}
            {fakeGoPenaltyMs > 0 && (
              <span className="rounded-full bg-rose-500/20 px-2 py-0.5 font-mono text-xs font-extrabold text-danger">
                +{(fakeGoPenaltyMs / 1000).toFixed(1)}s
              </span>
            )}
            {limitMs !== null && !countdownSprint && (
              <span className="font-mono text-xs font-bold text-ink-3">
                / {formatLimitSeconds(limitMs)} limit
              </span>
            )}
          </div>

          {settings.showLiveStats && (
            <div className="flex items-center gap-2 font-mono text-xs font-bold text-ink-2">
              {comboCount >= 5 && (
                <span
                  data-testid="combo-fever-pill"
                  className={`animate-combo-flame inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-extrabold transition-colors ${
                    comboCount >= 20
                      ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-black shadow-[0_0_12px_rgba(245,158,11,0.55)]'
                      : comboCount >= 12
                        ? 'bg-accent/20 text-accent ring-1 ring-accent/40'
                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  {comboCount}x{comboCount >= 20 ? ' BLAZING' : comboCount >= 12 ? ' FEVER' : ''}
                </span>
              )}
              <span>{accuracy}% acc</span>
              {typingState.mistakes > 0 && (
                <span className="text-danger">{typingState.mistakes} err</span>
              )}
            </div>
          )}
        </div>

        {/* Lanes: YOU + Opponent (or Solo Ghosts) */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          <div className="subtile relative flex items-center gap-2.5 rounded-xl px-3 py-1.5">
            {selfPlayer && activeEmotes[selfPlayer.userId] && (
              <span className="absolute -top-4 left-3 rounded-full border border-white/15 bg-[var(--color-surface)] px-2 py-0.5 text-sm shadow-md">
                {activeEmotes[selfPlayer.userId]?.emote}
              </span>
            )}
            {selfPlayer ? (
              <AvatarCircle
                username={selfPlayer.username}
                avatarUrl={selfPlayer.avatarUrl}
                size="xs"
              />
            ) : null}
            <span className="font-mono text-xs font-extrabold text-accent">YOU</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-accent transition-all duration-75"
                style={{ width: `${displayPlayerPct}%` }}
              />
            </div>
            <span className="font-mono text-xs font-bold text-ink" data-testid="self-lane-progress">
              {oppPlayer && session.kind !== 'twist' ? `${selfScore} · ` : ''}
              {countdownSprint
                ? `${displaySelfCursor} ${displaySelfCursor === 1 ? 'letter' : 'letters'}`
                : `${displaySelfCursor}/${displayTotalLetters}`}
            </span>
          </div>

          {oppPlayer && settings.showRivalGhost && (
            <div className="subtile relative flex items-center gap-2 rounded-xl px-3 py-1.5">
              {activeEmotes[oppPlayer.userId] && (
                <span className="absolute -top-4 left-3 rounded-full border border-white/15 bg-[var(--color-surface)] px-2 py-0.5 text-sm shadow-md">
                  {activeEmotes[oppPlayer.userId]?.emote}
                </span>
              )}
              <AvatarBadge
                username={oppPlayer.username}
                avatarUrl={oppPlayer.avatarUrl}
                isBot={oppPlayer.isBot}
                size="xs"
              />
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                <div
                  className="h-full rounded-full bg-[#FF4D6D] transition-all duration-75"
                  style={{ width: `${displayRivalPct}%` }}
                />
              </div>
              <span className="whitespace-nowrap rounded-md bg-rose-500/12 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-danger">
                on {displayRivalLetter}
              </span>
              <span className="font-mono text-xs font-bold text-ink-2" data-testid="opp-lane-progress">
                {session.kind !== 'twist' ? `${oppScore} · ` : ''}
                {displayRivalCursor}/{displayTotalLetters}
              </span>
            </div>
          )}

          {soloGhosts.map((ghost, idx) => {
            const ghostMax = countdownSprint
              ? Math.max(1, ghost.cursor ?? ghost.offsetsMs.length)
              : Math.max(1, totalLetters);
            const gCursor =
              typingState.phase === 'racing'
                ? Math.min(ghostMax, computeGhostCursorAtElapsed(ghost.offsetsMs, elapsedMs))
                : 0;
            const gPct = Math.round((gCursor / ghostMax) * 100);
            const gChar = countdownSprint
              ? `${gCursor} letters`
              : gCursor >= totalLetters
                ? '✓'
                : (typingState.sequence[gCursor] ?? 'A');
            const label = ghost.isOwnPb
              ? 'YOUR PB'
              : idx === 0
                ? `#1 ${ghost.username}`
                : ghost.username;
            return (
              <div
                key={`${ghost.userId}-${ghost.isOwnPb ? 'pb' : idx}`}
                className="subtile flex items-center gap-2 rounded-xl px-3 py-1.5 opacity-85"
              >
                <AvatarCircle
                  username={ghost.username}
                  avatarUrl={ghost.avatarUrl}
                  size="xs"
                />
                <span className="max-w-[130px] break-words font-mono text-[11px] font-bold leading-tight text-ink-2">
                  {label}
                </span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-slate-400 transition-all duration-75 dark:bg-white/40"
                    style={{ width: `${gPct}%` }}
                  />
                </div>
                <span className="font-mono text-[11px] font-bold text-ink-3">{gChar}</span>
              </div>
            );
          })}
          {isTugOfWar && (
            <div
              className="subtile col-span-full space-y-1 rounded-xl px-3 py-1.5"
              data-testid="tug-of-war-bar"
            >
              <div className="flex items-center justify-between font-mono text-[10px] font-extrabold uppercase tracking-wider">
                <span className="text-accent">YOU PULL</span>
                <span className="text-ink">
                  ⚡ TUG OF WAR ({tugDelta >= 0 ? `+${tugDelta}` : tugDelta})
                </span>
                <span className="text-danger">RIVAL PULL</span>
              </div>
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-gradient-to-r from-accent/35 via-white/10 to-rose-500/35">
                <div
                  className="absolute top-0 bottom-0 w-2.5 -translate-x-1/2 rounded-full bg-amber-400 shadow"
                  style={{ left: `${tugPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {(isStealMode || isPressureMode || isBo7Mixed || isHandicapMode) && typingState.phase === 'racing' && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold">
            {isStealMode && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-amber-700 dark:text-amber-300">
                Steal · Rival +{typingState.mistakes} free {typingState.mistakes === 1 ? 'letter' : 'letters'}
              </span>
            )}
            {isHandicapMode && (
              <span
                className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-emerald-700 dark:text-emerald-300"
                data-testid="handicap-active-badge"
              >
                {selfHandicapMs > 0
                  ? `⚖️ Elo Handicap · -${(selfHandicapMs / 1000).toFixed(2)}s edge`
                  : '⚖️ Elo Balanced'}
              </span>
            )}
            {isPressureMode && (
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono ${
                  pressureTrailing ? 'bg-rose-500/20 text-danger' : 'bg-accent/12 text-accent'
                }`}
              >
                {pressureTrailing
                  ? 'PRESSURE: Catch up to restore size!'
                  : 'Pressure Mode · Lead to keep full size'}
              </span>
            )}
            {isBo7Mixed && liveMatch && (
              <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 font-mono text-accent">
                Bo7 Mixed · Round {liveMatch.currentRound}/7 (First to 4)
              </span>
            )}
          </div>
        )}

        {/* Rule Card (stays on screen with big Start button — never auto-starts countdown) */}
        {ruleAutoPlay && (typingState.phase === 'ready' || isReadyCheck) && !isRoundBreak && (
          <div
            className="card-glass space-y-3 border border-accent/35 p-4 text-center shadow-lg sm:p-5"
            data-testid="rule-autoplay-card"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-2.5 py-1 font-mono text-[10px] font-extrabold uppercase tracking-wider text-accent">
                {ruleAutoPlay.phase === 'loading' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : ruleAutoPlay.phase === 'fallback' ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : ruleAutoPlay.phase === 'playing' ? (
                  <Volume2 className="h-3.5 w-3.5 animate-pulse" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Today&apos;s Rule
              </span>
              <span
                className="font-mono text-[11px] font-bold text-ink-3"
                data-testid="rule-autoplay-status"
                data-phase={ruleAutoPlay.phase}
              >
                {ruleAutoPlay.phase === 'loading'
                  ? 'Loading rules...'
                  : ruleAutoPlay.phase === 'fallback'
                    ? 'Captions only'
                    : ruleAutoPlay.phase === 'ready'
                      ? 'Ready to start'
                      : ruleAutoPlay.ruleIds.length > 1
                        ? `Rule ${ruleAutoPlay.activeIndex + 1} of ${ruleAutoPlay.ruleIds.length}`
                        : 'Listening…'}
              </span>
            </div>

            <div className="space-y-2">
              {ruleAutoPlay.ruleIds.map((rid, idx) => {
                const rDef = getRuleById(rid);
                if (!rDef) return null;
                const isCurrent = idx === ruleAutoPlay.activeIndex;
                return (
                  <div
                    key={rid}
                    className={`rounded-2xl border px-3.5 py-2.5 text-left transition-all ${
                      isCurrent
                        ? 'border-accent/45 bg-accent/10'
                        : 'border-black/8 bg-black/[0.02] opacity-70 dark:border-white/10 dark:bg-white/[0.03]'
                    }`}
                  >
                    <div className="text-base font-extrabold tracking-tight text-ink sm:text-lg">
                      {rDef.name}
                    </div>
                    <p className="mt-0.5 text-xs font-semibold leading-snug text-ink-2 sm:text-sm">
                      {rDef.description}
                    </p>
                  </div>
                );
              })}
            </div>

            {isClickOnlyMode && (
              <div
                className="rounded-xl bg-amber-500/15 px-3 py-1.5 text-xs font-extrabold text-amber-700 dark:text-amber-300"
                data-testid="click-only-rule-notice"
              >
                Mouse only. Your real keyboard won&apos;t work in this one.
              </div>
            )}

            {renderTrollReadyCard(false)}

            {renderCupReadyCard(true)}

            {isReadyCheck && liveMatch && (
              <div className="space-y-2 rounded-2xl border border-black/8 bg-black/[0.02] p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
                <div className="flex items-center justify-between text-[11px] font-bold text-ink-3">
                  <span>
                    {liveMatch.seriesFormat === 1 ? '1 round' : `Bo${liveMatch.seriesFormat}`}
                  </span>
                  <span className="font-mono text-accent">{readyLeftSec}s left</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5" data-testid="ready-check-tiles">
                  <div
                    className="subtile flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl px-2.5 py-3 text-center"
                    data-testid="ready-check-self-tile"
                  >
                    <AvatarCircle
                      username={selfPlayer?.username ?? 'You'}
                      avatarUrl={selfPlayer?.avatarUrl}
                      isBot={Boolean(selfPlayer && 'isBot' in selfPlayer && selfPlayer.isBot)}
                      size="sm"
                    />
                    <span
                      className="w-full truncate whitespace-nowrap text-xs font-extrabold text-ink"
                      title={selfPlayer?.username ?? 'You'}
                    >
                      {selfPlayer?.username ?? 'You'}
                    </span>
                    <span
                      className={`whitespace-nowrap font-mono text-[11px] font-extrabold ${
                        selfReady ? 'text-win' : 'text-ink-3'
                      }`}
                      data-testid="ready-check-self-status"
                    >
                      {selfReady ? 'Ready ✔' : 'Waiting...'}
                    </span>
                  </div>
                  <div
                    className="subtile flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl px-2.5 py-3 text-center"
                    data-testid="ready-check-opp-tile"
                  >
                    <AvatarCircle
                      username={oppPlayer?.username ?? 'Opponent'}
                      avatarUrl={oppPlayer?.avatarUrl}
                      isBot={oppPlayer?.isBot}
                      size="sm"
                    />
                    <span
                      className="w-full truncate whitespace-nowrap text-xs font-extrabold text-ink"
                      title={oppPlayer?.username ?? 'Opponent'}
                    >
                      {oppPlayer?.username ?? 'Opponent'}
                    </span>
                    <span
                      className={`whitespace-nowrap font-mono text-[11px] font-extrabold ${
                        oppReady ? 'text-win' : 'text-ink-3'
                      }`}
                      data-testid="ready-check-opp-status"
                    >
                      {oppPlayer && liveMatch.awayBy?.[oppPlayer.userId]
                        ? 'Away...'
                        : oppReady
                          ? 'Ready ✔'
                          : 'Waiting...'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {session.kind === 'solo' &&
              session.race.mode === 'solo-daily' &&
              session.race.isPractice && (
                <div
                  className="text-xs font-semibold text-ink-3"
                  data-testid="solo-replay-notice"
                >
                  Replay — doesn&apos;t count for today&apos;s board
                </div>
              )}

            <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
              {isReadyCheck && selfReady ? (
                <div
                  className="font-mono text-xs font-extrabold text-win"
                  data-testid="waiting-for-opponent"
                >
                  Waiting for opponent…
                </div>
              ) : (
                <button
                  type="button"
                  autoFocus
                  disabled={isReadyCheck ? readyActionPending : startingGo}
                  onClick={handleStartFromRuleCard}
                  className="btn btn-primary btn-lg px-8"
                  data-testid="rule-start-btn"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {isReadyCheck
                    ? readyActionPending
                      ? 'Confirming...'
                      : 'Start'
                    : startingGo
                        ? 'Starting...'
                        : 'Start'}
                </button>
              )}
              {(ruleAutoPlay.phase === 'loading' || ruleAutoPlay.phase === 'playing') && (
                <button
                  type="button"
                  onClick={handleSkipRuleAutoPlay}
                  className="btn btn-ghost btn-sm px-4 text-xs text-danger"
                  data-testid="rule-autoplay-skip-btn"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  Skip
                </button>
              )}
              {(ruleAutoPlay.phase === 'ready' || ruleAutoPlay.phase === 'fallback') &&
                activeRuleId && (
                  <button
                    type="button"
                    onClick={handleHearRules}
                    className="btn btn-ghost btn-sm text-xs text-ink-2"
                    data-testid="hear-rules-btn"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-accent" />
                    Hear rules
                  </button>
                )}
            </div>
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-3">
              Click Start, or press Enter / Space
            </div>
          </div>
        )}

        {/* Ready Gate (Solo / Dojo / Twist START or 1v1 READY check) */}
        {typingState.phase === 'ready' && !isReadyCheck && !isRoundBreak && !ruleAutoPlay && (
          <div className="card-glass flex flex-col items-center justify-center gap-2 px-4 py-4 text-center">
            {session.kind === 'twist' && (
              <div className="w-full max-w-xl space-y-1.5 rounded-2xl border border-indigo-200/60 bg-indigo-500/8 px-3.5 py-2.5 dark:border-[#EBA87B]/25 dark:bg-[#EBA87B]/8">
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-wider text-accent">
                  <span>🌀 {session.twistSession.twist.name}</span>
                  <span className="text-ink-3">·</span>
                  <span>
                    Boss: {session.twistSession.boss.name} (
                    {formatMs(session.twistSession.bossTargetMs)})
                  </span>
                </div>
                <div className="text-xs font-semibold text-ink">
                  {session.twistSession.twist.rule}
                </div>
                <div className="text-[11px] italic text-ink-2">
                  “{session.twistSession.boss.introLine}”
                </div>
                {isClickOnlyMode && (
                  <div
                    className="rounded-xl bg-amber-500/15 px-3 py-1 text-xs font-extrabold text-amber-700 dark:text-amber-300"
                    data-testid="click-only-rule-notice"
                  >
                    Mouse only. Your real keyboard won&apos;t work in this one.
                  </div>
                )}
              </div>
            )}
            {renderTrollReadyCard(true)}
            {renderCupReadyCard(false)}
            {session.kind === 'custom-challenge' && (
              <div
                className="w-full max-w-xl space-y-1.5 rounded-2xl border border-accent/35 bg-accent/10 px-3.5 py-2.5"
                data-testid="custom-ready-card"
              >
                <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-wider text-accent">
                  <span>
                    ⚔️{' '}
                    {session.customSession.isDraftSetup
                      ? 'Record Your Base Time (Draft · No Quota Used Yet)'
                      : session.customSession.isHostSetup
                        ? 'Set Time to Beat'
                        : `${session.customSession.hostUsername} Challenges You`}
                  </span>
                  <span className="text-ink-3">·</span>
                  <span>{session.customSession.ruleLabel}</span>
                </div>
                {!session.customSession.isHostSetup &&
                  (session.customSession.hostGhost || session.customSession.hostTimeMs) && (
                    <div
                      className="font-mono text-xs font-extrabold text-win"
                      data-testid="custom-racing-best-label"
                    >
                      Racing {session.customSession.hostUsername}’s best:{' '}
                      {formatMs(
                        session.customSession.hostGhost?.totalMs ??
                          session.customSession.hostTimeMs ??
                          0
                      )}
                    </div>
                  )}
                <div className="text-xs font-semibold text-ink">
                  {session.customSession.ruleDescription}
                </div>
                {isClickOnlyMode && (
                  <div
                    className="rounded-xl bg-amber-500/15 px-3 py-1 text-xs font-extrabold text-amber-700 dark:text-amber-300"
                    data-testid="click-only-rule-notice"
                  >
                    Mouse only. Your real keyboard won&apos;t work in this one.
                  </div>
                )}
                {!session.customSession.isHostSetup && session.customSession.taunts?.introId && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.unlockFromGesture();
                        void soundEngine.playFriendTauntById(
                          session.customSession.taunts?.introId ?? '',
                          session.customSession.hostUsername,
                          session.customSession.taunts?.customNote,
                          { bypassMute: true }
                        );
                      }}
                      className="btn btn-ghost btn-sm text-[11px]"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-accent" />
                      Hear host taunt
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleTrashMute}
                      className="btn btn-ghost btn-sm text-[11px] text-ink-2"
                      data-testid="arena-mute-trash-talk-btn"
                    >
                      {trashTalkMuted ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      {trashTalkMuted ? 'Trash talk muted' : 'Mute trash talk'}
                    </button>
                  </div>
                )}
              </div>
            )}
            {session.kind === 'friend-ghost' && (
              <div className="w-full max-w-xl space-y-1.5 rounded-2xl border border-accent/35 bg-accent/10 px-3.5 py-2.5">
                <div className="text-xs font-extrabold uppercase tracking-wider text-accent">
                  {session.mode === 'record'
                    ? `Record Your Ghost for Room ${session.code}`
                    : `Race ${session.friendName}'s Ghost`}
                </div>
                {session.mode === 'race' && session.friendGhost && (
                  <div
                    className="font-mono text-xs font-extrabold text-win"
                    data-testid="friend-racing-best-label"
                  >
                    Racing {session.friendName}’s best: {formatMs(session.friendGhost.totalMs)}
                  </div>
                )}
                <div className="text-xs font-semibold text-ink-2">
                  {session.mode === 'record'
                    ? 'Your friend can race your stored ghost as soon as they open the invite!'
                    : `Beat ${session.friendName}'s ghost run!`}
                </div>
                {session.mode === 'race' && session.taunts?.introId && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.unlockFromGesture();
                        void soundEngine.playFriendTauntById(
                          session.taunts?.introId ?? '',
                          session.friendName,
                          session.taunts?.customNote,
                          { bypassMute: true }
                        );
                      }}
                      className="btn btn-ghost btn-sm text-[11px]"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-accent" />
                      Hear taunt
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleTrashMute}
                      className="btn btn-ghost btn-sm text-[11px] text-ink-2"
                      data-testid="arena-mute-trash-talk-btn"
                    >
                      {trashTalkMuted ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      {trashTalkMuted ? 'Trash talk muted' : 'Mute trash talk'}
                    </button>
                  </div>
                )}
              </div>
            )}
            {isClickOnlyMode && session.kind !== 'twist' && session.kind !== 'custom-challenge' && (
              <div
                className="w-full max-w-xl rounded-xl bg-amber-500/15 px-3 py-1.5 text-xs font-extrabold text-amber-700 dark:text-amber-300"
                data-testid="click-only-rule-notice"
              >
                Mouse only. Your real keyboard won&apos;t work in this one.
              </div>
            )}
            {session.kind === 'solo' &&
              session.race.mode === 'solo-daily' &&
              session.race.isPractice && (
                <div
                  className="text-xs font-semibold text-ink-3"
                  data-testid="solo-replay-notice"
                >
                  Replay — doesn&apos;t count for today&apos;s board
                </div>
              )}
            <div className="font-mono text-xs font-bold uppercase tracking-wider text-ink-3">
              {isClickOnlyMode
                ? 'Click Start, or press Enter / Space · Click keys below once GO! appears'
                : 'Ready when you are · Press Enter, Space, or click Start'}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                autoFocus
                disabled={startingGo}
                onClick={() => void triggerStartGo()}
                className="btn btn-primary btn-lg px-8"
                data-testid="rule-start-btn"
              >
                <Play className="h-4 w-4 fill-current" />
                {startingGo ? 'Starting...' : 'Start'}
              </button>
              {activeRuleId && (
                <button
                  type="button"
                  onClick={handleHearRules}
                  className="btn btn-ghost btn-sm text-xs text-ink-2"
                  data-testid="hear-rules-btn"
                >
                  {hearRulesStatus === 'loading' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                  ) : hearRulesStatus === 'fallback' ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2 className={`h-3.5 w-3.5 text-accent ${hearRulesStatus === 'playing' ? 'animate-pulse' : ''}`} />
                  )}
                  {hearRulesStatus === 'loading'
                    ? 'Loading rules...'
                    : hearRulesStatus === 'fallback'
                      ? 'Captions only'
                      : 'Hear rules'}
                </button>
              )}
              {voicePlaying && (
                <button
                  type="button"
                  onClick={handleSkipVoice}
                  className="btn btn-ghost btn-sm text-xs text-danger"
                  data-testid="skip-voice-btn"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  Skip
                </button>
              )}
            </div>
          </div>
        )}

        {(isClickOnlyMode || session.kind === 'twist') && typingState.phase === 'racing' && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-bold">
            {isClickOnlyMode && (
              <span
                className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-amber-700 dark:text-amber-300"
                data-testid="twist-racing-click-only"
              >
                Mouse only. Your real keyboard won&apos;t work in this one.
              </span>
            )}
            {session.kind === 'twist' && session.twistSession.twist.blackoutAfterMs !== null && (
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono uppercase ${
                  twistBlackoutActive
                    ? 'bg-purple-600 text-white'
                    : 'bg-purple-500/15 text-purple-600 dark:text-purple-300'
                }`}
              >
                {twistBlackoutActive
                  ? 'BLACKOUT ACTIVE · CLICK FROM MEMORY'
                  : `Blackout in ${Math.max(1, Math.ceil((session.twistSession.twist.blackoutAfterMs - elapsedMs) / 1000))}s`}
              </span>
            )}
            {session.kind === 'twist' && session.twistSession.twist.suddenDeath && (
              <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 font-mono uppercase text-danger">
                Sudden Death · 1 Mistake = Instant Out
              </span>
            )}
          </div>
        )}

        {isReadyCheck && liveMatch && !ruleAutoPlay && (
          <div className="card-glass space-y-3 p-4 text-center">
            {isClickOnlyMode && (
              <div
                className="rounded-xl bg-amber-500/15 px-3 py-1.5 text-xs font-extrabold text-amber-700 dark:text-amber-300"
                data-testid="click-only-rule-notice"
              >
                Mouse only. Your real keyboard won&apos;t work in this one.
              </div>
            )}
            <div className="flex items-center justify-between text-xs font-bold text-ink-3">
              <span className="flex items-center gap-2">
                <span>Ready Check</span>
                <span
                  className="rounded-full bg-accent/15 px-2 py-0.5 font-mono text-[10px] font-extrabold text-accent"
                  data-testid="match-format-pill"
                >
                  {liveMatch.seriesFormat === 1 ? '1 round' : `Bo${liveMatch.seriesFormat}`}
                </span>
              </span>
              <span className="font-mono text-accent">{readyLeftSec}s left</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5" data-testid="ready-check-tiles">
              <div
                className="subtile flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl px-2.5 py-3 text-center"
                data-testid="ready-check-self-tile"
              >
                <AvatarCircle
                  username={selfPlayer?.username ?? 'You'}
                  avatarUrl={selfPlayer?.avatarUrl}
                  isBot={Boolean(selfPlayer && 'isBot' in selfPlayer && selfPlayer.isBot)}
                  size="sm"
                />
                <span
                  className="w-full truncate whitespace-nowrap text-xs font-extrabold text-ink"
                  title={selfPlayer?.username ?? 'You'}
                >
                  {selfPlayer?.username ?? 'You'}
                </span>
                <span
                  className={`whitespace-nowrap font-mono text-xs font-extrabold ${
                    selfReady ? 'text-win' : 'text-ink-3'
                  }`}
                  data-testid="ready-check-self-status"
                >
                  {selfReady ? 'Ready ✔' : 'Waiting...'}
                </span>
              </div>
              <div
                className="subtile flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl px-2.5 py-3 text-center"
                data-testid="ready-check-opp-tile"
              >
                <AvatarCircle
                  username={oppPlayer?.username ?? 'Opponent'}
                  avatarUrl={oppPlayer?.avatarUrl}
                  isBot={oppPlayer?.isBot}
                  size="sm"
                />
                <span
                  className="w-full truncate whitespace-nowrap text-xs font-extrabold text-ink"
                  title={oppPlayer?.username ?? 'Opponent'}
                >
                  {oppPlayer?.username ?? 'Opponent'}
                </span>
                <span
                  className={`whitespace-nowrap font-mono text-xs font-extrabold ${
                    oppReady ? 'text-win' : 'text-ink-3'
                  }`}
                  data-testid="ready-check-opp-status"
                >
                  {oppPlayer && liveMatch.awayBy?.[oppPlayer.userId]
                    ? 'Away...'
                    : oppReady
                      ? 'Ready ✔'
                      : 'Waiting...'}
                </span>
              </div>
            </div>
            {!selfReady ? (
              <button
                type="button"
                autoFocus
                disabled={readyActionPending}
                onClick={() => void triggerBreakOrReady()}
                className="btn btn-primary btn-lg w-full"
                data-testid="rule-start-btn"
              >
                <Play className="h-4 w-4 fill-current" />
                {readyActionPending ? 'Confirming...' : 'Start'}
              </button>
            ) : (
              <div
                className="font-mono text-xs font-bold text-win"
                data-testid="waiting-for-opponent"
              >
                Waiting for opponent…
              </div>
            )}
            {(activeRuleId || voicePlaying) && (
              <div className="flex items-center justify-center gap-2 pt-0.5">
                {activeRuleId && (
                  <button
                    type="button"
                    onClick={handleHearRules}
                    className="btn btn-ghost btn-sm text-xs text-ink-2"
                    data-testid="hear-rules-btn"
                  >
                    {hearRulesStatus === 'loading' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                    ) : hearRulesStatus === 'fallback' ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className={`h-3.5 w-3.5 text-accent ${hearRulesStatus === 'playing' ? 'animate-pulse' : ''}`} />
                    )}
                    {hearRulesStatus === 'loading'
                      ? 'Loading rules...'
                      : hearRulesStatus === 'fallback'
                        ? 'Captions only'
                        : 'Hear rules'}
                  </button>
                )}
                {voicePlaying && (
                  <button
                    type="button"
                    onClick={handleSkipVoice}
                    className="btn btn-ghost btn-sm text-xs text-danger"
                    data-testid="skip-voice-btn"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    Skip
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {roundOverlay && (
          <RoundResultOverlay
            roundNumber={roundOverlay.roundNumber}
            outcome={roundOverlay.outcome}
            selfTimeMs={roundOverlay.selfTimeMs}
            oppTimeMs={roundOverlay.oppTimeMs}
            oppName={roundOverlay.oppName}
            selfScore={roundOverlay.selfScore}
            oppScore={roundOverlay.oppScore}
            onSkip={handleSkipRoundOverlay}
          />
        )}

        {isRoundBreak && roundBreakData && !roundOverlay && (
          <RoundBreakPanel
            completedRound={roundBreakData.completedRound}
            nextRound={roundBreakData.nextRound}
            seriesFormat={roundBreakData.seriesFormat}
            selfName={roundBreakData.selfName}
            oppName={roundBreakData.oppName}
            selfScore={roundBreakData.selfScore}
            oppScore={roundBreakData.oppScore}
            selfTimeMs={roundBreakData.selfTimeMs}
            oppTimeMs={roundBreakData.oppTimeMs}
            wonRound={roundBreakData.wonRound}
            replayed={roundBreakData.replayed}
            breakLeftSec={roundBreakData.breakLeftSec}
            selfReady={roundBreakData.selfReady}
            oppReady={roundBreakData.oppReady}
            oppIsInstantBot={roundBreakData.oppIsInstantBot}
            pending={roundBreakData.pending}
            nextRoundLabel={roundBreakData.nextRoundLabel}
            onReady={() => void triggerBreakOrReady()}
            canHearRules={Boolean(activeRuleId)}
            voicePlaying={voicePlaying}
            onHearRules={handleHearRules}
            onSkipVoice={handleSkipVoice}
          />
        )}

        {memoryFlashMs > 0 &&
          (typingState.phase === 'countdown' ||
            (typingState.phase === 'racing' && !memoryHidden)) && (
            <div
              className="subtile rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-center"
              data-testid="memory-flash-preview"
            >
              <div className="font-mono text-[10px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                🧠 Memorize Shuffled Order (hides in{' '}
                {Math.max(
                  1,
                  Math.ceil(
                    (memoryFlashMs - (typingState.phase === 'racing' ? elapsedMs : 0)) / 1000
                  )
                )}
                s)
              </div>
              <div className="mt-1 break-all font-mono text-xs font-extrabold tracking-widest text-ink">
                {typingState.sequence.join(' ')}
              </div>
            </div>
          )}

        {/* Huge current target letter + live PB split + Emotes bar */}
        {typingState.phase !== 'ready' && (
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="min-w-[88px] font-mono text-xs font-extrabold">
              {liveSplitMs !== null ? (
                <span
                  data-testid="live-split-delta"
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-extrabold transition-colors ${
                    liveSplitMs <= 0
                      ? 'border-emerald-500/35 bg-emerald-500/12 text-win'
                      : 'border-rose-500/35 bg-rose-500/12 text-danger'
                  }`}
                >
                  {liveSplitMs <= 0 ? '' : '+'}
                  {(liveSplitMs / 1000).toFixed(2)}s {liveSplitLabel}
                </span>
              ) : oppPlayer ? (
                <span className="text-ink-3 sm:hidden">
                  Opponent on <strong className="text-danger">{displayRivalLetter}</strong>
                </span>
              ) : null}
            </div>

            <div className="flex items-baseline gap-2">
              <span
                className={`font-mono font-extrabold leading-none tracking-tight transition-all ${
                  trollTinyText
                    ? 'text-xs sm:text-sm'
                    : pressureTrailing
                      ? 'text-xl opacity-85 sm:text-2xl'
                      : 'text-4xl sm:text-5xl'
                } ${
                  trollInvisibleLetter
                    ? 'opacity-0'
                    : stunned
                      ? trollColorLie
                        ? 'text-win animate-key-shake'
                        : 'text-danger animate-key-shake'
                      : trollColorLie
                        ? 'text-danger'
                        : 'text-accent'
                }`}
              >
                {memoryHidden
                  ? '?'
                  : trollMockingRoast
                    ? toMockingCase(`click ${targetLetter} bozo`)
                    : targetLetter}
              </span>
              {showKeyGuide &&
                nextLetter &&
                typingState.phase === 'racing' &&
                !trollInvisibleLetter &&
                !memoryHidden && (
                  <span
                    className="font-mono text-sm font-bold text-ink-3"
                    data-testid="next-letter-guide-arrow"
                  >
                    → {nextLetter}
                  </span>
                )}
              {showKeyGuide && (
                <span
                  className="rounded-md bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-amber-600 dark:text-amber-300"
                  data-testid="practice-key-guide-badge"
                >
                  KEY GUIDE · UNSCORED
                </span>
              )}
              {memoryHidden && (
                <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-amber-600 dark:text-amber-300">
                  FROM MEMORY
                </span>
              )}
              {trollDecoyLetter && typingState.phase === 'racing' && (
                <span className="rounded-md bg-amber-400/20 px-1.5 py-0.5 font-mono text-xs font-extrabold text-amber-500">
                  DECOY: {trollDecoyLetter}
                </span>
              )}
            </div>

            <div className="flex min-w-[78px] items-center justify-end gap-1">
              {session.kind === 'live-match' &&
                MATCH_EMOTES.map((emote) => (
                  <button
                    key={emote}
                    type="button"
                    disabled={emoteCoolingDown}
                    onClick={() => void handleSendEmote(emote)}
                    className="rounded-lg border border-black/8 bg-white/70 px-1.5 py-0.5 text-sm transition hover:scale-110 active:scale-95 disabled:opacity-40 dark:border-white/10 dark:bg-white/5"
                    title={`Send ${emote}`}
                  >
                    {emote}
                  </button>
                ))}
            </div>
          </div>
        )}

        {showFirstRaceHint && typingState.cursor < 4 && typingState.phase !== 'ready' && (
          <div className="rounded-xl border border-accent/25 bg-accent/10 px-3 py-1.5 text-center text-xs font-semibold text-accent">
            {isClickOnlyMode ? (
              'Click each letter key below once GO! appears.'
            ) : (
              <>
                <span className="hidden sm:inline">
                  Type each letter on your physical keyboard as soon as GO! appears.
                </span>
                <span className="sm:hidden">
                  Tap each letter on the keyboard below as soon as GO! appears.
                </span>
              </>
            )}
          </div>
        )}

        {clickOnlyBlockedBanner && (
          <div
            data-testid="click-only-blocked-banner"
            className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-center font-mono text-xs font-extrabold text-amber-700 dark:text-amber-300"
          >
            {clickOnlyBlockedBanner}
          </div>
        )}

        {tooEarlyFlash && typingState.phase === 'countdown' && (
          <div
            data-testid="countdown-too-early-flash"
            className="animate-pulse rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-center font-mono text-xs font-extrabold text-amber-600 dark:text-amber-300"
          >
            Too early! Wait for GO! (keys before GO! do not count)
          </div>
        )}

        {(shiftHintBanner || stealBanner || waitingOpponentBanner || dojoBanner || cupBanner || trollBanner) && (
          <div className="rounded-xl bg-accent/15 px-3 py-2 text-center text-xs font-bold text-accent">
            {shiftHintBanner ?? stealBanner ?? trollBanner ?? waitingOpponentBanner ?? dojoBanner ?? cupBanner}
          </div>
        )}

        {(submitError || cupSubmitError) && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/40 bg-rose-500/12 px-3 py-2 text-xs font-semibold text-danger"
            data-testid="arena-submit-error"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {submitError ?? cupSubmitError}
            </span>
            {submitError?.startsWith('Run rejected') ? (
              <button
                type="button"
                onClick={() => void handleLeaveClick()}
                className="btn btn-secondary btn-sm"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back &amp; Try Again
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting || cupSubmitting}
                onClick={() => {
                  if (submitError) void pendingRetryRef.current?.();
                  else onRetryCupSubmit?.();
                }}
                className="btn btn-primary btn-sm"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {submitting || cupSubmitting ? 'Retrying...' : 'Retry Submit'}
              </button>
            )}
          </div>
        )}
      </div>

        {arenaCaptionBanner && (
          <div className="mx-auto my-auto w-full max-w-md shrink-0 py-1">
            {arenaCaptionBanner}
          </div>
        )}

        <div
          className={`relative mx-auto mt-auto w-full max-w-5xl rounded-2xl pb-0.5 transition-all sm:mt-0 sm:pb-1 ${
            trollSlowMotion ? 'duration-500 opacity-85' : 'duration-200'
          } ${trollUpsideDown ? 'rotate-180' : trollDrunkTiltActive ? '-rotate-2' : ''} ${
            typingState.phase === 'racing' && comboCount >= 20
              ? 'ring-2 ring-amber-400/70 shadow-[0_0_28px_rgba(245,158,11,0.28)]'
              : typingState.phase === 'racing' && comboCount >= 12
                ? 'ring-2 ring-accent/55 shadow-[0_0_24px_rgba(91,76,255,0.22)] dark:shadow-[0_0_24px_rgba(235,168,123,0.2)]'
                : ''
          }`}
          data-testid="arena-keyboard-stage"
        >
          {trollFakeFinish && (
            <div
              className="pointer-events-none absolute inset-x-4 top-2 z-20 rounded-xl border border-amber-400 bg-amber-500/90 px-3 py-1.5 text-center font-mono text-xs font-extrabold text-black shadow-lg"
              data-testid="troll-fake-finish-banner"
            >
              🏆 RUN COMPLETE! ...PSYCH! HIT Z!
            </div>
          )}
          {trollFrozen && (
            <div
              className="pointer-events-auto absolute inset-0 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-cyan-400/75 bg-cyan-400/20 backdrop-blur-[2px]"
              data-testid="troll-ice-overlay"
            >
              <div className="rounded-full bg-cyan-950/85 px-4 py-1.5 font-mono text-sm font-extrabold text-cyan-200 shadow-lg">
                ❄️ FROZEN · 1.0s
              </div>
            </div>
          )}
          <KeyRibbon
            sequence={typingState.sequence}
            cursor={typingState.cursor}
            rivalCursor={oppPlayer ? rivalCursor : undefined}
            stunned={stunned}
            falseStarted={typingState.falseStarted}
            wrongLetter={wrongLetter}
            recentHitLetter={recentHitLetter}
            hitKey={hitKey}
            shakeKey={shakeKey}
            phase={typingState.phase}
            stunRemainingRatio={stunRatio}
            mirrored={twistMirrored}
            blackout={twistBlackoutActive}
            clickOnly={isClickOnlyMode}
            hideActiveHighlight={memoryHidden}
            showKeyGuide={showKeyGuide && !memoryHidden}
            requireShift={requireShift}
            shiftActive={shiftLocked}
            onToggleShift={requireShift ? handleToggleShift : undefined}
            customRows={trollEffectiveCustomRows}
            keyDisplayMap={trollKeyDisplayMap}
            modeBadge={keyboardModeBadge}
            countdownSprint={countdownSprint}
            blockDesktopMouse={!isClickOnlyMode}
            onMouseBlocked={showHardwareKeyboardRequiredWarning}
            onUntrustedEvent={handleUntrustedInputEvent}
            onPointerRelease={handlePointerRelease}
            onLetterPress={(l, meta) =>
              handleLetterInput(l, undefined, { inputMethod: 'pointer', pointerMeta: meta })
            }
          />
        </div>

        {ruleDebugEnabled && (
          <div
            data-testid="rule-debug-overlay"
            className="pointer-events-none fixed left-2 bottom-2 z-50 max-w-sm rounded-xl border border-indigo-400/40 bg-black/85 p-2.5 font-mono text-[10px] text-indigo-200 shadow-xl"
          >
            <div className="font-extrabold text-white">RULE DEBUG</div>
            <div>ruleId: {activeRuleId ?? 'none'}</div>
            <div>explainerClipId: {activeRuleDef?.explainerClipId ?? 'none'}</div>
            <div className="break-all text-emerald-300">seq: {typingState.sequence.join('')}</div>
          </div>
        )}

        {audioDebugEnabled && (
          <div
            data-testid="audio-debug-overlay"
            className="fixed right-2 bottom-2 z-50 max-w-xs rounded-xl border border-accent/40 bg-black/85 p-2.5 font-mono text-[10px] text-emerald-300 shadow-xl"
          >
            <div className="mb-1 flex items-center justify-between gap-2 font-bold text-white">
              <span>AUDIO DEBUG (offset {settings.audioOffsetMs}ms)</span>
              <span>lat {(soundEngine.getOutputLatencySec() * 1000).toFixed(0)}ms</span>
            </div>
            {audioDebugEntries.length === 0 ? (
              <div className="text-slate-400">Waiting for countdown...</div>
            ) : (
              <div className="space-y-0.5">
                {audioDebugEntries.map((e, i) => (
                  <div key={`${e.stepNum}-${i}`} className="flex justify-between gap-3">
                    <span>{e.label}</span>
                    <span>
                      sched {e.scheduledVisualSec.toFixed(3)}s · drift{' '}
                      <strong className={Math.abs(e.driftMs) < 40 ? 'text-emerald-300' : 'text-rose-400'}>
                        {e.driftMs >= 0 ? `+${e.driftMs}` : e.driftMs}ms
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
    </div>
  );
}

export function ArenaView(props: ArenaViewProps) {
  const { session, onDojoComplete } = props;
  const [liveMatch, setLiveMatch] = useState<MatchState | null>(
    session.kind === 'live-match' ? session.match : null
  );
  const [cupSessionState, setCupSessionState] = useState<CupStartMatchResponse | null>(
    session.kind === 'cup-match' ? session.cupSession : null
  );
  const [dojoSessionState, setDojoSessionState] = useState<BotDojoSession | null>(
    session.kind === 'bot-dojo' ? (session.dojoSession ?? null) : null
  );

  // Guest fallback state for Bot Dojo when not logged in (uses shared readyStateMachine)
  const [guestDojoRound, setGuestDojoRound] = useState(1);
  const [guestDojoPlayerScore, setGuestDojoPlayerScore] = useState(0);
  const [guestDojoBotScore, setGuestDojoBotScore] = useState(0);
  const [guestDojoSplits, setGuestDojoSplits] = useState<number[]>([]);
  const [guestDojoAccuracies, setGuestDojoAccuracies] = useState<number[]>([]);
  const [dojoLocalBreakState, setDojoLocalBreakState] = useState<ReadyCountdownState | null>(null);
  const [dojoLocalResults, setDojoLocalResults] = useState<BotDojoRoundResult[]>([]);

  const handleAdvanceLocalDojoRound = useCallback(
    (
      wonRound: boolean,
      splitMs: number,
      accPct: number,
      botMs: number,
      completed: boolean,
      playerCursor: number,
      botCursor: number
    ) => {
      if (session.kind !== 'bot-dojo') return;
      const nextPS = guestDojoPlayerScore + (wonRound ? 1 : 0);
      const nextBS = guestDojoBotScore + (wonRound ? 0 : 1);
      const nextSplits = [...guestDojoSplits, splitMs];
      const nextAccs = [...guestDojoAccuracies, accPct];
      const nextResults: BotDojoRoundResult[] = [
        ...dojoLocalResults,
        {
          roundNumber: guestDojoRound,
          playerTimeMs: completed ? splitMs : null,
          botTimeMs: botMs,
          won: wonRound,
          playerAccuracyPct: accPct,
          playerCursor,
          botCursor,
        },
      ];
      const winsNeeded = Math.ceil(session.seriesFormat / 2);

      if (nextPS >= winsNeeded || nextBS >= winsNeeded) {
        setDojoLocalBreakState(null);
        setDojoLocalResults(nextResults);
        onDojoComplete({
          won: nextPS >= winsNeeded,
          playerScore: nextPS,
          opponentScore: nextBS,
          bestSplitMs: Math.min(...nextSplits),
          avgAccuracyPct:
            Math.round((nextAccs.reduce((a, b) => a + b, 0) / nextAccs.length) * 10) / 10,
        });
      } else {
        setGuestDojoPlayerScore(nextPS);
        setGuestDojoBotScore(nextBS);
        setGuestDojoSplits(nextSplits);
        setGuestDojoAccuracies(nextAccs);
        setDojoLocalResults(nextResults);
        setDojoLocalBreakState(
          createInterRoundBreakState({
            playerIds: [session.viewer.userId, session.bot.id],
            botUserIds: [session.bot.id],
            nowMs: Date.now(),
            breakDurationMs: LIVE_MATCH_CONFIG.interRoundBreakMs,
          })
        );
        setGuestDojoRound((r) => r + 1);
      }
    },
    [
      dojoLocalResults,
      guestDojoAccuracies,
      guestDojoBotScore,
      guestDojoPlayerScore,
      guestDojoRound,
      guestDojoSplits,
      onDojoComplete,
      session,
    ]
  );

  const cupRound = cupSessionState?.currentRound ?? 1;
  const cupPlayerScore = cupSessionState?.playerScore ?? 0;
  const cupOppScore = cupSessionState?.opponentScore ?? 0;

  const dojoRound = dojoSessionState?.currentRound ?? guestDojoRound;
  const dojoPlayerScore = dojoSessionState?.playerScore ?? guestDojoPlayerScore;
  const dojoBotScore = dojoSessionState?.botScore ?? guestDojoBotScore;

  const roundKey =
    session.kind === 'solo'
      ? session.race.raceId
      : session.kind === 'live-match'
        ? `${liveMatch?.matchId ?? session.match.matchId}_r${liveMatch?.currentRound ?? 1}_${liveMatch?.roundSeed ?? ''}`
        : session.kind === 'cup-match'
          ? `cup_${cupSessionState?.match.matchId ?? session.cupSession.match.matchId}_r${cupRound}`
          : session.kind === 'twist'
            ? session.twistSession.raceId
            : session.kind === 'troll'
              ? session.trollSession.raceId
              : session.kind === 'custom-challenge'
                ? session.customSession.raceId
                : session.kind === 'friend-ghost'
                  ? session.raceKey
                  : `dojo_${dojoSessionState?.dojoId ?? 'guest'}_r${dojoRound}`;

  return (
    <ArenaRoundRunner
      key={roundKey}
      {...props}
      liveMatch={liveMatch}
      setLiveMatch={setLiveMatch}
      cupSessionState={cupSessionState}
      setCupSessionState={setCupSessionState}
      dojoSessionState={dojoSessionState}
      setDojoSessionState={setDojoSessionState}
      dojoRound={dojoRound}
      dojoPlayerScore={dojoPlayerScore}
      dojoBotScore={dojoBotScore}
      dojoBanner={null}
      dojoLocalBreakState={dojoLocalBreakState}
      setDojoLocalBreakState={setDojoLocalBreakState}
      dojoLocalResults={dojoLocalResults}
      onAdvanceLocalDojoRound={handleAdvanceLocalDojoRound}
      onDojoGuestComplete={onDojoComplete}
      cupRound={cupRound}
      cupPlayerScore={cupPlayerScore}
      cupOppScore={cupOppScore}
      cupBanner={null}
      cupSubmitting={false}
      cupSubmitError={null}
      onRetryCupSubmit={undefined}
    />
  );
}
