import type {
  KeyboardCapShape,
  KeyboardFinish,
  KeyboardLighting,
  KeyboardSkinId,
} from './keyboardSkins';
import type { MusicTrackId } from './musicTracks';

export type SequenceMode = 'classic' | 'reverse' | 'shuffled';

export type SeriesFormat = 1 | 3 | 5 | 7;

export type ChallengeMode =
  | 'solo-daily'
  | 'duel-daily'
  | 'troll-daily'
  | 'custom-challenge'
  | 'ranked'
  | 'friend'
  | 'bot-dojo'
  | 'sprint';

export type SoloDailyKind =
  | 'beat-the-clock'
  | 'classic-sprint'
  | 'first-half-sprint'
  | 'second-half-sprint'
  | 'reverse'
  | 'every-other'
  | 'consonant-cruise'
  | 'double-vowels'
  | 'random-letters'
  | 'speed-ladder'
  | 'double-run'
  | 'half-reverse'
  | 'alphabet-sandwich'
  | 'skip-two'
  | 'typo-tax'
  | 'countdown-sprint';

export type DuelDailyKind =
  | 'tug-of-war'
  | 'handicap'
  | 'first-to-3'
  | 'steal'
  | 'pressure'
  | 'half-blitz'
  | 'random-letters'
  | 'relay'
  | 'every-other'
  | 'double-vowels'
  | 'double-atoz'
  | 'reverse'
  | 'win-streak';

export type QueueType = 'ranked' | 'duel-daily';

export type KeyLayoutMode = 'qwerty-3d' | 'two-row' | 'single-ribbon';

export type AudioProfile = 'thock' | 'clicky' | 'synth' | 'mute';

export type ThemeMode = 'light' | 'dark';

export type TierName =
  | 'Bronze'
  | 'Silver'
  | 'Gold'
  | 'Platinum'
  | 'Diamond'
  | 'Master'
  | 'Grandmaster';

export type Continent =
  | 'Asia'
  | 'Europe'
  | 'North America'
  | 'South America'
  | 'Africa'
  | 'Oceania';

export type ContinentCode = 'AS' | 'EU' | 'NA' | 'SA' | 'AF' | 'OC';

export type CountryInfo = {
  code: string;
  name: string;
  flag: string;
  continent: Continent;
  continentCode: ContinentCode;
};

export type GameSettings = {
  showAmbientBg: boolean;
  showRivalGhost: boolean;
  showGhosts: boolean;
  keyUpSound: boolean;
  showLiveStats: boolean;
  sfxVolume: number;
  voiceVolume: number;
  musicVolume: number;
  musicEnabled: boolean;
  musicTrackId?: MusicTrackId | undefined;
  battleMusicInMatches?: boolean | undefined;
  masterMuted: boolean;
  voiceEnabled: boolean;
  captionsEnabled: boolean;
  audioOffsetMs: number;
  practiceKeyGuide?: boolean | undefined;
  hapticsEnabled?: boolean | undefined;
  showFeedbackBot?: boolean | undefined;
  keyboardSkin?: KeyboardSkinId | undefined;
  keyboardCapShape?: KeyboardCapShape | undefined;
  keyboardFinish?: KeyboardFinish | undefined;
  keyboardLighting?: KeyboardLighting | undefined;
};

/**
 * Keystroke entry tuple logged for server verification:
 * [letterIndex, msSinceGo, correct]
 */
export type KeyLogEntry = readonly [number, number, boolean];

export type RaceInputMode = 'keyboard' | 'pointer' | 'mixed';

/**
 * Lightweight, privacy-safe input integrity telemetry used to catch browser
 * automation, AI agents, synthetic DOM scripts, and DevTools mobile click-bots
 * with zero false positives for legitimate human desktop or mobile players.
 */
export type InputIntegrityTelemetry = {
  /** True if navigator.webdriver or headless automation driver was detected */
  webdriverDetected?: boolean | undefined;
  /** Number of untrusted (!e.isTrusted) keyboard/pointer events dropped during the run */
  untrustedEvents?: number | undefined;
  /** Physical keyboard keydown->keyup hold durations (ms) recorded during the run */
  keyHoldDurationsMs?: number[] | undefined;
  /** Pointer (touch/mouse) press->release hold durations (ms) recorded during the run */
  pointerHoldDurationsMs?: number[] | undefined;
  /** Normalized distance [0..1] from button bounding-box center on pointer clicks/taps */
  pointerCenterOffsets?: number[] | undefined;
  /** Dominant pointer/input modality observed during the run */
  pointerTypeSummary?: 'keyboard' | 'touch' | 'mouse' | 'mixed' | undefined;
};

export type SoloChallengeSpec = {
  index: number;
  ruleId: string;
  explainerClipId: string;
  kind: SoloDailyKind;
  name: string;
  description: string;
  sequenceMode: SequenceMode;
  sequenceKind?: string | undefined;
  changesTyping?: boolean | undefined;
  runs: number;
  letterCount: number;
  limitMs: number;
  clickOnly?: boolean | undefined;
  mirrored?: boolean | undefined;
  suddenDeath?: boolean | undefined;
  blindAfterIndex?: number | null | undefined;
  requireShift?: boolean | undefined;
  typoTaxMs?: number | undefined;
  memoryFlashMs?: number | undefined;
  countdownSprint?: boolean | undefined;
};

export type DuelChallengeSpec = {
  index: number;
  ruleId: string;
  explainerClipId: string;
  kind: DuelDailyKind;
  name: string;
  description: string;
  sequenceMode: SequenceMode;
  sequenceKind?: string | undefined;
  changesTyping?: boolean | undefined;
  seriesFormat: SeriesFormat;
  runs: number;
  letterCount: number;
  roundLimitMs: number;
  streakTarget?: number | undefined;
  clickOnly?: boolean | undefined;
  mirrored?: boolean | undefined;
  suddenDeath?: boolean | undefined;
  handicapEnabled?: boolean | undefined;
  tugOfWar?: boolean | undefined;
  stealOnMistake?: boolean | undefined;
  pressureShrink?: boolean | undefined;
  mixedBo7?: boolean | undefined;
};

export type DailyMetadata = {
  dayKey: string;
  monthKey: string;
  dayNumber: number;
  postNumber: number;
  formattedDate: string;
  postTitle: string;
  trollLine: string;
  duelHook: string;
  communityAuthorUsername?: string | undefined;
  solo: SoloChallengeSpec;
  duel: DuelChallengeSpec;
};

export type EloHistoryPoint = {
  dayKey: string;
  elo: number;
};

export type ModePbEntry = {
  label: string;
  timeMs: number;
  scoreUnit?: 'ms' | 'letters' | undefined;
  setAtDayKey: string;
};

export type RecentMatchEntry = {
  id: string;
  mode: string;
  ruleName?: string | undefined;
  result: 'win' | 'loss' | 'done';
  timeMs: number | null;
  scoreUnit?: 'ms' | 'letters' | undefined;
  lettersCount?: number | undefined;
  opponent?: string | undefined;
  eloDelta?: number | undefined;
  dayKey: string;
  atMs: number;
};

export type PlayerProfile = {
  userId: string;
  username: string;
  avatarUrl: string | null;
  countryCode: string;
  countryUpdatedAt: number;
  countryChosen: boolean;
  rating: number;
  rankedWins: number;
  rankedLosses: number;
  rankedWinStreak: number;
  bestWinStreak?: number | undefined;
  eloDeltaToday?: number | undefined;
  eloDeltaDayKey?: string | undefined;
  eloHistory?: EloHistoryPoint[] | undefined;
  modePbs?: Record<string, ModePbEntry> | undefined;
  recentMatches?: RecentMatchEntry[] | undefined;
  lastRankedAt: number;
  sprintPbMs: number | null;
  pbOffsetsMs: number[] | null;
  recentTimes: number[];
  streak: number;
  bestStreak: number;
  lastStreakDay: string | null;
  streakFreezes?: number | undefined;
  streakFreezeUsedDay?: string | null | undefined;
  grandSlamCount?: number | undefined;
  grandSlamDays?: string[] | undefined;
  cupWins?: number | undefined;
  cupPodiums?: number | undefined;
  challengeMakerCount?: number | undefined;
  twistStreak?: number | undefined;
  bestTwistStreak?: number | undefined;
  lastTwistStreakDay?: string | null | undefined;
  trollStreak?: number | undefined;
  bestTrollStreak?: number | undefined;
  lastTrollStreakDay?: string | null | undefined;
  gremlinsSlain?: number | undefined;
  gremlinBadgeUnlocked?: boolean | undefined;
  bossesBeaten?: number | undefined;
  bossBadges?: string[] | undefined;
  showRankFlair?: boolean | undefined;
  challengeLeadAlerts?: boolean | undefined;
  musicTrackId?: MusicTrackId | undefined;
  musicVolume?: number | undefined;
  musicEnabled?: boolean | undefined;
  battleMusicInMatches?: boolean | undefined;
  cupChampUntil?: number | undefined;
  letterStats: Record<string, { totalMs: number; count: number }>;
  createdAt: number;
};

export type BotPreset = {
  id: string;
  name: string;
  tier: TierName;
  elo: number;
  targetMs: number;
  jitterRatio: number;
  mistakeChance: number;
  tagline: string;
};

export type BoardTabId =
  | 'today-solo'
  | 'today-1v1'
  | 'today-twist'
  | 'today-troll'
  | 'wins-today'
  | 'wins-month'
  | 'cup-wins'
  | 'ranked'
  | 'sprint';

export type RankingScope = 'world' | 'continent' | 'country';

export type MatchEmote = '😂' | '🔥' | '😤' | '👋';

export type GhostRun = {
  userId: string;
  username: string;
  avatarUrl: string | null;
  totalMs: number;
  offsetsMs: number[];
  completed?: boolean | undefined;
  cursor?: number | undefined;
  mistakes?: number | undefined;
  accuracyPct?: number | undefined;
  isBot?: boolean | undefined;
  isOwnPb?: boolean | undefined;
};

export type RankedStanding = {
  worldRank: number | null;
  worldTotal: number;
  continentRank: number | null;
  continentTotal: number;
  countryRank: number | null;
  countryTotal: number;
  continentCode: ContinentCode;
  continentName: Continent;
  countryCode: string;
  countryName: string;
  countryFlag: string;
};

export type LeaderboardRow = {
  rank: number;
  userId: string;
  username: string;
  avatarUrl: string | null;
  countryCode?: string | undefined;
  score: number;
  displayValue: string;
  rating: number;
  rankedWins?: number | undefined;
  rankedLosses?: number | undefined;
  isCurrentUser: boolean;
};

export type LeaderboardResponse = {
  tab: BoardTabId;
  dayKey: string;
  monthKey: string;
  scoreUnit?: 'ms' | 'letters' | undefined;
  scope?: RankingScope | undefined;
  filterCode?: string | undefined;
  rows: LeaderboardRow[];
  totalPlayers: number;
  currentUserRow: LeaderboardRow | null;
};

export type WeeklyLeagueEntry = {
  rank: number;
  userId: string;
  username: string;
  countryCode: string;
  rating: number;
  bestMs: number;
  displayBest: string;
  runs: number;
  isCurrentUser: boolean;
};

export type LivePulseData = {
  dayKey: string;
  yesterdayDayKey: string;
  weekKey: string;
  runsToday: number;
  yesterdaySoloTop3: LeaderboardRow[];
  yesterdayDuelTop3: LeaderboardRow[];
  weeklyLeagueTop10: WeeklyLeagueEntry[];
};

export type SoloStatus = {
  completed: boolean;
  officialTimeMs: number | null;
  scoreUnit?: 'ms' | 'letters' | undefined;
  officialLettersCount?: number | null | undefined;
  passed: boolean | null;
  unverified: boolean;
  rank: number | null;
  totalPlayers: number;
  percentileFaster: number | null;
  sharedToday: boolean;
};

export type DuelDailyStatus = {
  completed: boolean;
  officialScore: number | null;
  officialTimeMs: number | null;
  streakCount: number;
  streakGamesPlayed: number;
  streakTimesMs: number[];
  streakClean: boolean;
  rank: number | null;
  totalPlayers: number;
  percentileFaster: number | null;
  sharedToday: boolean;
};

export type CupRoundKind =
  | 'group-open'
  | 'group-winners'
  | 'group-elim'
  | 'group-decider'
  | 'r16'
  | 'quarters'
  | 'semis'
  | 'final';

export type CupPhase =
  | 'joining'
  | 'groups'
  | 'r16'
  | 'quarters'
  | 'semis'
  | 'final'
  | 'finished';

export type CupBracketSize = 4 | 8 | 16;

export type CupParticipant = {
  userId: string;
  username: string;
  avatarUrl: string | null;
  countryCode?: string | undefined;
  rating: number;
  seed: number;
  isBot: boolean;
  groupIndex?: number | undefined;
};

export type CupRoundPlayerLog = {
  userId: string;
  timeMs: number | null;
  completed: boolean;
  cursor: number;
  mistakes: number;
  accuracyPct: number;
  offsetsMs: number[];
};

export type CupMatchRoundReplay = {
  roundNumber: number;
  sequence: string[];
  winnerUserId: string | null;
  p1: CupRoundPlayerLog;
  p2: CupRoundPlayerLog;
};

export type CupSittingRecord = {
  userId: string;
  submittedAt: number;
  rounds: Array<{
    roundNumber: number;
    timeMs: number | null;
    completed: boolean;
    cursor: number;
    mistakes: number;
    accuracyPct: number;
    offsetsMs: number[];
    keyLog: KeyLogEntry[];
  }>;
};

export type CupMatchStatus = 'pending' | 'open' | 'waiting-p2' | 'finished';

export type CupMatch = {
  matchId: string;
  roundKind: CupRoundKind;
  roundLabel: string;
  groupIndex?: number | undefined;
  bracketSlot: number;
  seriesFormat: 3 | 5;
  limitMs: number;
  windowStartAt: number;
  windowEndAt: number;
  p1: CupParticipant | null;
  p2: CupParticipant | null;
  status: CupMatchStatus;
  scores: Record<string, number>;
  winnerUserId: string | null;
  forfeitReason?: 'no-show-p1' | 'no-show-p2' | 'double-no-show-seed' | 'bye' | undefined;
  playedBy: string[];
  rounds: CupMatchRoundReplay[];
  canWatch: boolean;
};

export type CupGroup = {
  groupIndex: number;
  name: string;
  participants: CupParticipant[];
  matches: [CupMatch, CupMatch, CupMatch, CupMatch, CupMatch];
  firstSeedUserId: string | null;
  secondSeedUserId: string | null;
  eliminatedUserIds: string[];
};

export type CupWindowScheduleItem = {
  phase: Exclude<CupPhase, 'finished'>;
  label: string;
  startAt: number;
  endAt: number;
};

export type CupSummary = {
  dayKey: string;
  phase: CupPhase;
  phaseLabel: string;
  bracketSize: CupBracketSize;
  entrantCount: number;
  joined: boolean;
  canJoin: boolean;
  windowStartAt: number;
  windowEndAt: number;
  champion: CupParticipant | null;
  yesterdayChampion: {
    dayKey: string;
    username: string;
    isBot: boolean;
  } | null;
  grandFinalMatchId: string | null;
  grandFinalReadyToWatch: boolean;
  viewerHasPlayableMatch?: boolean | undefined;
  topPodium?:
    | Array<{
        placeLabel: string;
        userId: string;
        username: string;
        avatarUrl: string | null;
        isBot: boolean;
        displayValue: string;
      }>
    | undefined;
};

export type CupDailyStandingRow = {
  rank: number;
  userId: string;
  username: string;
  avatarUrl: string | null;
  countryCode?: string | undefined;
  rating: number;
  stageLabel: string;
  stageRank: number;
  wins: number;
  losses: number;
  bestSplitMs: number | null;
  isChampion: boolean;
  isBot: boolean;
  isCurrentUser?: boolean | undefined;
};

export type CupTournamentView = {
  dayKey: string;
  serverNow: number;
  phase: CupPhase;
  phaseLabel: string;
  bracketSize: CupBracketSize;
  entrants: CupParticipant[];
  groups: CupGroup[];
  playoffMatches: CupMatch[];
  windows: CupWindowScheduleItem[];
  joined: boolean;
  canJoin: boolean;
  viewerActiveMatch: CupMatch | null;
  viewerEliminated: boolean;
  champion: CupParticipant | null;
  yesterdayChampion: {
    dayKey: string;
    username: string;
    isBot: boolean;
  } | null;
  grandFinalReadyToWatch: boolean;
  grandFinalMatchId: string | null;
  source?: 'server' | 'local' | undefined;
  humanEntrantCount?: number | undefined;
  defendingChampion?: {
    userId: string;
    username: string;
    avatarUrl: string | null;
    countryCode?: string | undefined;
    bestSplitMs: number | null;
  } | null | undefined;
  dailyStandings?: CupDailyStandingRow[] | undefined;
};

export type CupSessionPhase = 'ready' | 'countdown' | 'racing' | 'round-break' | 'finished';

export type CupRoundResultSummary = {
  roundNumber: number;
  playerTimeMs: number | null;
  ghostTimeMs: number | null;
  ghostCompleted?: boolean | undefined;
  won: boolean;
  playerAccuracyPct: number;
  playerCursor?: number | undefined;
  oppCursor?: number | undefined;
};

export type CupStartMatchResponse = {
  cupDayKey: string;
  match: CupMatch;
  role: 'p1' | 'p2';
  opponent: CupParticipant;
  againstPacer: boolean;
  opponentSource?: 'human-ghost' | 'bot-ghost' | 'pacer' | undefined;
  opponentTargetMs?: number | undefined;
  roundsData: Array<{
    roundNumber: number;
    sequence: string[];
    ghost: GhostRun;
  }>;
  limitMs: number;
  seriesFormat: 3 | 5;
  sessionStatus?: CupSessionPhase | undefined;
  currentRound?: number | undefined;
  playerScore?: number | undefined;
  opponentScore?: number | undefined;
  breakDeadlineAt?: number | undefined;
  roundStartAt?: number | undefined;
  readyBy?: Record<string, boolean> | undefined;
  botReadyAt?: number | undefined;
  roundResults?: CupRoundResultSummary[] | undefined;
  completedRounds?: Array<{
    roundNumber: number;
    keyLog: KeyLogEntry[];
    falseStarted: boolean;
    timedOut: boolean;
  }> | undefined;
};

export type BotDojoRoundResult = {
  roundNumber: number;
  playerTimeMs: number | null;
  botTimeMs: number;
  won: boolean;
  playerAccuracyPct: number;
  playerCursor?: number | undefined;
  botCursor?: number | undefined;
};

export type BotDojoSession = {
  dojoId: string;
  bot: BotPreset;
  sequenceMode: SequenceMode;
  seriesFormat: SeriesFormat;
  currentRound: number;
  playerScore: number;
  botScore: number;
  sequence: string[];
  limitMs: number;
  status: 'ready' | 'countdown' | 'racing' | 'round-break' | 'finished';
  breakDeadlineAt: number;
  roundStartAt: number;
  readyBy: Record<string, boolean>;
  botReadyAt?: number | undefined;
  roundResults: BotDojoRoundResult[];
  botSchedule: BotRoundSchedule;
};

export type CupFinishMatchRequest = {
  dayKey: string;
  matchId: string;
  rounds: Array<{
    roundNumber: number;
    keyLog: KeyLogEntry[];
    falseStarted: boolean;
    timedOut: boolean;
    inputMode?: RaceInputMode | undefined;
    inputIntegrity?: InputIntegrityTelemetry | undefined;
  }>;
  practiceGuideUsed?: boolean | undefined;
};

export type CupFinishMatchResponse = {
  cup: CupTournamentView;
  match: CupMatch;
  playedFirst: boolean;
  seriesWon: boolean | null;
  isChampion: boolean;
  botTookCup: boolean;
};

export type TwistId =
  | 'first-half'
  | 'reverse'
  | 'skip'
  | 'skip-two'
  | 'vowel-free'
  | 'double-vowels'
  | 'shuffled-sprint'
  | 'half-reverse'
  | 'alphabet-sandwich'
  | 'mirror';

export type TwistSpec = {
  id: TwistId;
  ruleId: string;
  explainerClipId: string;
  name: string;
  rule: string;
  limitMs: number;
  clickOnly: boolean;
  suddenDeath: boolean;
  blackoutAfterMs: number | null;
  blindAfterIndex?: number | null | undefined;
  mirrored: boolean;
  defaultBossMs: number;
  letterCount: number;
};

export type DailyBossSpec = {
  id: string;
  name: string;
  title: string;
  accentColor: string;
  introLine: string;
  playerWinLine: string;
  playerLoseLine: string;
};

export type TwistStatus = {
  completed: boolean;
  officialTimeMs: number | null;
  beatBoss: boolean;
  deadAtLetter: string | null;
  rank: number | null;
  totalPlayers: number;
  beatenByCount: number;
  twist: TwistSpec;
  boss: DailyBossSpec;
  bossTargetMs: number;
};

export type TwistStartResponse = {
  raceId: string;
  ruleId: string;
  explainerClipId: string;
  dayKey: string;
  postNumber: number;
  twist: TwistSpec;
  boss: DailyBossSpec;
  bossTargetMs: number;
  bossGhost: GhostRun;
  sequence: string[];
  limitMs: number;
  isPractice: boolean;
};

export type TwistFinishRequest = {
  raceId: string;
  keyLog: KeyLogEntry[];
  mistakes: number;
  falseStarted: boolean;
  timedOut?: boolean | undefined;
  deadAtLetter?: string | null | undefined;
  practiceGuideUsed?: boolean | undefined;
  inputMode?: RaceInputMode | undefined;
  inputIntegrity?: InputIntegrityTelemetry | undefined;
};

export type TwistFinishResponse = {
  accepted: boolean;
  reason?: string | undefined;
  unverified?: boolean | undefined;
  timeMs: number | null;
  rawTimeMs?: number | null | undefined;
  overLimit?: boolean | undefined;
  completed: boolean;
  passed: boolean;
  beatBoss: boolean;
  deadAtLetter: string | null;
  bossTargetMs: number;
  boss: DailyBossSpec;
  twist: TwistSpec;
  limitMs: number;
  reachedIndex: number;
  totalLetters: number;
  accuracyPct: number;
  isOfficialFirstFinish: boolean;
  isPractice: boolean;
  rank: number | null;
  totalPlayers: number;
  twistStreak: number;
  bestTwistStreak: number;
  beatenByCount: number;
  profile: PlayerProfile;
};

export type TrollPrankKind =
  | 'fake-go'
  | 'rewind'
  | 'detour'
  | 'freeze'
  | 'shuffle'
  | 'upside-down'
  | 'ghost-key'
  | 'mirror'
  | 'blackout-blink'
  | 'key-swap'
  | 'double-tap'
  | 'invisible-letter'
  | 'decoy'
  | 'fake-finish'
  | 'shake'
  | 'tiny-text'
  | 'color-lie'
  | 'slow-motion'
  | 'tap-scramble'
  | 'abcd-flip'
  | 'meme-wording'
  | 'row-flip'
  | 'drunk-tilt'
  | 'meme-roast';

export type TrollChaosVariantId =
  | 'gremlin-classic'
  | 'moonwalk-reverse'
  | 'brainrot-caps'
  | 'gremlin-remix'
  | 'abcd-soup'
  | 'row-flip-board';

export type TrollChaosVariantSpec = {
  id: TrollChaosVariantId;
  badge: string;
  name: string;
  tagline: string;
  abcdLayout?: boolean | undefined;
  scrambleEveryTap?: boolean | undefined;
  memeKeycaps?: boolean | undefined;
  flipRowsVertical?: boolean | undefined;
  upsideDownTilt?: boolean | undefined;
  reverseSequence?: boolean | undefined;
  clickOnly: boolean;
};

export type TrollVoiceCategory =
  | 'gremlin_intro'
  | 'gremlin_fake_go'
  | 'gremlin_rewind'
  | 'gremlin_detour'
  | 'gremlin_freeze'
  | 'gremlin_shuffle'
  | 'gremlin_upside_down'
  | 'gremlin_ghost_key'
  | 'gremlin_mirror'
  | 'gremlin_blackout_blink'
  | 'gremlin_key_swap'
  | 'gremlin_double_tap'
  | 'gremlin_invisible'
  | 'gremlin_decoy'
  | 'gremlin_fake_finish'
  | 'gremlin_shake'
  | 'gremlin_tiny_text'
  | 'gremlin_color_lie'
  | 'gremlin_slow_motion'
  | 'gremlin_win'
  | 'gremlin_lose';

export type TrollPrankSpec = {
  kind: TrollPrankKind;
  triggerIndex: number;
  triggerLetter: string;
  detourLetter?: string | undefined;
  swapWithLetter?: string | undefined;
  decoyLetter?: string | undefined;
  label: string;
  taunt: string;
  voiceCategory: TrollVoiceCategory;
};

export type TrollStatus = {
  dayKey: string;
  isKeyboardDay: boolean;
  clickOnly?: boolean | undefined;
  chaosVariant?: TrollChaosVariantSpec | undefined;
  difficultyLabel?: string | undefined;
  limitMs: number;
  gremlinTargetMs: number;
  pranks: TrollPrankSpec[];
  completed: boolean;
  officialTimeMs: number | null;
  rank: number | null;
  totalPlayers: number;
  beatGremlin: boolean;
  beatenByCount: number;
  trollStreak: number;
  bestTrollStreak: number;
};

export type TrollStartResponse = {
  raceId: string;
  ruleId: string;
  explainerClipId: string;
  dayKey: string;
  postNumber: number;
  sequence: string[];
  isKeyboardDay: boolean;
  clickOnly?: boolean | undefined;
  chaosVariant?: TrollChaosVariantSpec | undefined;
  difficultyLabel?: string | undefined;
  limitMs: number;
  gremlinTargetMs: number;
  gremlinGhost: GhostRun;
  pranks: TrollPrankSpec[];
  isPractice: boolean;
};

export type TrollFinishRequest = {
  raceId: string;
  keyLog: KeyLogEntry[];
  mistakes: number;
  falseStarted: boolean;
  timedOut?: boolean | undefined;
  fakeGoPenaltyMs?: number | undefined;
  practiceGuideUsed?: boolean | undefined;
  inputMode?: RaceInputMode | undefined;
  inputIntegrity?: InputIntegrityTelemetry | undefined;
};

export type TrollFinishResponse = {
  accepted: boolean;
  reason?: string | undefined;
  unverified?: boolean | undefined;
  timeMs: number | null;
  rawTimeMs?: number | null | undefined;
  overLimit?: boolean | undefined;
  rawTypingMs: number | null;
  penaltyMs: number;
  completed: boolean;
  passed: boolean;
  beatGremlin: boolean;
  badgeNewlyUnlocked: boolean;
  gremlinTargetMs: number;
  limitMs: number;
  reachedIndex: number;
  totalLetters: number;
  accuracyPct: number;
  isOfficialFirstFinish: boolean;
  isPractice: boolean;
  rank: number | null;
  totalPlayers: number;
  trollStreak: number;
  bestTrollStreak: number;
  beatenByCount: number;
  gremlinLine: string;
  pranksSurvived?: string[] | undefined;
  profile: PlayerProfile;
};

export type CustomChallengeRuleId =
  | 'classic'
  | 'first-half'
  | 'reverse'
  | 'skip'
  | 'vowel-free'
  | 'double-vowels'
  | 'mirror';

export type CustomChallengeMode = 'ghost' | 'live';
export type CustomChallengeDurationUnit = 'minutes' | 'hours' | 'days';
export type CustomChallengeLimit = number | null;
export type CustomChallengeDurationHours = 1 | 6 | 24;
export type CustomChallengeJoinStatus = 'none' | 'pending' | 'approved' | 'declined';

export type FriendTauntCategory = 'friend_intro' | 'friend_win' | 'friend_respect';

export type FriendTauntOption = {
  id: string;
  category: FriendTauntCategory;
  text: string;
};

export type FriendTauntConfig = {
  introId?: string | null | undefined;
  winId?: string | null | undefined;
  customNote?: string | null | undefined;
};

export type UserRulePbGhost = {
  userId: string;
  username: string;
  avatarUrl: string | null;
  ruleId: string;
  timeMs: number;
  offsetsMs: number[];
  updatedAt: number;
};

export type CustomChallengeRuleSpec = {
  id: CustomChallengeRuleId;
  canonicalRuleId: string;
  explainerClipId: string;
  label: string;
  description: string;
  clickOnly: boolean;
  suddenDeath: boolean;
  blackoutImmediate: boolean;
  mirrored: boolean;
  limitMs: number;
  parMs: number;
};

export type CustomChallengeEntry = {
  userId: string;
  username: string;
  avatarUrl: string | null;
  countryCode: string;
  bestTimeMs: number | null;
  completed: boolean;
  beatHost: boolean;
  accuracyPct: number;
  updatedAt: number;
  keyLog?: KeyLogEntry[] | undefined;
};

export type CustomChallengeRecordedGhost = {
  ruleId: CustomChallengeRuleId;
  limitMs: number;
  sequence: string[];
  timeMs: number;
  offsetsMs: number[];
  accuracyPct: number;
};

export type CustomChallengeParticipant = {
  userId: string;
  username: string;
  avatarUrl: string | null;
  countryCode: string;
  status: 'approved' | 'pending' | 'declined';
  requestedAt: number;
};

export type CustomChallenge = {
  id: string;
  joinCode?: string | undefined;
  postId?: string | null | undefined;
  postUrl?: string | null | undefined;
  dayKey: string;
  hostUserId: string;
  hostUsername: string;
  hostAvatarUrl: string | null;
  hostCountryCode: string;
  mode: CustomChallengeMode;
  ruleId: CustomChallengeRuleId;
  canonicalRuleId: string;
  explainerClipId: string;
  ruleLabel: string;
  ruleDescription: string;
  customTitle?: string | null | undefined;
  customDescription?: string | null | undefined;
  sequence: string[];
  limitMs: number;
  clickOnly: boolean;
  suddenDeath: boolean;
  blackoutImmediate: boolean;
  mirrored: boolean;
  playerLimit: CustomChallengeLimit;
  durationHours?: CustomChallengeDurationHours | undefined;
  durationMs: number | null;
  durationLabel?: string | undefined;
  approveJoiners: boolean;
  createdAt: number;
  editedAt?: number | null | undefined;
  rulesChangedResetAt?: number | null | undefined;
  expiresAt: number | null;
  closedAt?: number | null | undefined;
  quotaCounted?: boolean | undefined;
  status: 'awaiting-host' | 'open' | 'live-racing' | 'closed';
  hostTimeMs: number | null;
  hostGhost: GhostRun | null;
  hostLastActiveAt: number;
  liveStartedAt?: number | null | undefined;
  liveAutoFellBackToGhost?: boolean | undefined;
  taunts?: FriendTauntConfig | undefined;
  participants: Record<string, CustomChallengeParticipant>;
  entries: CustomChallengeEntry[];
  leaderChangedAt?: number | null | undefined;
  hostReclaimedAt?: number | null | undefined;
  lastLeadAlertLeaderUserId?: string | null | undefined;
  lastLeadAlertAt?: number | null | undefined;
  liveInviteRoomByUser?: Record<string, string> | undefined;
};

export type CustomChallengeView = {
  challenge: Omit<CustomChallenge, 'entries'>;
  title: string;
  slotsLabel: string;
  timeLeftLabel: string;
  joinedCount: number;
  isFull: boolean;
  isExpired: boolean;
  isClosed: boolean;
  hostOnline: boolean;
  hostAbsentFallbackTriggered: boolean;
  viewerIsHost: boolean;
  viewerJoinStatus: CustomChallengeJoinStatus;
  viewerBestTimeMs: number | null;
  viewerRank: number | null;
  viewerLiveInviteRoomCode: string | null;
  pendingParticipants: CustomChallengeParticipant[];
  approvedParticipants: CustomChallengeParticipant[];
  standings: Array<CustomChallengeEntry & { rank: number; gapToFirstMs: number | null }>;
  leaderUserId: string | null;
  leaderUsername: string | null;
  leaderTimeMs: number | null;
  leaderChangedAt: number | null;
  isNewLeaderRecent: boolean;
  leaderBannerText: string | null;
  hostBeatenByUsername: string | null;
  hostBeatenByTimeMs: number | null;
  hostBeatenByGapMs: number | null;
  remainingDailyQuota: number;
};

export type MyChallengeSummary = {
  challengeId: string;
  joinCode: string;
  title: string;
  ruleLabel: string;
  mode: CustomChallengeMode;
  status: CustomChallenge['status'];
  hostUserId: string;
  hostUsername: string;
  hostTimeMs: number | null;
  postId: string | null;
  postUrl: string | null;
  createdAt: number;
  editedAt?: number | null | undefined;
  rulesChangedResetAt?: number | null | undefined;
  customDescription?: string | null | undefined;
  expiresAt: number | null;
  closedAt: number | null;
  timeLeftLabel: string;
  joinedCount: number;
  playerLimit: CustomChallengeLimit;
  slotsLabel: string;
  leaderUsername: string | null;
  leaderTimeMs: number | null;
  winnerUsername: string | null;
  winnerTimeMs: number | null;
  myTimeMs: number | null;
  myRank: number | null;
  totalFinished: number;
  isActive: boolean;
  viewerIsHost: boolean;
  topStandings: Array<{
    rank: number;
    username: string;
    bestTimeMs: number | null;
    completed: boolean;
    updatedAt: number;
  }>;
};

export type MyChallengesResponse = {
  active: MyChallengeSummary[];
  joined: MyChallengeSummary[];
  finished: MyChallengeSummary[];
};

export type VoiceSessionState = {
  announcerId:
    | 'announcer'
    | 'cohost'
    | 'roaster'
    | 'trashtalker'
    | 'hypeman'
    | 'hypequeen'
    | 'coach';
  announcerName: string;
  announcerArchetype: string;
  welcomeSeen: boolean;
  seenExplainersToday: Record<string, boolean>;
  seenFeatureExplainers?: Record<string, boolean> | undefined;
};

export type ClientPlatform = 'mobile' | 'desktop' | 'unknown';

export type InitPayload = {
  loggedIn: boolean;
  serverNow: number;
  clientPlatform?: ClientPlatform | undefined;
  postId: string | null;
  postDayKey: string;
  todayKey: string;
  isPastDayPost: boolean;
  todayPostId: string | null;
  todayPostUrl: string | null;
  postNumber: number;
  racedTodayCount: number;
  liveDuelsCount: number;
  topGhosts: GhostRun[];
  rankedStanding: RankedStanding | null;
  daily: DailyMetadata;
  postDaily: DailyMetadata;
  profile: PlayerProfile | null;
  soloStatus: SoloStatus;
  duelStatus: DuelDailyStatus;
  twistStatus: TwistStatus;
  trollStatus?: TrollStatus | undefined;
  cupSummary: CupSummary;
  inviteRoomCode?: string | null | undefined;
  postCustomChallengeId?: string | null | undefined;
  customChallenge?: CustomChallengeView | null | undefined;
  postedResultToday?: boolean | undefined;
  voiceState?: VoiceSessionState | undefined;
  activeMatch?: MatchState | null | undefined;
  activeCupSession?: CupStartMatchResponse | null | undefined;
  activeDojoSession?: BotDojoSession | null | undefined;
  boards: Record<BoardTabId, LeaderboardResponse>;
};

export type RaceStartRequest = {
  mode: 'solo-daily' | 'sprint';
  dayKey?: string | undefined;
  customSequence?: string[] | undefined;
  isBeatChallenge?: boolean | undefined;
  challengeName?: string | undefined;
  ghosts?: GhostRun[] | undefined;
};

export type RaceStartResponse = {
  raceId: string;
  ruleId: string;
  ruleIds?: string[] | undefined;
  explainerClipId: string;
  mode: 'solo-daily' | 'sprint';
  dayKey: string;
  sequence: string[];
  serverStartAt: number | null;
  limitMs: number | null;
  runs: number;
  isPractice: boolean;
  challengeName: string;
  soloKind?: SoloDailyKind | undefined;
  clickOnly?: boolean | undefined;
  mirrored?: boolean | undefined;
  suddenDeath?: boolean | undefined;
  blindAfterIndex?: number | null | undefined;
  requireShift?: boolean | undefined;
  typoTaxMs?: number | undefined;
  memoryFlashMs?: number | undefined;
  countdownSprint?: boolean | undefined;
  postNumber: number;
  ghosts: GhostRun[];
  pbOffsetsMs: number[] | null;
};

export type SoloFinishRequest = {
  raceId: string;
  mode: 'solo-daily' | 'sprint';
  keyLog: KeyLogEntry[];
  mistakes: number;
  falseStarted: boolean;
  timedOut?: boolean | undefined;
  practiceGuideUsed?: boolean | undefined;
  inputMode?: RaceInputMode | undefined;
  inputIntegrity?: InputIntegrityTelemetry | undefined;
};

export type SoloFinishResponse = {
  accepted: boolean;
  reason?: string | undefined;
  unverified: boolean;
  timeMs: number | null;
  rawTimeMs?: number | null | undefined;
  overLimit?: boolean | undefined;
  countdownSprint?: boolean | undefined;
  scoreUnit?: 'ms' | 'letters' | undefined;
  lettersCount?: number | undefined;
  completed: boolean;
  passed: boolean;
  limitMs: number | null;
  reachedIndex: number;
  totalLetters: number;
  accuracyPct: number;
  isOfficialFirstFinish: boolean;
  isPractice: boolean;
  isNewPb: boolean;
  rank: number | null;
  totalPlayers: number;
  percentileFaster: number | null;
  streak: number;
  bestStreak: number;
  ghostsBeaten: number;
  ghostsTotal: number;
  enteredTop5Today?: boolean | undefined;
  tookRank1Today?: boolean | undefined;
  improvedToday?: boolean | undefined;
  officialBestTimeMs?: number | null | undefined;
  officialBestCount?: number | null | undefined;
  updatedBoard?: LeaderboardResponse | undefined;
  canShare: boolean;
  sharedToday: boolean;
  profile: PlayerProfile;
};

export type QueueParticipant = {
  userId: string;
  username: string;
  avatarUrl: string | null;
  countryCode?: string | undefined;
  rating: number;
  isBot: boolean;
  recentTimes?: number[] | undefined;
};

export type RoundSubmission = {
  userId: string;
  finished: boolean;
  validTimeMs: number | null;
  effectiveTimeMs?: number | undefined;
  stolenLetters?: number | undefined;
  cursor: number;
  mistakes: number;
  accuracyPct: number;
  forfeited: boolean;
  unverified: boolean;
  submittedAtMs: number;
};

export type MatchRoundSummary = {
  roundNumber: number;
  winnerUserId: string | null;
  replayed: boolean;
  sequenceMode: SequenceMode;
  roundRuleLabel?: string | undefined;
  letterCount: number;
  players: Record<string, RoundSubmission>;
};

export type BotScheduleEvent = {
  atMs: number;
  type: 'key' | 'stun';
  index: number;
};

export type BotRoundSchedule = {
  roundNumber: number;
  totalMs: number;
  events: BotScheduleEvent[];
  accuracyPct: number;
  mistakes: number;
};

export type MatchMode = 'duel-daily' | 'ranked' | 'friend';

export type EloChangeSummary = {
  before: number;
  after: number;
  delta: number;
  matchesBefore: number;
  matchesAfter: number;
  placedBefore: boolean;
  placedAfter: boolean;
  tierBefore: TierName;
  tierAfter: TierName;
  promoted: boolean;
  demoted: boolean;
  botHalfK?: boolean | undefined;
  botCutoffZero?: boolean | undefined;
};

export type MatchState = {
  matchId: string;
  ruleId: string;
  ruleIds?: string[] | undefined;
  explainerClipId: string;
  dayKey: string;
  postNumber?: number | undefined;
  mode: MatchMode;
  queueOrigin: QueueType | 'friend';
  unrankedBotFallback: boolean;
  duelKind?: DuelDailyKind | undefined;
  sequenceMode: SequenceMode;
  nextRoundRuleLabel?: string | undefined;
  seriesFormat: SeriesFormat;
  runs: number;
  letterCount: number;
  roundLimitMs: number;
  clickOnly?: boolean | undefined;
  mirrored?: boolean | undefined;
  suddenDeath?: boolean | undefined;
  handicapEnabled?: boolean | undefined;
  handicapMsByUser?: Record<string, number> | undefined;
  tugOfWar?: boolean | undefined;
  stealOnMistake?: boolean | undefined;
  pressureShrink?: boolean | undefined;
  mixedBo7?: boolean | undefined;
  taunts?: FriendTauntConfig | undefined;
  opponentPbGhostMeta?: { username: string; timeMs: number } | undefined;
  status: 'ready-check' | 'countdown' | 'racing' | 'round-over' | 'finished' | 'cancelled';
  players: [QueueParticipant, QueueParticipant];
  playerIds: [string, string];
  readyBy: Record<string, boolean>;
  awayBy?: Record<string, boolean> | undefined;
  awayDeadlineAt?: number | undefined;
  requeueUserIds?: string[] | undefined;
  botReadyAt?: Record<string, number> | undefined;
  readyDeadlineAt: number;
  scores: Record<string, number>;
  currentRound: number;
  roundStartAt: number;
  roundSeed: string;
  sequence: string[];
  submissions: Record<string, RoundSubmission>;
  roundHistory: MatchRoundSummary[];
  winnerUserId: string | null;
  botSchedules?: Record<number, BotRoundSchedule> | undefined;
  eloChanges?: Record<string, EloChangeSummary> | undefined;
  streakUpdate?: { streak: number; bestStreak: number } | undefined;
  dailyCompletedBy?: Record<
    string,
    {
      officialTimeMs: number | null;
      rank: number | null;
      totalPlayers: number;
      percentileFaster: number | null;
      streakCount: number;
      streakClean: boolean;
    }
  > | undefined;
  rematchVotes?: Record<string, boolean> | undefined;
  rematchDeadlineAt?: number | undefined;
  rematchMatchId?: string | undefined;
  lastHeartbeatAt: Record<string, number>;
  lastProgressAt: Record<string, number>;
  lastProgressIndex: Record<string, number>;
  createdAt: number;
  updatedAt: number;
  reason?: string | undefined;
};

export type QueueStatusResponse = {
  status: 'idle' | 'queued' | 'bot-available' | 'matched';
  queue: QueueType | null;
  waitedMs: number;
  match?: MatchState | undefined;
};

export type FriendRoomCreateRequest = {
  sequenceMode: SequenceMode;
  seriesFormat: 3 | 5;
  taunts?: FriendTauntConfig | undefined;
};

export type FriendRoom = {
  code: string;
  host: QueueParticipant;
  sequenceMode: SequenceMode;
  seriesFormat: 3 | 5;
  matchId: string | null;
  createdAt: number;
  expiresAt?: number | undefined;
  hostGhost?: GhostRun | undefined;
  guestGhost?: GhostRun | undefined;
  taunts?: FriendTauntConfig | undefined;
};

export type RealtimeUserEvent =
  | { type: 'match_found'; matchId: string; match: MatchState }
  | { type: 'friend_joined'; code: string; matchId: string; match: MatchState };

export type RealtimeMatchEvent =
  | { type: 'match_found'; match: MatchState }
  | { type: 'player_ready'; matchId: string; userId: string; match: MatchState }
  | {
      type: 'countdown_start';
      matchId: string;
      round: number;
      serverStartAt: number;
      match: MatchState;
    }
  | { type: 'match_cancelled'; matchId: string; reason: string; match: MatchState }
  | {
      type: 'round_ready';
      matchId: string;
      round: number;
      sequence: string[];
      serverStartAt: number;
      roundLimitMs: number;
      runs: number;
      match?: MatchState | undefined;
    }
  | { type: 'progress'; matchId: string; round: number; userId: string; index: number }
  | {
      type: 'match_emote';
      matchId: string;
      userId: string;
      emote: MatchEmote;
      sentAt: number;
    }
  | { type: 'rematch_update'; matchId: string; match: MatchState }
  | { type: 'rematch_ready'; matchId: string; newMatch: MatchState }
  | { type: 'round_result'; matchId: string; summary: MatchRoundSummary; match: MatchState }
  | { type: 'match_result'; matchId: string; match: MatchState }
  | { type: 'opponent_left'; matchId: string; userId: string; match: MatchState };

export type FlaggedRunRecord = {
  id: string;
  userId: string;
  username: string;
  mode: 'solo-daily' | 'duel-daily' | 'ranked' | 'sprint';
  dayKey: string;
  timeMs: number;
  equivalent26Ms: number;
  letterCount: number;
  scoreValue: number;
  boardKey: string;
  lockKey?: string | undefined;
  matchId?: string | undefined;
  createdAt: number;
  status: 'pending' | 'approved' | 'rejected';
};

export type ShareRequest = {
  challengeKind: 'solo-daily' | 'duel-daily' | 'cup-daily' | 'twist-daily' | 'troll-daily';
  dayKey: string;
  allowRunAsUser?: boolean | undefined;
  userNote?: string | undefined;
  keyLog?: KeyLogEntry[] | undefined;
  sequence?: string[] | undefined;
  timeMs?: number | null | undefined;
  challengeName?: string | undefined;
  rank?: number | null | undefined;
};

export type ShareResponse = {
  ok: boolean;
  alreadyShared: boolean;
  postedAs: 'USER' | 'CLIPBOARD';
  parentId?: string | null | undefined;
  targetType?: 'pinned-reply' | 'top-level' | undefined;
  commentText: string;
  error?: string | undefined;
};

export type ChallengeSuggestRequest = {
  kind: 'solo' | 'duel';
  rule: 'classic' | 'reverse' | 'shuffled' | 'double' | 'triple';
  limitSec: number;
  name?: string | undefined;
  allowRunAsUser?: boolean | undefined;
};

export type ChallengeSuggestResponse = {
  ok: boolean;
  postedAs: 'USER' | 'CLIPBOARD';
  commentText: string;
  error?: string | undefined;
};
