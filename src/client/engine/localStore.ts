import {
  BOT_PRESETS,
  generatePresetBotSchedule,
  generateSmartBotRoundSchedule,
  pickRivalForElo,
} from '../../shared/bots';
import { pickBossForDay } from '../../shared/bosses';
import {
  getDayNumber,
  getDailyMetadata,
  getDuelChallengeByRuleId,
  getSoloChallengeByRuleId,
  getUtcDayKey,
} from '../../shared/calendar';
import { buildWordleEmojiGrid } from '../../shared/communityChallenge';
import {
  ANTI_CHEAT_CONFIG,
  APP_VERSION,
  COUNTRY_CONFIG,
  ELO_CONFIG,
  GAME_CONFIG,
  LIVE_MATCH_CONFIG,
  MATCHMAKING_CONFIG,
} from '../../shared/config';
import {
  detectDefaultCountryCode,
  getContinentNameFromCode,
  getCountryByCode,
  isValidCountryCode,
} from '../../shared/countries';
import {
  buildCupMatchRoundsData,
  buildInitialCupGroups,
  computeRealCupPhase,
  createPlayoffScaffold,
  DEFAULT_INITIAL_CUP_BRACKET_SIZE,
  getCupParticipantTournamentStats,
  getCupWindowSchedule,
  getCupWinsNeeded,
  getViewerCupCeremonyOutcome,
  repairFakeHumanCupState,
  resolveCupRoundWinner,
  resolveGslGroupStep,
  resolvePlayoffBracketStep,
} from '../../shared/cup';
import {
  buildCustomChallengeView,
  CUSTOM_CHALLENGE_DAILY_LIMIT,
  evaluateCustomChallengeEditImpact,
  evaluateCustomChallengeKeyLog,
  evaluateRecordedDraftGhostFit,
  getCustomChallengeJoinedCount,
  getCustomChallengeRule,
  getCustomChallengeSequence,
  validateCustomChallengeDescription,
  validateCustomChallengeTitle,
  validateCustomLetters,
  validateCustomPlayerLimit,
  validateCustomTimeLimitSec,
  validateCustomTimeOpen,
} from '../../shared/customChallenge';
import { calculateRankedEloOutcome } from '../../shared/elo';
import {
  advanceDailyStreakWithFreeze,
  awardGrandSlamIfComplete,
} from '../../shared/streakFreeze';
import { formatMs } from '../../shared/formatTime';
import {
  buildBotGhostOffsets,
  countBeatenGhosts,
  extractOffsetsFromKeyLog,
  mergeLeaderboardWithStoredGhosts,
} from '../../shared/ghosts';
import {
  generateSequenceForKind,
  generateSequenceForRule,
  getRuleById,
} from '../../shared/rules';
import {
  computeCountdownSprintGhostsOutcome,
  computeDuelSeriesLeaderboardScore,
  computeEloHandicapMsByUser,
  computePercentileFaster,
  formatChallengeScore,
  resolveRoundOutcome,
} from '../../shared/scoring';
import { getDailyDuelRoundInfo } from '../../shared/sequences';
import {
  buildCustomChallengeSharePayload,
  generateChallengeJoinCode,
  normalizeChallengeJoinCode,
} from '../../shared/shareLinks';
import {
  advanceReadyAndCountdownState,
  markPlayerPresenceInState,
  markPlayerReadyInState,
  pickBotReadyDelayMs,
} from '../../shared/readyStateMachine';
import {
  adaptTrollPranksToSequence,
  buildGremlinGhost,
  computeGremlinTargetMs,
  getDailyTrollPranks,
  getDailyTrollVariant,
  getTrollVariantById,
  getTrollWeekdayDifficulty,
  GREMLIN_LINES,
  isTrollKeyboardDay,
  TROLL_LIMIT_MS,
  validateTrollKeyLog,
} from '../../shared/troll';
import {
  buildTwistBossGhost,
  computeTwistBossTargetMs,
  didBeatDailyBoss,
  evaluateTwistKeyLog,
  getTwistForDay,
  getTwistSequence,
  getTwistSpecById,
} from '../../shared/twists';
import type {
  BoardTabId,
  BotDojoSession,
  BotRoundSchedule,
  ChallengeSuggestRequest,
  ChallengeSuggestResponse,
  ContinentCode,
  CupBracketSize,
  CupFinishMatchRequest,
  CupFinishMatchResponse,
  CupMatch,
  CupMatchRoundReplay,
  CupParticipant,
  CupRoundPlayerLog,
  CupRoundResultSummary,
  CupSittingRecord,
  CupStartMatchResponse,
  CupSummary,
  CupTournamentView,
  CustomChallenge,
  CustomChallengeDurationUnit,
  CustomChallengeEntry,
  CustomChallengeMode,
  CustomChallengeRecordedGhost,
  CustomChallengeRuleId,
  CustomChallengeView,
  DuelDailyStatus,
  FriendRoom,
  FriendRoomCreateRequest,
  FriendTauntConfig,
  GameSettings,
  GhostRun,
  InitPayload,
  InputIntegrityTelemetry,
  KeyLogEntry,
  LeaderboardResponse,
  LeaderboardRow,
  MatchEmote,
  MatchRoundSummary,
  MatchState,
  MyChallengesResponse,
  MyChallengeSummary,
  PlayerProfile,
  QueueParticipant,
  QueueStatusResponse,
  QueueType,
  RaceStartRequest,
  RaceStartResponse,
  RankedStanding,
  RankingScope,
  RecentMatchEntry,
  RoundSubmission,
  SequenceMode,
  SeriesFormat,
  ShareRequest,
  ShareResponse,
  SoloFinishRequest,
  SoloFinishResponse,
  SoloStatus,
  TrollChaosVariantId,
  TrollChaosVariantSpec,
  TrollFinishRequest,
  TrollFinishResponse,
  TrollStartResponse,
  TrollStatus,
  TwistFinishRequest,
  TwistFinishResponse,
  TwistStartResponse,
  TwistStatus,
  UserRulePbGhost,
  VoiceSessionState,
} from '../../shared/types';
import type { DailyAnnouncerId } from '../../shared/voices';
import {
  describeValidationRejection,
  validateKeyLog,
  type KeyLogValidationInput,
} from '../../shared/validation';
import { getDailyAnnouncerForDay } from '../../shared/voices';
import {
  buildWebInviteLink,
  getWebInviteCode,
  sanitizeDisplayName,
} from './webBridge';

const STORAGE_KEY = 'atoz:desktop:v1:state';

let localClockOffsetMs = 0;

export function setLocalClockOffsetMs(offsetMs: number): void {
  if (Number.isFinite(offsetMs)) {
    localClockOffsetMs = offsetMs;
  }
}

function nowSyncedMs(): number {
  return Date.now() + localClockOffsetMs;
}

function detectClientPlatform(): 'mobile' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  const narrow = window.innerWidth < 768;
  const coarseOnly =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(any-pointer: fine)').matches;
  const mobileUa =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return narrow || coarseOnly || mobileUa ? 'mobile' : 'desktop';
}
const CONTINENT_TO_CODE: Record<string, ContinentCode> = {
  'North America': 'NA',
  'South America': 'SA',
  Europe: 'EU',
  Asia: 'AS',
  Africa: 'AF',
  Oceania: 'OC',
};

type DayScoreRecord = {
  bestMs: number;
  bestCount?: number | undefined;
  scoreUnit?: 'ms' | 'letters' | undefined;
  offsetsMs: number[];
  updatedAt: number;
};

type LocalPersistedState = {
  version: string;
  profile: PlayerProfile;
  voiceWelcomeSeen: boolean;
  voiceExplainersByDay: Record<string, Record<string, boolean>>;
  voiceFeatureExplainers: Record<string, boolean>;
  soloDailyByDay: Record<string, DayScoreRecord>;
  duelDailyByDay: Record<string, { bestMs: number; updatedAt: number }>;
  duelDailyWinsByDay: Record<string, boolean>;
  twistByDay: Record<string, { timeMs: number; beatBoss: boolean }>;
  trollByDay: Record<string, { timeMs: number; beatGremlin: boolean }>;
  pbGhostsByRule: Record<string, UserRulePbGhost>;
  customChallenges: Record<string, CustomChallenge>;
  friendRooms?: Record<string, FriendRoom>;
  cupByDay: Record<string, LocalCupDayState>;
  sharedByDay: Record<string, boolean>;
  totalWinsTodayByDay: Record<string, number>;
  totalWinsByMonth: Record<string, number>;
  recordedMatchIds?: string[] | undefined;
};

type LocalCupDayState = {
  dayKey: string;
  joined: boolean;
  bracketSize: CupBracketSize;
  entrants: CupParticipant[];
  groups: CupTournamentView['groups'];
  playoffMatches: CupMatch[];
  sittings: Record<string, CupSittingRecord>;
  champion: CupParticipant | null;
  rewardGranted?: boolean;
};

type ActiveSoloRace = {
  raceId: string;
  mode: 'solo-daily' | 'sprint';
  dayKey: string;
  ruleId: string;
  sequence: string[];
  limitMs: number | null;
  challengeName: string;
  clickOnly?: boolean;
  mirrored?: boolean;
  suddenDeath: boolean;
  countdownSprint?: boolean;
  isBeatChallenge?: boolean;
  ghosts?: GhostRun[] | undefined;
  startedAt: number | null;
};

type ActiveTwistRace = {
  raceId: string;
  dayKey: string;
  twistId: TwistStartResponse['twist']['id'];
  ruleId: string;
  sequence: string[];
  limitMs: number;
  bossTargetMs: number;
  startedAt: number | null;
};

type ActiveTrollRace = {
  raceId: string;
  dayKey: string;
  sequence: string[];
  limitMs: number;
  gremlinTargetMs: number;
  chaosVariant: TrollChaosVariantSpec;
  clickOnly: boolean;
  isPracticeVariant: boolean;
  startedAt: number | null;
};

type ActiveCustomRace = {
  raceId: string;
  challengeId: string;
  isHostSetup: boolean;
  ruleId: CustomChallengeRuleId;
  sequence: string[];
  limitMs: number;
  clickOnly: boolean;
  suddenDeath: boolean;
  startedAt: number | null;
};

type ActiveDraftGhostRace = {
  raceId: string;
  ruleId: CustomChallengeRuleId;
  sequence: string[];
  limitMs: number;
  clickOnly: boolean;
  suddenDeath: boolean;
  blackoutImmediate: boolean;
  mirrored: boolean;
  hostUsername: string;
  startedAt: number | null;
};

const memoryFallbackStorage = new Map<string, string>();
const activeSoloRaces = new Map<string, ActiveSoloRace>();
const activeTwistRaces = new Map<string, ActiveTwistRace>();
const activeTrollRaces = new Map<string, ActiveTrollRace>();
const activeCustomRaces = new Map<string, ActiveCustomRace>();
const activeDraftGhostRaces = new Map<string, ActiveDraftGhostRace>();
const inflightFinishRaces = new Set<string>();
const consumedLocalFinishRaceIds = new Set<string>();
const activeDojoSessions = new Map<string, BotDojoSession>();
const activeCupSessions = new Map<string, CupStartMatchResponse>();
const activeMatches = new Map<string, MatchState>();
const localFriendRooms = new Map<string, FriendRoom>();

let queueState: {
  queue: QueueType | null;
  joinedAt: number;
  away: boolean;
} = {
  queue: null,
  joinedAt: 0,
  away: false,
};

let pendingMatchId: string | null = null;
let pendingDojoId: string | null = null;
let pendingCupMatchId: string | null = null;

function cloneMatchSnapshot(match: MatchState): MatchState {
  return {
    ...match,
    playerIds: [...match.playerIds],
    players: [...match.players],
    scores: { ...match.scores },
    readyBy: { ...match.readyBy },
    submissions: { ...match.submissions },
    lastProgressIndex: { ...match.lastProgressIndex },
    lastProgressAt: { ...match.lastProgressAt },
    lastHeartbeatAt: { ...match.lastHeartbeatAt },
    roundHistory: [...match.roundHistory],
    ...(match.awayBy ? { awayBy: { ...match.awayBy } } : {}),
    ...(match.requeueUserIds ? { requeueUserIds: [...match.requeueUserIds] } : {}),
    ...(match.botReadyAt ? { botReadyAt: { ...match.botReadyAt } } : {}),
  };
}

function cloneCupSnapshot(session: CupStartMatchResponse): CupStartMatchResponse {
  return {
    ...session,
    ...(session.readyBy ? { readyBy: { ...session.readyBy } } : {}),
    ...(session.roundResults ? { roundResults: [...session.roundResults] } : {}),
    ...(session.completedRounds ? { completedRounds: [...session.completedRounds] } : {}),
  };
}

function cloneDojoSnapshot(session: BotDojoSession): BotDojoSession {
  return {
    ...session,
    readyBy: { ...session.readyBy },
    roundResults: [...session.roundResults],
  };
}

function readStorageRaw(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
  return memoryFallbackStorage.get(key) ?? null;
}

function writeStorageRaw(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
      return;
    }
  } catch {
    // Ignore storage errors
  }
  memoryFallbackStorage.set(key, value);
}

function makeUid(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

const GUEST_ID_KEY = 'atoz:desktop:v1:guestId';
let memoryGuestId: string | null = null;

function resolveCurrentPlayerId(): string {
  const existing = readStorageRaw(GUEST_ID_KEY)?.trim();
  if (existing && existing.length >= 6 && existing !== 'local-desktop-player') {
    return existing;
  }
  if (!memoryGuestId) {
    memoryGuestId = makeUid('guest');
  }
  writeStorageRaw(GUEST_ID_KEY, memoryGuestId);
  return memoryGuestId;
}

function rotateCurrentPlayerId(): string {
  const nextId = makeUid('guest');
  memoryGuestId = nextId;
  writeStorageRaw(GUEST_ID_KEY, nextId);
  return nextId;
}

function createDefaultProfile(): PlayerProfile {
  const countryCode = detectDefaultCountryCode();
  return {
    userId: resolveCurrentPlayerId(),
    username: 'Player',
    avatarUrl: null,
    countryCode,
    countryUpdatedAt: 0,
    countryChosen: false,
    rating: GAME_CONFIG.defaultElo,
    rankedWins: 0,
    rankedLosses: 0,
    rankedWinStreak: 0,
    bestWinStreak: 0,
    eloDeltaToday: 0,
    eloDeltaDayKey: getUtcDayKey(),
    eloHistory: [],
    modePbs: {},
    recentMatches: [],
    lastRankedAt: Date.now(),
    sprintPbMs: null,
    pbOffsetsMs: null,
    recentTimes: [],
    streak: 0,
    bestStreak: 0,
    lastStreakDay: null,
    streakFreezes: 0,
    streakFreezeUsedDay: null,
    grandSlamCount: 0,
    grandSlamDays: [],
    cupWins: 0,
    cupPodiums: 0,
    challengeMakerCount: 0,
    twistStreak: 0,
    bestTwistStreak: 0,
    lastTwistStreakDay: null,
    trollStreak: 0,
    bestTrollStreak: 0,
    lastTrollStreakDay: null,
    gremlinsSlain: 0,
    gremlinBadgeUnlocked: false,
    bossesBeaten: 0,
    bossBadges: [],
    showRankFlair: true,
    challengeLeadAlerts: true,
    musicEnabled: true,
    battleMusicInMatches: false,
    letterStats: {},
    createdAt: Date.now(),
  };
}

function loadPersistedState(): LocalPersistedState {
  const raw = readStorageRaw(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<LocalPersistedState>;
      if (parsed && parsed.profile) {
        const resolvedName = sanitizeDisplayName(parsed.profile.username, 'Player');
        const profile: PlayerProfile = {
          ...createDefaultProfile(),
          ...parsed.profile,
          userId: resolveCurrentPlayerId(),
          username: resolvedName,
        };
        return {
          version: APP_VERSION,
          profile,
          voiceWelcomeSeen: Boolean(parsed.voiceWelcomeSeen),
          voiceExplainersByDay: parsed.voiceExplainersByDay ?? {},
          voiceFeatureExplainers: parsed.voiceFeatureExplainers ?? {},
          soloDailyByDay: parsed.soloDailyByDay ?? {},
          duelDailyByDay: parsed.duelDailyByDay ?? {},
          duelDailyWinsByDay: parsed.duelDailyWinsByDay ?? {},
          twistByDay: parsed.twistByDay ?? {},
          trollByDay: parsed.trollByDay ?? {},
          pbGhostsByRule: parsed.pbGhostsByRule ?? {},
          customChallenges: parsed.customChallenges ?? {},
          friendRooms: parsed.friendRooms ?? {},
          cupByDay: parsed.cupByDay ?? {},
          sharedByDay: parsed.sharedByDay ?? {},
          totalWinsTodayByDay: parsed.totalWinsTodayByDay ?? {},
          totalWinsByMonth: parsed.totalWinsByMonth ?? {},
          recordedMatchIds: parsed.recordedMatchIds ?? [],
        };
      }
    } catch {
      // Corrupt state falls back to clean defaults
    }
  }
  const fresh: LocalPersistedState = {
    version: APP_VERSION,
    profile: createDefaultProfile(),
    voiceWelcomeSeen: false,
    voiceExplainersByDay: {},
    voiceFeatureExplainers: {},
    soloDailyByDay: {},
    duelDailyByDay: {},
    duelDailyWinsByDay: {},
    twistByDay: {},
    trollByDay: {},
    pbGhostsByRule: {},
    customChallenges: {},
    friendRooms: {},
    cupByDay: {},
    sharedByDay: {},
    totalWinsTodayByDay: {},
    totalWinsByMonth: {},
  };
  savePersistedState(fresh);
  return fresh;
}

function recordLocalHumanWin(state: LocalPersistedState, dayKey: string): void {
  const monthKey = dayKey.slice(0, 7);
  state.totalWinsTodayByDay[dayKey] = (state.totalWinsTodayByDay[dayKey] ?? 0) + 1;
  state.totalWinsByMonth[monthKey] = (state.totalWinsByMonth[monthKey] ?? 0) + 1;
}

function backfillLocalRecords(
  state: LocalPersistedState,
  dayKey: string,
  monthKey: string
): boolean {
  let changed = false;

  // 1. Backfill Sprint PB from soloDailyByDay, pbGhostsByRule, and recentTimes
  const sprintCandidates: number[] = [];
  if (state.profile.sprintPbMs !== null && state.profile.sprintPbMs > 0) {
    sprintCandidates.push(state.profile.sprintPbMs);
  }
  for (const [dk, rec] of Object.entries(state.soloDailyByDay)) {
    if (!rec || rec.scoreUnit === 'letters' || !Number.isFinite(rec.bestMs) || rec.bestMs <= 0) {
      continue;
    }
    const soloMeta = getDailyMetadata(dk).solo;
    if (soloMeta.countdownSprint) continue;
    const rawMs = Math.round(rec.bestMs);
    if (soloMeta.letterCount !== GAME_CONFIG.alphabetLength) {
      const scaled = Math.round((rawMs * GAME_CONFIG.alphabetLength) / Math.max(1, soloMeta.letterCount));
      if (scaled >= ANTI_CHEAT_CONFIG.minValid26Ms) {
        sprintCandidates.push(scaled);
      }
      continue;
    }
    if (rawMs >= ANTI_CHEAT_CONFIG.minValid26Ms) {
      sprintCandidates.push(rawMs);
    }
  }
  for (const [ruleId, pb] of Object.entries(state.pbGhostsByRule)) {
    const ruleDef = getRuleById(ruleId);
    if (ruleDef?.countdownSprint) continue;
    if (
      (ruleId.startsWith('solo:') || ruleId === 'sprint:classic' || ruleId === 'custom:classic') &&
      (!ruleDef || ruleDef.letterCount === GAME_CONFIG.alphabetLength) &&
      Number.isFinite(pb.timeMs) &&
      pb.timeMs >= ANTI_CHEAT_CONFIG.minValid26Ms
    ) {
      sprintCandidates.push(Math.round(pb.timeMs));
    }
  }
  for (const rt of state.profile.recentTimes) {
    if (Number.isFinite(rt) && rt >= ANTI_CHEAT_CONFIG.minValid26Ms) {
      sprintCandidates.push(Math.round(rt));
    }
  }
  if (sprintCandidates.length > 0) {
    const bestMs = Math.min(...sprintCandidates);
    if (state.profile.sprintPbMs === null || bestMs < state.profile.sprintPbMs) {
      state.profile.sprintPbMs = bestMs;
      changed = true;
    }
  }

  // 2. Backfill Wins Today & Wins This Month monotonically from stored daily/ranked/cup results
  const todayFromStored =
    (state.duelDailyWinsByDay[dayKey] ? 1 : 0) +
    (state.twistByDay[dayKey]?.beatBoss ? 1 : 0) +
    (state.trollByDay[dayKey]?.beatGremlin ? 1 : 0);
  const existingToday = state.totalWinsTodayByDay[dayKey] ?? 0;
  if (todayFromStored > existingToday) {
    state.totalWinsTodayByDay[dayKey] = todayFromStored;
    changed = true;
  }

  let monthFromDaily = 0;
  for (const [dk, won] of Object.entries(state.duelDailyWinsByDay)) {
    if (won && dk.startsWith(monthKey)) monthFromDaily += 1;
  }
  for (const [dk, rec] of Object.entries(state.twistByDay)) {
    if (rec?.beatBoss && dk.startsWith(monthKey)) monthFromDaily += 1;
  }
  for (const [dk, rec] of Object.entries(state.trollByDay)) {
    if (rec?.beatGremlin && dk.startsWith(monthKey)) monthFromDaily += 1;
  }
  const monthCandidate = Math.max(
    state.totalWinsTodayByDay[dayKey] ?? 0,
    monthFromDaily + (state.profile.rankedWins ?? 0) + (state.profile.cupWins ?? 0)
  );
  const existingMonth = state.totalWinsByMonth[monthKey] ?? 0;
  if (monthCandidate > existingMonth) {
    state.totalWinsByMonth[monthKey] = monthCandidate;
    changed = true;
  }

  if (changed) {
    savePersistedState(state);
  }
  return changed;
}

function savePersistedState(state: LocalPersistedState): void {
  writeStorageRaw(STORAGE_KEY, JSON.stringify(state));
}

function updateProfileCountryStanding(profile: PlayerProfile): RankedStanding {
  const info = getCountryByCode(profile.countryCode);
  const contCode = CONTINENT_TO_CODE[info.continent] ?? 'NA';
  return {
    worldRank: 1,
    worldTotal: 1,
    continentRank: 1,
    continentTotal: 1,
    countryRank: 1,
    countryTotal: 1,
    continentCode: contCode,
    continentName: getContinentNameFromCode(info.code),
    countryCode: info.code,
    countryName: info.name,
    countryFlag: info.flag,
  };
}

function computeNextDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map((n) => Number(n));
  const ms = Date.UTC(y || 2026, (m || 1) - 1, d || 1) + 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function areConsecutiveDays(prevDay: string | null | undefined, curDay: string): boolean {
  if (!prevDay) return false;
  return computeNextDayKey(prevDay) === curDay;
}

function accumulateLetterStats(
  profile: PlayerProfile,
  sequence: readonly string[],
  keyLog: readonly KeyLogEntry[]
): void {
  let prevCorrectMs = 0;
  for (const [idx, msSinceGo, correct] of keyLog) {
    if (!correct) continue;
    const ch = (sequence[idx] ?? '').toUpperCase();
    if (!ch) continue;
    const gap = Math.max(10, msSinceGo - prevCorrectMs);
    prevCorrectMs = msSinceGo;
    const existing = profile.letterStats[ch] ?? { totalMs: 0, count: 0 };
    profile.letterStats[ch] = {
      totalMs: existing.totalMs + gap,
      count: existing.count + 1,
    };
  }
}

function recordModePb(
  profile: PlayerProfile,
  key: string,
  label: string,
  timeMs: number | null,
  dayKey: string,
  scoreUnit: 'ms' | 'letters' = 'ms'
): void {
  if (timeMs === null || !Number.isFinite(timeMs) || timeMs <= 0) return;
  const rounded = Math.round(timeMs);
  const map = { ...(profile.modePbs ?? {}) };
  const prev = map[key];
  const isBetter =
    !prev || (scoreUnit === 'letters' ? rounded > prev.timeMs : rounded < prev.timeMs);
  if (isBetter) {
    map[key] = {
      label,
      timeMs: rounded,
      ...(scoreUnit === 'letters' ? { scoreUnit: 'letters' } : {}),
      setAtDayKey: dayKey,
    };
    profile.modePbs = map;
  }
}

function recordRecentMatch(profile: PlayerProfile, entry: RecentMatchEntry): void {
  const existing = (profile.recentMatches ?? []).filter((m) => m.id !== entry.id);
  profile.recentMatches = [entry, ...existing].slice(0, 20);
}

function recordEloProgress(
  profile: PlayerProfile,
  dayKey: string,
  eloDelta: number,
  afterElo: number
): void {
  if (profile.eloDeltaDayKey === dayKey) {
    profile.eloDeltaToday = (profile.eloDeltaToday ?? 0) + eloDelta;
  } else {
    profile.eloDeltaDayKey = dayKey;
    profile.eloDeltaToday = eloDelta;
  }
  const hist = [...(profile.eloHistory ?? [])];
  const existingIdx = hist.findIndex((p) => p.dayKey === dayKey);
  if (existingIdx >= 0) {
    hist[existingIdx] = { dayKey, elo: afterElo };
  } else {
    hist.push({ dayKey, elo: afterElo });
  }
  profile.eloHistory = hist.slice(-14);
}

function getRemainingCustomQuota(
  state: LocalPersistedState,
  dayKey: string = getUtcDayKey()
): number {
  const used = Object.values(state.customChallenges).filter(
    (c) =>
      c.hostUserId === state.profile.userId &&
      c.dayKey === dayKey &&
      c.quotaCounted !== false
  ).length;
  return Math.max(0, CUSTOM_CHALLENGE_DAILY_LIMIT - used);
}

function awardDailyGrandSlam(state: LocalPersistedState, dayKey: string): void {
  awardGrandSlamIfComplete(
    state.profile,
    dayKey,
    Boolean(
      state.soloDailyByDay[dayKey] &&
        state.duelDailyWinsByDay[dayKey] &&
        state.twistByDay[dayKey] &&
        state.trollByDay[dayKey]
    )
  );
}

const CUSTOM_PB_ALIAS_KEYS: Record<string, readonly string[]> = {
  'custom:classic': ['custom:classic', 'solo:classic-sprint', 'solo:beat-the-clock'],
  'custom:first-half': ['custom:first-half', 'solo:first-half-sprint', 'twist:first-half'],
  'custom:reverse': ['custom:reverse', 'solo:reverse', 'twist:reverse'],
  'custom:skip': ['custom:skip', 'solo:every-other', 'twist:skip'],
  'custom:vowel-free': ['custom:vowel-free', 'solo:consonant-cruise', 'twist:vowel-free'],
  'custom:double-vowels': ['custom:double-vowels', 'solo:double-vowels', 'twist:double-vowels'],
  'custom:mirror': ['custom:mirror', 'twist:mirror'],
};

function resolveBestPbGhostForRule(
  state: LocalPersistedState,
  ruleId: string
): UserRulePbGhost | null {
  const candidates: UserRulePbGhost[] = [];
  const keys = CUSTOM_PB_ALIAS_KEYS[ruleId] ?? [ruleId];
  for (const key of keys) {
    const rec = state.pbGhostsByRule[key];
    if (rec && rec.timeMs > 0 && rec.offsetsMs.length > 0) {
      candidates.push(rec);
    }
  }
  if (
    (ruleId === 'custom:classic' || ruleId === 'solo:classic-sprint') &&
    state.profile.sprintPbMs &&
    state.profile.pbOffsetsMs &&
    state.profile.pbOffsetsMs.length === GAME_CONFIG.alphabetLength
  ) {
    candidates.push({
      userId: state.profile.userId,
      username: state.profile.username,
      avatarUrl: null,
      ruleId,
      timeMs: state.profile.sprintPbMs,
      offsetsMs: state.profile.pbOffsetsMs,
      updatedAt: Date.now(),
    });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.timeMs - b.timeMs);
  return { ...candidates[0]!, ruleId };
}

type NormalizedKeyLogResult = {
  accepted: boolean;
  reason?: string | undefined;
  completed: boolean;
  timeMs: number | null;
  reachedIndex: number;
  accuracyPct: number;
  flaggedUnverified: boolean;
};

function evaluateRunKeyLog(params: {
  expectedLength: number;
  keyLog: KeyLogEntry[];
  clickOnly?: boolean | undefined;
  inputMode?: 'keyboard' | 'pointer' | 'mixed' | undefined;
  suddenDeath?: boolean | undefined;
  countdownSprint?: boolean | undefined;
  limitMs?: number | null | undefined;
  falseStarted: boolean;
  timedOut: boolean;
  startedAtMs?: number | null | undefined;
  nowMs?: number | undefined;
  mistakeStunMs?: number | undefined;
  inputIntegrity?: InputIntegrityTelemetry | undefined;
}): NormalizedKeyLogResult {
  const nowMs = params.nowMs ?? nowSyncedMs();
  const startedAtMs =
    params.startedAtMs && params.startedAtMs <= nowMs
      ? params.startedAtMs
      : Math.max(0, nowMs - 60_000);
  const input: KeyLogValidationInput = {
    keyLog: params.keyLog,
    expectedLength: params.expectedLength,
    startedAtMs,
    serverNowMs: nowMs,
    falseStarted: params.falseStarted,
    clickOnly: params.clickOnly,
    inputMode: params.inputMode,
    allowIncomplete:
      params.timedOut || Boolean(params.suddenDeath) || Boolean(params.countdownSprint),
    countdownSprint: Boolean(params.countdownSprint),
    ...(params.countdownSprint && params.limitMs
      ? { maxKeyTimestampMs: params.limitMs + 1500 }
      : {}),
    mistakeStunMs: params.mistakeStunMs,
    ...(params.inputIntegrity ? { inputIntegrity: params.inputIntegrity } : {}),
  };
  const res = validateKeyLog(input);
  if (res.valid) {
    return {
      accepted: true,
      completed: res.completed,
      timeMs: res.timeMs,
      reachedIndex: res.reachedIndex,
      accuracyPct: res.accuracyPct,
      flaggedUnverified: res.flaggedUnverified,
    };
  }
  const hits = params.keyLog.filter((e) => e[2]).length;
  const misses = params.keyLog.length - hits;
  const total = hits + misses;
  return {
    accepted: false,
    reason: describeValidationRejection(res.reason),
    completed: false,
    timeMs: null,
    reachedIndex: hits,
    accuracyPct: total > 0 ? Math.round((hits / total) * 1000) / 10 : 100,
    flaggedUnverified: true,
  };
}

function toPerLetterTimes(recentTimes: readonly number[], letterCount: number): number[] {
  const safeCount = Math.max(1, letterCount);
  return recentTimes
    .filter((v) => Number.isFinite(v) && v > 0)
    .map((v) => (v > 2000 ? v / safeCount : v));
}

function makeLocalLeaderboardRow(params: {
  rank: number;
  profile: PlayerProfile;
  score: number;
  displayValue: string;
  isCurrentUser?: boolean;
  userId?: string;
  username?: string;
}): LeaderboardRow {
  return {
    rank: params.rank,
    userId: params.userId ?? params.profile.userId,
    username: params.username ?? params.profile.username,
    avatarUrl: null,
    countryCode: params.profile.countryCode,
    score: params.score,
    displayValue: params.displayValue,
    rating: params.profile.rating,
    rankedWins: params.profile.rankedWins,
    rankedLosses: params.profile.rankedLosses,
    isCurrentUser: params.isCurrentUser ?? true,
  };
}

async function buildBoardsMap(
  state: LocalPersistedState,
  dayKey: string
): Promise<Record<BoardTabId, LeaderboardResponse>> {
  const { profile } = state;
  const soloRecord = state.soloDailyByDay[dayKey];
  const twistRecord = state.twistByDay[dayKey];
  const trollRecord = state.trollByDay[dayKey];
  const monthKey = dayKey.slice(0, 7);

  const buildSingleBoard = (
    tab: BoardTabId,
    score: number | null,
    displayValue: string | null,
    scoreUnit?: 'ms' | 'letters'
  ): LeaderboardResponse => {
    const row =
      score !== null && displayValue !== null
        ? makeLocalLeaderboardRow({ rank: 1, profile, score, displayValue })
        : null;
    return {
      tab,
      dayKey,
      monthKey,
      ...(scoreUnit ? { scoreUnit } : {}),
      scope: 'world',
      rows: row ? [row] : [],
      totalPlayers: row ? 1 : 0,
      currentUserRow: row,
    };
  };

  backfillLocalRecords(state, dayKey, monthKey);
  const todayWins = state.totalWinsTodayByDay[dayKey] ?? 0;
  const monthWins = state.totalWinsByMonth[monthKey] ?? 0;
  const cupWins = profile.cupWins ?? 0;
  const duelRecord = state.duelDailyByDay[dayKey];
  const isSoloCount = Boolean(
    getDailyMetadata(dayKey).solo.countdownSprint || soloRecord?.scoreUnit === 'letters'
  );
  const soloBoardScore = soloRecord
    ? isSoloCount
      ? (soloRecord.bestCount ?? soloRecord.bestMs)
      : soloRecord.bestMs
    : null;

  return {
    'today-solo': buildSingleBoard(
      'today-solo',
      soloBoardScore,
      soloBoardScore !== null
        ? formatChallengeScore(soloBoardScore, isSoloCount ? 'letters' : 'ms')
        : null,
      isSoloCount ? 'letters' : undefined
    ),
    'today-1v1': buildSingleBoard(
      'today-1v1',
      duelRecord?.bestMs ?? null,
      duelRecord ? formatMs(duelRecord.bestMs) : null
    ),
    'today-twist': buildSingleBoard(
      'today-twist',
      twistRecord?.timeMs ?? null,
      twistRecord ? formatMs(twistRecord.timeMs) : null
    ),
    'today-troll': buildSingleBoard(
      'today-troll',
      trollRecord?.timeMs ?? null,
      trollRecord ? formatMs(trollRecord.timeMs) : null
    ),
    'wins-today': buildSingleBoard(
      'wins-today',
      todayWins > 0 ? todayWins : null,
      todayWins > 0 ? `${todayWins} ${todayWins === 1 ? 'win' : 'wins'}` : null
    ),
    'wins-month': buildSingleBoard(
      'wins-month',
      monthWins > 0 ? monthWins : null,
      monthWins > 0 ? `${monthWins} ${monthWins === 1 ? 'win' : 'wins'}` : null
    ),
    'cup-wins': buildSingleBoard(
      'cup-wins',
      cupWins > 0 ? cupWins : null,
      cupWins > 0 ? `${cupWins} ${cupWins === 1 ? 'Cup' : 'Cups'}` : null
    ),
    ranked: buildSingleBoard(
      'ranked',
      profile.rankedWins + profile.rankedLosses > 0 ? profile.rating : null,
      profile.rankedWins + profile.rankedLosses > 0 ? `${profile.rating} Elo` : null
    ),
    sprint: buildSingleBoard(
      'sprint',
      profile.sprintPbMs ?? null,
      profile.sprintPbMs !== null ? formatMs(profile.sprintPbMs) : null
    ),
  };
}

function getOrCreateLocalCupDay(state: LocalPersistedState, dayKey: string): LocalCupDayState {
  const existing = state.cupByDay[dayKey];
  if (existing) {
    if (existing.joined && existing.groups.length > 0) {
      const bestHumanMsToday = state.soloDailyByDay[dayKey]?.bestMs ?? null;
      const repaired = repairFakeHumanCupState({
        dayKey,
        bracketSize: existing.bracketSize,
        groups: existing.groups,
        playoffMatches: existing.playoffMatches,
        sittings: existing.sittings,
        champion: existing.champion,
        bestHumanMsToday,
      });
      if (repaired.repaired) {
        const hadFakeSelfReward = Boolean(
          existing.rewardGranted &&
            existing.champion?.userId === state.profile.userId &&
            !repaired.champion
        );
        existing.groups = repaired.groups;
        existing.playoffMatches = repaired.playoffMatches;
        existing.champion = repaired.champion;
        if (hadFakeSelfReward) {
          existing.rewardGranted = false;
          state.profile.cupWins = Math.max(0, (state.profile.cupWins ?? 0) - 1);
          state.profile.cupPodiums = Math.max(0, (state.profile.cupPodiums ?? 0) - 1);
          if ((state.profile.cupWins ?? 0) === 0) {
            state.profile.cupChampUntil = 0;
          }
        }
        savePersistedState(state);
      }
    }
    return existing;
  }
  const created: LocalCupDayState = {
    dayKey,
    joined: false,
    bracketSize: DEFAULT_INITIAL_CUP_BRACKET_SIZE,
    entrants: [],
    groups: [],
    playoffMatches: [],
    sittings: {},
    champion: null,
  };
  state.cupByDay[dayKey] = created;
  savePersistedState(state);
  return created;
}

function findViewerCupActiveMatch(
  dayState: LocalCupDayState,
  userId: string
): CupMatch | null {
  for (const grp of dayState.groups) {
    const hit = grp.matches.find(
      (m) => m.status !== 'finished' && (m.p1?.userId === userId || m.p2?.userId === userId)
    );
    if (hit) return hit;
  }
  return (
    dayState.playoffMatches.find(
      (m) => m.status !== 'finished' && (m.p1?.userId === userId || m.p2?.userId === userId)
    ) ?? null
  );
}

function buildCupTournamentView(state: LocalPersistedState, dayKey: string): CupTournamentView {
  const dayState = getOrCreateLocalCupDay(state, dayKey);
  const nowMs = Date.now();
  const bracketSize = dayState.bracketSize;
  const viewerActiveMatch = dayState.joined
    ? findViewerCupActiveMatch(dayState, state.profile.userId)
    : null;
  const { phase, phaseLabel } = computeRealCupPhase({
    joined: dayState.joined,
    champion: dayState.champion,
    viewerActiveMatch,
    groups: dayState.groups,
    playoffMatches: dayState.playoffMatches,
    bracketSize,
  });
  const viewerEliminated =
    dayState.joined &&
    !viewerActiveMatch &&
    dayState.champion?.userId !== state.profile.userId &&
    (dayState.groups.some((g) => g.eliminatedUserIds.includes(state.profile.userId)) ||
      Boolean(
        dayState.playoffMatches.some(
          (m) =>
            m.status === 'finished' &&
            m.winnerUserId &&
            m.winnerUserId !== state.profile.userId &&
            (m.p1?.userId === state.profile.userId || m.p2?.userId === state.profile.userId)
        )
      ));
  const gf = dayState.playoffMatches.find((m) => m.roundKind === 'final') ?? null;
  const humanEntrants = dayState.entrants.filter((e) => !e.isBot);
  const dailyStandings = dayState.joined
    ? humanEntrants
        .map((entrant) => {
          const stats = getCupParticipantTournamentStats(
            {
              champion: dayState.champion,
              groups: dayState.groups,
              playoffMatches: dayState.playoffMatches,
            },
            entrant.userId
          );
          return {
            rank: 1,
            userId: entrant.userId,
            username: entrant.username,
            avatarUrl: entrant.avatarUrl ?? null,
            countryCode: entrant.countryCode,
            rating: entrant.rating,
            stageLabel: stats.stageLabel,
            stageRank: stats.stageRank,
            wins: stats.wins,
            losses: stats.losses,
            bestSplitMs: stats.bestSplitMs,
            isChampion: dayState.champion?.userId === entrant.userId,
            isBot: false,
            isCurrentUser: entrant.userId === state.profile.userId,
          };
        })
        .sort((a, b) => {
          if (b.stageRank !== a.stageRank) return b.stageRank - a.stageRank;
          if (b.wins !== a.wins) return b.wins - a.wins;
          if (a.bestSplitMs !== null && b.bestSplitMs !== null) {
            return a.bestSplitMs - b.bestSplitMs;
          }
          if (a.bestSplitMs !== null) return -1;
          if (b.bestSplitMs !== null) return 1;
          return b.rating - a.rating;
        })
        .map((row, idx) => ({ ...row, rank: idx + 1 }))
    : [];

  return {
    dayKey,
    serverNow: nowMs,
    phase,
    phaseLabel,
    bracketSize,
    entrants: dayState.entrants,
    groups: dayState.groups,
    playoffMatches: dayState.playoffMatches,
    windows: getCupWindowSchedule(dayKey, bracketSize),
    joined: dayState.joined,
    canJoin: !dayState.joined && !dayState.champion,
    viewerActiveMatch,
    viewerEliminated,
    champion: dayState.champion,
    yesterdayChampion: null,
    grandFinalReadyToWatch: Boolean(gf && gf.status === 'finished'),
    grandFinalMatchId: gf?.status === 'finished' ? gf.matchId : null,
    source: 'local',
    humanEntrantCount: humanEntrants.length,
    defendingChampion:
      dayState.champion && !dayState.champion.isBot
        ? {
            userId: dayState.champion.userId,
            username: dayState.champion.username,
            avatarUrl: dayState.champion.avatarUrl ?? null,
            countryCode: dayState.champion.countryCode,
            bestSplitMs: dailyStandings[0]?.bestSplitMs ?? null,
          }
        : null,
    dailyStandings,
  };
}

function toCupSummary(cup: CupTournamentView): CupSummary {
  const windows = cup.windows;
  const firstWin = windows[0];
  const lastWin = windows[windows.length - 1];
  const finalMatch = cup.playoffMatches.find((m) => m.roundKind === 'final') ?? null;
  const topPodium: NonNullable<CupSummary['topPodium']> = [];
  const seenPodium = new Set<string>();
  const pushHumanPodium = (
    p: CupParticipant | null | undefined,
    placeLabel: string,
    displayValue: string
  ) => {
    // Bots must never appear on any Top 3 podium.
    if (!p || p.isBot || seenPodium.has(p.userId)) return;
    seenPodium.add(p.userId);
    topPodium.push({
      placeLabel,
      userId: p.userId,
      username: p.username,
      avatarUrl: p.avatarUrl,
      isBot: false,
      displayValue,
    });
  };
  if (cup.champion) {
    pushHumanPodium(cup.champion, '#1', 'Champion');
  }
  if (finalMatch?.winnerUserId && finalMatch.p1 && finalMatch.p2) {
    const runnerUp =
      finalMatch.winnerUserId === finalMatch.p1.userId ? finalMatch.p2 : finalMatch.p1;
    pushHumanPodium(runnerUp, '#2', 'Finalist');
  }
  for (const sf of cup.playoffMatches) {
    if (sf.roundKind !== 'semis' || !sf.winnerUserId || !sf.p1 || !sf.p2) continue;
    const semiLoser = sf.winnerUserId === sf.p1.userId ? sf.p2 : sf.p1;
    pushHumanPodium(semiLoser, '#3', 'Semifinalist');
  }
  return {
    dayKey: cup.dayKey,
    phase: cup.phase,
    phaseLabel: cup.phaseLabel,
    bracketSize: cup.bracketSize,
    entrantCount: cup.entrants.length,
    joined: cup.joined,
    canJoin: cup.canJoin,
    windowStartAt: firstWin?.startAt ?? Date.now(),
    windowEndAt: lastWin?.endAt ?? Date.now() + 86_400_000,
    champion: cup.champion,
    yesterdayChampion: cup.yesterdayChampion,
    grandFinalMatchId: cup.grandFinalMatchId,
    grandFinalReadyToWatch: cup.grandFinalReadyToWatch,
    viewerHasPlayableMatch: Boolean(cup.viewerActiveMatch),
    topPodium: topPodium.slice(0, 3),
  };
}

function advanceCupAfterUserMatch(
  state: LocalPersistedState,
  dayState: LocalCupDayState,
  finishedMatch: CupMatch
): void {
  const userId = state.profile.userId;
  const bestHumanMsToday = state.soloDailyByDay[dayState.dayKey]?.bestMs ?? null;

  for (const grp of dayState.groups) {
    const idx = grp.matches.findIndex((m) => m.matchId === finishedMatch.matchId);
    if (idx >= 0) {
      grp.matches[idx] = finishedMatch;
    }
    for (let pass = 0; pass < 3; pass++) {
      const updatedGroup = resolveGslGroupStep({
        group: grp,
        forceCloseForfeits: false,
        bestHumanMsToday,
        sittings: dayState.sittings,
      });
      Object.assign(grp, updatedGroup);
    }
  }

  const allGroupsDone =
    dayState.groups.length > 0 &&
    dayState.groups.every((g) => Boolean(g.firstSeedUserId && g.secondSeedUserId));

  if (allGroupsDone && dayState.playoffMatches.length === 0) {
    dayState.playoffMatches = createPlayoffScaffold(dayState.dayKey, dayState.bracketSize);
  }

  const pfIdx = dayState.playoffMatches.findIndex((m) => m.matchId === finishedMatch.matchId);
  if (pfIdx >= 0) {
    dayState.playoffMatches[pfIdx] = finishedMatch;
  }

  if (dayState.playoffMatches.length > 0) {
    let latestChampion = dayState.champion;
    for (let pass = 0; pass < 4; pass++) {
      const playoffStep = resolvePlayoffBracketStep({
        groups: dayState.groups,
        playoffMatches: dayState.playoffMatches,
        bracketSize: dayState.bracketSize,
        nowMs: Date.now(),
        bestHumanMsToday,
        sittings: dayState.sittings,
        // Never auto-forfeit unplayed human playoff matches in local bracket progression.
        forceCloseForfeits: false,
      });
      dayState.playoffMatches = playoffStep.playoffMatches;
      if (playoffStep.champion) {
        latestChampion = playoffStep.champion;
      }
    }
    if (latestChampion) {
      dayState.champion = latestChampion;
      if (!dayState.rewardGranted && latestChampion.userId === userId) {
        dayState.rewardGranted = true;
        state.profile.cupWins = (state.profile.cupWins ?? 0) + 1;
        state.profile.cupPodiums = (state.profile.cupPodiums ?? 0) + 1;
        state.profile.cupChampUntil = Date.now() + 24 * 60 * 60 * 1000;
      }
    }
  }
}

function buildBotMatchVsPlayer(params: {
  state: LocalPersistedState;
  dayKey: string;
  queueOrigin: QueueType | 'friend';
  mode: MatchState['mode'];
  unrankedBotFallback: boolean;
  sequenceMode: SequenceMode;
  seriesFormat: SeriesFormat;
  taunts?: FriendTauntConfig | undefined;
  away?: boolean | undefined;
}): MatchState {
  const { profile } = params.state;
  const preset = pickRivalForElo(profile.rating);
  const botId = `bot:${preset.id}:${Date.now().toString(36)}`;
  const botParticipant: QueueParticipant = {
    userId: botId,
    username: `${preset.name} [BOT]`,
    avatarUrl: null,
    rating: preset.elo,
    isBot: true,
    recentTimes: [preset.targetMs],
  };
  const selfParticipant: QueueParticipant = {
    userId: profile.userId,
    username: profile.username,
    avatarUrl: null,
    countryCode: profile.countryCode,
    rating: profile.rating,
    isBot: false,
    recentTimes: profile.recentTimes,
  };

  const matchId = makeUid('match');
  const rule = params.mode === 'duel-daily' ? getDailyMetadata(params.dayKey).duel : null;
  const round1Info = rule
    ? getDailyDuelRoundInfo(params.dayKey, rule.kind, matchId, 1)
    : {
        sequenceMode: params.sequenceMode,
        sequence: generateSequenceForKind(params.sequenceMode, {
          runs: 1,
          seed: `${matchId}:r1`,
        }),
        ruleLabel: undefined,
      };
  const seq = round1Info.sequence;
  const botSched1 = generateSmartBotRoundSchedule({
    roundNumber: 1,
    recentTimesMsPerLetter: toPerLetterTimes(profile.recentTimes, seq.length),
    letterCount: seq.length,
    sequenceMode: round1Info.sequenceMode,
    seed: `${matchId}:r1`,
  });
  const effectiveSeriesFormat = rule?.seriesFormat ?? params.seriesFormat;
  const handicapMsByUser = rule?.handicapEnabled
    ? computeEloHandicapMsByUser([selfParticipant, botParticipant])
    : undefined;

  const now = nowSyncedMs();
  const isAway = Boolean(params.away);
  const match: MatchState = {
    matchId,
    ruleId:
      rule?.ruleId ??
      (params.mode === 'ranked'
        ? 'duel:ranked'
        : effectiveSeriesFormat === 5 && params.sequenceMode === 'classic'
          ? 'duel:first-to-3'
          : `local:${params.mode}`),
    explainerClipId:
      rule?.explainerClipId ??
      (params.mode === 'ranked'
        ? 'explain_duel_ranked'
        : effectiveSeriesFormat === 5 && params.sequenceMode === 'classic'
          ? 'explain_duel_first_to_3'
          : 'explain_feature_invite'),
    dayKey: params.dayKey,
    postNumber: getDayNumber(params.dayKey),
    mode: params.mode,
    queueOrigin: params.queueOrigin,
    unrankedBotFallback: params.unrankedBotFallback,
    ...(rule?.kind ? { duelKind: rule.kind } : {}),
    sequenceMode: round1Info.sequenceMode,
    ...(rule?.mixedBo7 && round1Info.ruleLabel ? { nextRoundRuleLabel: round1Info.ruleLabel } : {}),
    seriesFormat: effectiveSeriesFormat,
    runs: rule?.runs ?? 1,
    letterCount: seq.length,
    roundLimitMs: rule?.roundLimitMs ?? GAME_CONFIG.rankedRoundLimitMs,
    ...(rule?.mirrored ? { mirrored: true, clickOnly: true } : {}),
    ...(rule?.clickOnly ? { clickOnly: true } : {}),
    ...(rule?.suddenDeath ? { suddenDeath: true } : {}),
    ...(rule?.handicapEnabled ? { handicapEnabled: true, handicapMsByUser } : {}),
    ...(rule?.tugOfWar ? { tugOfWar: true } : {}),
    ...(rule?.stealOnMistake ? { stealOnMistake: true } : {}),
    ...(rule?.pressureShrink ? { pressureShrink: true } : {}),
    ...(rule?.mixedBo7 ? { mixedBo7: true } : {}),
    taunts: params.taunts,
    status: 'ready-check',
    players: [selfParticipant, botParticipant],
    playerIds: [selfParticipant.userId, botParticipant.userId],
    readyBy: {
      [selfParticipant.userId]: false,
      [botParticipant.userId]: true,
    },
    ...(isAway
      ? {
          awayBy: { [selfParticipant.userId]: true },
          awayDeadlineAt: now + LIVE_MATCH_CONFIG.awayCancelMs,
        }
      : {}),
    readyDeadlineAt: now + (isAway ? LIVE_MATCH_CONFIG.awayCancelMs : LIVE_MATCH_CONFIG.readyTimeoutMs),
    scores: {
      [selfParticipant.userId]: 0,
      [botParticipant.userId]: 0,
    },
    currentRound: 1,
    roundStartAt: 0,
    roundSeed: `${matchId}:r1`,
    sequence: seq,
    submissions: {},
    roundHistory: [],
    winnerUserId: null,
    botSchedules: { 1: botSched1 },
    lastHeartbeatAt: { [selfParticipant.userId]: now },
    lastProgressAt: {},
    lastProgressIndex: { [selfParticipant.userId]: 0, [botParticipant.userId]: 0 },
    createdAt: now,
    updatedAt: now,
  };

  activeMatches.set(matchId, match);
  return match;
}

export const localStore = {
  async getInit(_postDataChallengeId?: string | null): Promise<InitPayload> {
    const state = loadPersistedState();
    const todayKey = getUtcDayKey();
    const daily = getDailyMetadata(todayKey);
    const cupView = buildCupTournamentView(state, todayKey);
    const boards = await buildBoardsMap(state, todayKey);
    const soloRec = state.soloDailyByDay[todayKey];
    const soloSpec = daily.solo;
    const twistSpec = getTwistForDay(todayKey);
    const boss = pickBossForDay(todayKey);
    const trollRec = state.trollByDay[todayKey];
    const twistRec = state.twistByDay[todayKey];
    const gremlinTargetMs = computeGremlinTargetMs(
      getDailyTrollPranks(todayKey),
      soloRec && soloRec.scoreUnit !== 'letters' ? [soloRec.bestMs] : [],
      todayKey
    );

    const ghostRuns: GhostRun[] = [];
    if (soloRec && soloRec.offsetsMs.length > 0) {
      ghostRuns.push({
        userId: state.profile.userId,
        username: state.profile.username,
        avatarUrl: null,
        totalMs: soloRec.bestMs,
        offsetsMs: soloRec.offsetsMs,
        ...(soloRec.scoreUnit === 'letters'
          ? { cursor: soloRec.bestCount ?? soloRec.bestMs }
          : {}),
        isOwnPb: true,
      });
    }
    const topGhosts = mergeLeaderboardWithStoredGhosts(
      ghostRuns,
      boards['today-solo'].rows,
      soloSpec.letterCount,
      {
        scoreUnit: soloSpec.countdownSprint ? 'letters' : 'ms',
        limitMs: soloSpec.limitMs ?? 10_000,
      }
    );

    const soloRank = boards['today-solo'].currentUserRow?.rank ?? null;
    const soloTotal = boards['today-solo'].totalPlayers;
    const soloStatus: SoloStatus = {
      completed: Boolean(soloRec),
      officialTimeMs: soloRec && soloRec.scoreUnit !== 'letters' ? soloRec.bestMs : null,
      scoreUnit: soloSpec.countdownSprint ? 'letters' : 'ms',
      officialLettersCount:
        soloSpec.countdownSprint && soloRec ? (soloRec.bestCount ?? soloRec.bestMs) : null,
      passed: soloRec ? true : null,
      unverified: false,
      rank: soloRank,
      totalPlayers: soloTotal,
      percentileFaster:
        soloRank !== null && soloTotal > 0 ? computePercentileFaster(soloRank, soloTotal) : null,
      sharedToday: Boolean(state.sharedByDay[todayKey]),
    };

    const duelStatus: DuelDailyStatus = {
      completed: Boolean(state.duelDailyWinsByDay[todayKey]),
      officialScore: state.duelDailyWinsByDay[todayKey] ? 1 : null,
      officialTimeMs: state.duelDailyByDay[todayKey]?.bestMs ?? null,
      streakCount: state.duelDailyWinsByDay[todayKey] ? 1 : 0,
      streakGamesPlayed: state.duelDailyWinsByDay[todayKey] ? 1 : 0,
      streakTimesMs: [],
      streakClean: true,
      rank: null,
      totalPlayers: 0,
      percentileFaster: null,
      sharedToday: Boolean(state.sharedByDay[todayKey]),
    };

    const twistStatus: TwistStatus = {
      completed: Boolean(twistRec),
      officialTimeMs: twistRec?.timeMs ?? null,
      beatBoss: Boolean(twistRec?.beatBoss),
      deadAtLetter: null,
      rank: twistRec ? 1 : null,
      totalPlayers: twistRec ? 1 : 0,
      beatenByCount: 0,
      twist: twistSpec,
      boss,
      bossTargetMs: computeTwistBossTargetMs(twistSpec, []),
    };

    const trollDiff = getTrollWeekdayDifficulty(todayKey);
    const trollVariant = getDailyTrollVariant(todayKey);
    const trollStatus: TrollStatus = {
      dayKey: todayKey,
      isKeyboardDay: isTrollKeyboardDay(todayKey),
      clickOnly: trollVariant.clickOnly,
      chaosVariant: trollVariant,
      difficultyLabel: trollDiff.label,
      limitMs: TROLL_LIMIT_MS,
      gremlinTargetMs,
      pranks: getDailyTrollPranks(todayKey),
      completed: Boolean(trollRec),
      officialTimeMs: trollRec?.timeMs ?? null,
      rank: trollRec ? 1 : null,
      totalPlayers: trollRec ? 1 : 0,
      beatGremlin: Boolean(trollRec?.beatGremlin),
      beatenByCount: 0,
      trollStreak: state.profile.trollStreak ?? 0,
      bestTrollStreak: state.profile.bestTrollStreak ?? 0,
    };

    const voiceState: VoiceSessionState = {
      announcerId: getDailyAnnouncerForDay(todayKey).id as DailyAnnouncerId,
      announcerName: getDailyAnnouncerForDay(todayKey).name,
      announcerArchetype: getDailyAnnouncerForDay(todayKey).archetype,
      welcomeSeen: state.voiceWelcomeSeen,
      seenExplainersToday: state.voiceExplainersByDay[todayKey] ?? {},
      seenFeatureExplainers: state.voiceFeatureExplainers,
    };

    const inviteCode = getWebInviteCode();
    const customChallenge = inviteCode
      ? Object.values(state.customChallenges).find(
          (c) => c.joinCode === normalizeChallengeJoinCode(inviteCode)
        )
      : undefined;

    return {
      loggedIn: true,
      serverNow: nowSyncedMs(),
      clientPlatform: detectClientPlatform(),
      postId: null,
      postDayKey: todayKey,
      todayKey,
      isPastDayPost: false,
      todayPostId: null,
      todayPostUrl: null,
      postNumber: daily.postNumber,
      racedTodayCount: soloRec ? 1 : 0,
      liveDuelsCount: 0,
      topGhosts,
      rankedStanding: updateProfileCountryStanding(state.profile),
      daily,
      postDaily: daily,
      profile: state.profile,
      soloStatus,
      duelStatus,
      twistStatus,
      trollStatus,
      cupSummary: toCupSummary(cupView),
      inviteRoomCode: inviteCode,
      postCustomChallengeId: customChallenge?.id ?? null,
      customChallenge: customChallenge
        ? buildCustomChallengeView({
            challenge: customChallenge,
            viewerUserId: state.profile.userId,
            remainingDailyQuota: getRemainingCustomQuota(state, todayKey),
            nowMs: Date.now(),
          })
        : null,
      postedResultToday: Boolean(state.sharedByDay[todayKey]),
      voiceState,
      activeMatch: pendingMatchId ? (activeMatches.get(pendingMatchId) ?? null) : null,
      activeCupSession: pendingCupMatchId ? (activeCupSessions.get(pendingCupMatchId) ?? null) : null,
      activeDojoSession: pendingDojoId ? (activeDojoSessions.get(pendingDojoId) ?? null) : null,
      boards,
    };
  },

  async updatePlayerName(rawName: string): Promise<{ profile: PlayerProfile }> {
    const state = loadPersistedState();
    const clean = sanitizeDisplayName(rawName, state.profile.username || 'Player');
    state.profile.username = clean;
    savePersistedState(state);
    return { profile: state.profile };
  },

  async getBoards(dayKey: string): Promise<Record<BoardTabId, LeaderboardResponse>> {
    const state = loadPersistedState();
    return buildBoardsMap(state, dayKey);
  },

  async getScopedBoard(params: {
    tab: BoardTabId;
    scope: RankingScope;
    dayKey: string;
    filter?: string | undefined;
  }): Promise<LeaderboardResponse & { scope: RankingScope; standing: RankedStanding }> {
    const state = loadPersistedState();
    const boards = await buildBoardsMap(state, params.dayKey);
    const board = boards[params.tab];
    return {
      ...board,
      scope: params.scope,
      standing: updateProfileCountryStanding(state.profile),
    };
  },

  async updateCountry(
    countryCode: string
  ): Promise<{ profile: PlayerProfile; standing: RankedStanding }> {
    const state = loadPersistedState();
    if (!isValidCountryCode(countryCode)) {
      throw new Error('Invalid country code.');
    }
    const now = Date.now();
    if (
      state.profile.countryChosen &&
      state.profile.countryUpdatedAt > 0 &&
      now - state.profile.countryUpdatedAt < COUNTRY_CONFIG.changeCooldownMs
    ) {
      throw new Error('Country flag cooldown is active.');
    }
    state.profile.countryCode = countryCode.toUpperCase();
    state.profile.countryChosen = true;
    state.profile.countryUpdatedAt = now;
    savePersistedState(state);
    return {
      profile: state.profile,
      standing: updateProfileCountryStanding(state.profile),
    };
  },

  rotateGuestUserId(): string {
    const state = loadPersistedState();
    const nextId = rotateCurrentPlayerId();
    state.profile.userId = nextId;
    savePersistedState(state);
    return nextId;
  },

  async startRace(body: RaceStartRequest): Promise<RaceStartResponse> {
    const state = loadPersistedState();
    const dayKey = body.dayKey ?? getUtcDayKey();
    const daily = getDailyMetadata(dayKey);
    const soloSpec = daily.solo;
    const isBeatChallenge = Boolean(body.isBeatChallenge);
    const isSprint = body.mode === 'sprint' || isBeatChallenge;
    const seq =
      Array.isArray(body.customSequence) && body.customSequence.length > 0
        ? [...body.customSequence]
        : isSprint
          ? generateSequenceForKind('classic', { runs: 1, seed: `${dayKey}:sprint` })
          : generateSequenceForRule(soloSpec.ruleId, { seed: dayKey });
    const limitMs = isSprint ? null : soloSpec.limitMs;
    const challengeName =
      body.challengeName?.trim() || (isSprint ? 'Solo Sprint' : soloSpec.name);
    const raceId = makeUid('race');

    const prevSolo = state.soloDailyByDay[dayKey];
    const ghosts: GhostRun[] = Array.isArray(body.ghosts) ? [...body.ghosts] : [];
    if (!isBeatChallenge && ghosts.length === 0) {
      if (isSprint && state.profile.sprintPbMs && state.profile.pbOffsetsMs) {
        ghosts.push({
          userId: state.profile.userId,
          username: `${state.profile.username} (PB)`,
          avatarUrl: null,
          totalMs: state.profile.sprintPbMs,
          offsetsMs: state.profile.pbOffsetsMs,
          isOwnPb: true,
        });
      } else if (!isSprint && prevSolo) {
        ghosts.push({
          userId: state.profile.userId,
          username: `${state.profile.username} (Best)`,
          avatarUrl: null,
          totalMs: prevSolo.bestMs,
          offsetsMs: prevSolo.offsetsMs,
          ...(prevSolo.scoreUnit === 'letters'
            ? { cursor: prevSolo.bestCount ?? prevSolo.bestMs }
            : {}),
          isOwnPb: true,
        });
      }
    }

    activeSoloRaces.set(raceId, {
      raceId,
      mode: body.mode,
      dayKey,
      ruleId: isSprint ? 'solo:classic-sprint' : soloSpec.ruleId,
      sequence: seq,
      limitMs,
      challengeName,
      clickOnly: !isSprint && Boolean(soloSpec.clickOnly || soloSpec.mirrored),
      mirrored: !isSprint && Boolean(soloSpec.mirrored),
      suddenDeath: !isSprint && Boolean(soloSpec.suddenDeath),
      countdownSprint: !isSprint && Boolean(soloSpec.countdownSprint),
      isBeatChallenge,
      ghosts,
      startedAt: null,
    });

    return {
      raceId,
      ruleId: isSprint ? 'solo:classic-sprint' : soloSpec.ruleId,
      explainerClipId: isSprint ? 'explain_solo_classic_sprint' : soloSpec.explainerClipId,
      mode: body.mode,
      dayKey,
      sequence: seq,
      serverStartAt: null,
      limitMs,
      runs: isSprint ? 1 : soloSpec.runs,
      isPractice: isBeatChallenge || (!isSprint && Boolean(state.soloDailyByDay[dayKey])),
      challengeName,
      soloKind: isSprint ? 'classic-sprint' : soloSpec.kind,
      clickOnly: !isSprint ? Boolean(soloSpec.clickOnly || soloSpec.mirrored) : false,
      mirrored: !isSprint ? Boolean(soloSpec.mirrored) : false,
      suddenDeath: !isSprint ? soloSpec.suddenDeath : false,
      blindAfterIndex: !isSprint ? soloSpec.blindAfterIndex : null,
      requireShift: !isSprint ? soloSpec.requireShift : false,
      typoTaxMs: !isSprint ? soloSpec.typoTaxMs : undefined,
      memoryFlashMs: !isSprint ? soloSpec.memoryFlashMs : undefined,
      countdownSprint: !isSprint ? soloSpec.countdownSprint : false,
      postNumber: daily.postNumber,
      ghosts,
      pbOffsetsMs: isBeatChallenge
        ? null
        : isSprint
          ? state.profile.pbOffsetsMs
          : (prevSolo?.offsetsMs ?? null),
    };
  },

  async triggerRaceGo(raceId: string): Promise<{ serverStartAt: number }> {
    const race = activeSoloRaces.get(raceId);
    const startAt = nowSyncedMs() + LIVE_MATCH_CONFIG.countdownMs;
    if (race && race.startedAt === null) {
      race.startedAt = startAt;
    }
    return { serverStartAt: startAt };
  },

  getActiveSoloRaceMeta(raceId: string): {
    sequence: string[];
    clickOnly: boolean;
    isBeatChallenge?: boolean | undefined;
    mistakeStunMs?: number | undefined;
    typoTaxMs?: number | undefined;
  } | null {
    const race = activeSoloRaces.get(raceId);
    if (!race) return null;
    const rule = getRuleById(race.ruleId);
    return {
      sequence: [...race.sequence],
      clickOnly: Boolean(race.clickOnly || race.mirrored),
      ...(race.isBeatChallenge ? { isBeatChallenge: true } : {}),
      ...(rule?.typoTaxMs !== undefined ? { mistakeStunMs: 0, typoTaxMs: rule.typoTaxMs } : {}),
    };
  },

  async finishSoloRace(body: SoloFinishRequest): Promise<SoloFinishResponse> {
    if (consumedLocalFinishRaceIds.has(body.raceId)) {
      throw new Error('Invalid, expired, or already-used raceId.');
    }
    if (inflightFinishRaces.has(body.raceId)) {
      throw new Error('Submission already in progress. Please wait.');
    }
    inflightFinishRaces.add(body.raceId);
    try {
    const state = loadPersistedState();
    const race = activeSoloRaces.get(body.raceId);
    const dayKey = race?.dayKey ?? getUtcDayKey();
    const sequence =
      race?.sequence ?? generateSequenceForKind('classic', { runs: 1, seed: 'fallback' });
    const rule = race ? getRuleById(race.ruleId) : undefined;
    const isCountdownSprint = Boolean(race?.countdownSprint || rule?.countdownSprint);
    const validation = evaluateRunKeyLog({
      expectedLength: sequence.length,
      keyLog: body.keyLog,
      clickOnly: Boolean(race?.clickOnly || race?.mirrored),
      inputMode: body.inputMode,
      suddenDeath: race?.suddenDeath ?? false,
      countdownSprint: isCountdownSprint,
      limitMs: race?.limitMs ?? null,
      falseStarted: body.falseStarted,
      timedOut: Boolean(body.timedOut),
      startedAtMs: race?.startedAt ?? null,
      nowMs: nowSyncedMs(),
      mistakeStunMs: rule?.typoTaxMs !== undefined ? 0 : undefined,
      inputIntegrity: body.inputIntegrity,
    });

    const mistakeCount = body.keyLog.filter((e) => !e[2]).length;
    const typoTaxPenaltyMs =
      rule?.typoTaxMs && rule.typoTaxMs > 0 ? mistakeCount * rule.typoTaxMs : 0;
    const effectiveTimeMs =
      validation.timeMs !== null ? validation.timeMs + typoTaxPenaltyMs : null;
    const completed = isCountdownSprint
      ? validation.accepted && validation.reachedIndex >= 1
      : validation.completed;
    const overLimit = Boolean(
      !isCountdownSprint &&
        validation.accepted &&
        completed &&
        race?.limitMs !== null &&
        race?.limitMs !== undefined &&
        effectiveTimeMs !== null &&
        effectiveTimeMs > race.limitMs
    );
    const passed = isCountdownSprint
      ? validation.accepted && validation.reachedIndex >= 1
      : validation.accepted && completed && !overLimit;
    const lettersCount = isCountdownSprint ? validation.reachedIndex : null;
    const timeMs = passed
      ? isCountdownSprint
        ? (race?.limitMs ?? effectiveTimeMs ?? 10_000)
        : effectiveTimeMs
      : null;
    const isBeatChallenge = Boolean(race?.isBeatChallenge);
    const isPractice = Boolean(body.practiceGuideUsed) || isBeatChallenge;

    let isNewPb = false;
    let improvedToday = false;
    if (passed && !isPractice && !validation.flaggedUnverified) {
      const offsets = extractOffsetsFromKeyLog(body.keyLog);
      accumulateLetterStats(state.profile, sequence, body.keyLog);

      if (isCountdownSprint && lettersCount !== null) {
        const existing = state.soloDailyByDay[dayKey];
        const prevCount = existing?.bestCount ?? (existing?.scoreUnit === 'letters' ? existing.bestMs : 0);
        if (!existing || lettersCount > prevCount) {
          state.soloDailyByDay[dayKey] = {
            bestMs: race?.limitMs ?? 10_000,
            bestCount: lettersCount,
            scoreUnit: 'letters',
            offsetsMs: offsets,
            updatedAt: Date.now(),
          };
          improvedToday = true;
          isNewPb = !existing || lettersCount > prevCount;
        }
        const soloSpec = getDailyMetadata(dayKey).solo;
        recordModePb(
          state.profile,
          `solo:${race?.ruleId ?? soloSpec.ruleId}`,
          `Solo · ${race?.challengeName ?? soloSpec.name}`,
          lettersCount,
          dayKey,
          'letters'
        );
        advanceDailyStreakWithFreeze(state.profile, dayKey);
        awardDailyGrandSlam(state, dayKey);
        recordRecentMatch(state.profile, {
          id: body.raceId,
          mode: 'Daily Solo',
          ruleName: race?.challengeName,
          result: 'done',
          timeMs: lettersCount,
          scoreUnit: 'letters',
          lettersCount,
          dayKey,
          atMs: Date.now(),
        });
        savePersistedState(state);
      } else if (timeMs !== null) {
        const scaledRecentMs =
          sequence.length === GAME_CONFIG.alphabetLength
            ? timeMs
            : Math.round((timeMs * GAME_CONFIG.alphabetLength) / Math.max(1, sequence.length));
        state.profile.recentTimes = [...state.profile.recentTimes.slice(-9), scaledRecentMs];

        if (body.mode === 'sprint') {
          if (state.profile.sprintPbMs === null || timeMs < state.profile.sprintPbMs) {
            state.profile.sprintPbMs = timeMs;
            state.profile.pbOffsetsMs = offsets;
            isNewPb = true;
          }
          recordModePb(state.profile, 'sprint:classic', 'Sprint · Classic A→Z', timeMs, dayKey);
        } else {
          const existing = state.soloDailyByDay[dayKey];
          if (!existing || timeMs < existing.bestMs) {
            state.soloDailyByDay[dayKey] = {
              bestMs: timeMs,
              offsetsMs: offsets,
              updatedAt: Date.now(),
            };
            improvedToday = true;
            isNewPb = !existing || timeMs < existing.bestMs;
          }
          const soloSpec = getDailyMetadata(dayKey).solo;
          recordModePb(
            state.profile,
            `solo:${race?.ruleId ?? soloSpec.ruleId}`,
            `Solo · ${race?.challengeName ?? soloSpec.name}`,
            timeMs,
            dayKey
          );
          const sprintCandidateMs =
            sequence.length === GAME_CONFIG.alphabetLength
              ? timeMs
              : Math.round((timeMs * GAME_CONFIG.alphabetLength) / Math.max(1, sequence.length));
          if (
            sprintCandidateMs >= ANTI_CHEAT_CONFIG.minValid26Ms &&
            (state.profile.sprintPbMs === null || sprintCandidateMs < state.profile.sprintPbMs)
          ) {
            state.profile.sprintPbMs = sprintCandidateMs;
            if (sequence.length === GAME_CONFIG.alphabetLength) {
              state.profile.pbOffsetsMs = offsets;
            }
          }
          advanceDailyStreakWithFreeze(state.profile, dayKey);
          awardDailyGrandSlam(state, dayKey);
        }

        recordRecentMatch(state.profile, {
          id: body.raceId,
          mode: body.mode === 'sprint' ? 'Sprint' : 'Daily Solo',
          ruleName: race?.challengeName,
          result: 'done',
          timeMs,
          dayKey,
          atMs: Date.now(),
        });

        if (race?.ruleId) {
          const prevRulePb = state.pbGhostsByRule[race.ruleId];
          if (!prevRulePb || timeMs < prevRulePb.timeMs) {
            state.pbGhostsByRule[race.ruleId] = {
              userId: state.profile.userId,
              username: state.profile.username,
              avatarUrl: null,
              ruleId: race.ruleId,
              timeMs,
              offsetsMs: offsets,
              updatedAt: Date.now(),
            };
          }
        }
        savePersistedState(state);
      }
    }

    const boards = await buildBoardsMap(state, dayKey);
    const targetBoard = body.mode === 'sprint' ? boards.sprint : boards['today-solo'];
    const raceGhosts = race?.ghosts ?? [];
    const ghostOutcome = isCountdownSprint
      ? computeCountdownSprintGhostsOutcome(validation.reachedIndex, passed, raceGhosts)
      : countBeatenGhosts(timeMs, passed, raceGhosts);
    if (validation.accepted) {
      activeSoloRaces.delete(body.raceId);
      consumedLocalFinishRaceIds.add(body.raceId);
    }

    return {
      accepted: validation.accepted,
      reason: validation.reason,
      unverified: !validation.accepted || validation.flaggedUnverified,
      timeMs,
      rawTimeMs: !isCountdownSprint ? effectiveTimeMs : null,
      overLimit,
      countdownSprint: isCountdownSprint,
      scoreUnit: isCountdownSprint ? 'letters' : 'ms',
      ...(lettersCount !== null ? { lettersCount } : {}),
      completed,
      passed,
      limitMs: race?.limitMs ?? null,
      reachedIndex: validation.reachedIndex,
      totalLetters: sequence.length,
      accuracyPct: validation.accuracyPct,
      isOfficialFirstFinish: !isPractice && passed,
      isPractice,
      isNewPb,
      rank: targetBoard.currentUserRow?.rank ?? null,
      totalPlayers: targetBoard.totalPlayers,
      percentileFaster:
        passed && targetBoard.currentUserRow?.rank
          ? computePercentileFaster(targetBoard.currentUserRow.rank, targetBoard.totalPlayers)
          : passed
            ? 100
            : null,
      streak: state.profile.streak,
      bestStreak: state.profile.bestStreak,
      ghostsBeaten: ghostOutcome.beaten,
      ghostsTotal: ghostOutcome.total,
      improvedToday,
      officialBestTimeMs:
        body.mode === 'sprint'
          ? state.profile.sprintPbMs
          : isCountdownSprint
            ? null
            : (state.soloDailyByDay[dayKey]?.bestMs ?? null),
      officialBestCount: isCountdownSprint
        ? (state.soloDailyByDay[dayKey]?.bestCount ?? null)
        : null,
      updatedBoard: targetBoard,
      canShare: true,
      sharedToday: Boolean(state.sharedByDay[dayKey]),
      profile: state.profile,
    };
    } finally {
      inflightFinishRaces.delete(body.raceId);
    }
  },

  async joinQueue(
    queue: QueueType,
    opts?: { away?: boolean | undefined }
  ): Promise<QueueStatusResponse> {
    const now = Date.now();
    const preservedJoinedAt = queueState.queue === queue ? queueState.joinedAt : now;
    queueState = {
      queue,
      joinedAt: preservedJoinedAt,
      away: Boolean(opts?.away),
    };
    const waitedMs = Math.max(0, now - preservedJoinedAt);
    const status = queue !== 'duel-daily' && waitedMs >= 4500 ? 'bot-available' : 'queued';
    return { status, queue, waitedMs };
  },

  async getQueueStatus(opts?: { away?: boolean | undefined }): Promise<QueueStatusResponse> {
    if (!queueState.queue) {
      return { status: 'idle', queue: null, waitedMs: 0 };
    }
    if (typeof opts?.away === 'boolean') {
      queueState.away = opts.away;
    }
    const waitedMs = Date.now() - queueState.joinedAt;
    if (waitedMs >= MATCHMAKING_CONFIG.botFallbackWaitMs) {
      const state = loadPersistedState();
      const dayKey = getUtcDayKey();
      const queue = queueState.queue;
      const match = buildBotMatchVsPlayer({
        state,
        dayKey,
        queueOrigin: queue,
        mode: queue === 'duel-daily' ? 'duel-daily' : 'ranked',
        unrankedBotFallback: queue === 'ranked' && state.profile.rating >= ELO_CONFIG.botCutoffElo,
        sequenceMode: 'classic',
        seriesFormat: 3,
        away: queueState.away,
      });
      queueState = { queue: null, joinedAt: 0, away: false };
      pendingMatchId = match.matchId;
      return {
        status: 'matched',
        queue: match.queueOrigin === 'friend' ? null : match.queueOrigin,
        waitedMs,
        match,
      };
    }
    return {
      status: queueState.queue !== 'duel-daily' && waitedMs >= 4500 ? 'bot-available' : 'queued',
      queue: queueState.queue,
      waitedMs,
    };
  },

  async acceptBotMatch(): Promise<{ match: MatchState }> {
    const state = loadPersistedState();
    const dayKey = getUtcDayKey();
    const queue = queueState.queue ?? 'ranked';
    queueState = { queue: null, joinedAt: 0, away: false };
    const match = buildBotMatchVsPlayer({
      state,
      dayKey,
      queueOrigin: queue,
      mode: queue === 'duel-daily' ? 'duel-daily' : 'ranked',
      unrankedBotFallback: queue === 'ranked' && state.profile.rating >= ELO_CONFIG.botCutoffElo,
      sequenceMode: 'classic',
      seriesFormat: 3,
      away: false,
    });
    pendingMatchId = match.matchId;
    return { match };
  },

  async leaveQueue(): Promise<{ ok: boolean }> {
    queueState = { queue: null, joinedAt: 0, away: false };
    return { ok: true };
  },

  async createRoom(body: FriendRoomCreateRequest): Promise<FriendRoom> {
    const state = loadPersistedState();
    const code = generateChallengeJoinCode();
    const room: FriendRoom = {
      code,
      host: {
        userId: state.profile.userId,
        username: state.profile.username,
        avatarUrl: null,
        countryCode: state.profile.countryCode,
        rating: state.profile.rating,
        isBot: false,
      },
      sequenceMode: body.sequenceMode,
      seriesFormat: body.seriesFormat,
      matchId: null,
      createdAt: Date.now(),
      taunts: body.taunts,
    };
    localFriendRooms.set(code, room);
    const storedRooms = { ...(state.friendRooms ?? {}), [code]: room };
    const prunedKeys = Object.keys(storedRooms).slice(-20);
    const nextFriendRooms: Record<string, FriendRoom> = {};
    for (const k of prunedKeys) {
      if (storedRooms[k]) nextFriendRooms[k] = storedRooms[k]!;
    }
    state.friendRooms = nextFriendRooms;
    savePersistedState(state);
    return room;
  },

  async getRoomStatus(
    code: string
  ): Promise<{ room: FriendRoom | null; match: MatchState | null }> {
    const clean = normalizeChallengeJoinCode(code);
    const persistedRoom = loadPersistedState().friendRooms?.[clean] ?? null;
    const room = localFriendRooms.get(clean) ?? persistedRoom;
    const match = room?.matchId ? (activeMatches.get(room.matchId) ?? null) : null;
    return { room, match: match ? cloneMatchSnapshot(match) : null };
  },

  async joinRoom(code: string): Promise<{ match: MatchState }> {
    const clean = normalizeChallengeJoinCode(code);
    const state = loadPersistedState();
    const room = localFriendRooms.get(clean) ?? state.friendRooms?.[clean];
    if (!room) {
      throw new Error(
        `Room ${clean || '(empty)'} is offline. Online Friend Duel sync is enabled once the multiplayer server connects.`
      );
    }
    const match = buildBotMatchVsPlayer({
      state,
      dayKey: getUtcDayKey(),
      queueOrigin: 'friend',
      mode: 'friend',
      unrankedBotFallback: true,
      sequenceMode: room.sequenceMode,
      seriesFormat: room.seriesFormat,
      taunts: room.taunts,
    });
    room.matchId = match.matchId;
    return { match: cloneMatchSnapshot(match) };
  },

  async getMatchState(matchId: string): Promise<{ match: MatchState; serverNow: number }> {
    const match = activeMatches.get(matchId);
    if (!match) throw new Error('Match session expired.');
    const now = nowSyncedMs();
    if (match.status === 'ready-check' || match.status === 'round-over' || match.status === 'countdown') {
      const next = advanceReadyAndCountdownState({
        state: {
          status: match.status,
          playerIds: match.playerIds,
          readyBy: match.readyBy,
          awayBy: match.awayBy,
          awayDeadlineAt: match.awayDeadlineAt,
          botReadyAtByUser: match.botReadyAt,
          readyDeadlineAt: match.readyDeadlineAt,
          roundStartAt: match.roundStartAt,
        },
        nowMs: now,
        countdownMs: match.players.some((p) => p.isBot)
          ? LIVE_MATCH_CONFIG.countdownMs
          : LIVE_MATCH_CONFIG.readyCountdownMs,
      });
      if (next.status !== match.status || next.readyBy !== match.readyBy || next.roundStartAt !== match.roundStartAt) {
        match.status = next.status;
        match.readyBy = next.readyBy;
        match.roundStartAt = next.roundStartAt;
        if (next.status === 'cancelled') {
          match.winnerUserId = null;
          match.reason = next.cancelReason ?? 'away-timeout';
          pendingMatchId = null;
        }
        match.updatedAt = now;
      }
    }
    return { match: cloneMatchSnapshot(match), serverNow: now };
  },

  async sendProgress(matchId: string, index: number): Promise<{ ok: boolean }> {
    const match = activeMatches.get(matchId);
    if (match) {
      const uid = resolveCurrentPlayerId();
      match.lastProgressIndex[uid] = Math.max(match.lastProgressIndex[uid] ?? 0, index);
      match.lastProgressAt[uid] = Date.now();
    }
    return { ok: true };
  },

  async sendHeartbeat(matchId: string): Promise<{ match: MatchState; serverNow: number }> {
    const { match, serverNow } = await localStore.getMatchState(matchId);
    const liveMatchRef = activeMatches.get(matchId);
    const uid = resolveCurrentPlayerId();
    if (liveMatchRef) {
      liveMatchRef.lastHeartbeatAt[uid] = serverNow;
      return { match: cloneMatchSnapshot(liveMatchRef), serverNow };
    }
    match.lastHeartbeatAt[uid] = serverNow;
    return { match, serverNow };
  },

  async finishMatchRound(body: {
    matchId: string;
    round: number;
    keyLog: KeyLogEntry[];
    mistakes?: number;
    falseStarted: boolean;
    timedOut?: boolean;
    inputMode?: 'keyboard' | 'pointer' | 'mixed';
    inputIntegrity?: InputIntegrityTelemetry | undefined;
  }): Promise<{ match: MatchState; serverNow: number }> {
    const state = loadPersistedState();
    const match = activeMatches.get(body.matchId);
    if (!match) throw new Error('Match session expired.');

    const selfId = state.profile.userId;
    const opp = match.players[1]!;
    const botSchedule: BotRoundSchedule =
      match.botSchedules?.[body.round] ??
      generateSmartBotRoundSchedule({
        roundNumber: body.round,
        recentTimesMsPerLetter: toPerLetterTimes(state.profile.recentTimes, match.sequence.length),
        letterCount: match.sequence.length,
        sequenceMode: match.sequenceMode,
        seed: `${match.matchId}:r${body.round}`,
      });

    const val = evaluateRunKeyLog({
      expectedLength: match.sequence.length,
      keyLog: body.keyLog,
      clickOnly: Boolean(match.clickOnly || match.mirrored),
      inputMode: body.inputMode,
      suddenDeath: Boolean(match.suddenDeath),
      falseStarted: body.falseStarted,
      timedOut: Boolean(body.timedOut),
      startedAtMs: match.roundStartAt,
      nowMs: nowSyncedMs(),
      inputIntegrity: body.inputIntegrity,
    });

    const selfSub: RoundSubmission = {
      userId: selfId,
      finished: true,
      validTimeMs: val.accepted && val.completed && !val.flaggedUnverified ? val.timeMs : null,
      cursor: val.flaggedUnverified ? 0 : val.reachedIndex,
      mistakes: body.mistakes ?? body.keyLog.filter((k) => !k[2]).length,
      accuracyPct: val.accuracyPct,
      forfeited: false,
      unverified: !val.accepted || val.flaggedUnverified,
      submittedAtMs: Date.now(),
    };
    const oppSub: RoundSubmission = {
      userId: opp.userId,
      finished: true,
      validTimeMs: botSchedule.totalMs,
      cursor: match.sequence.length,
      mistakes: botSchedule.mistakes,
      accuracyPct: botSchedule.accuracyPct,
      forfeited: false,
      unverified: false,
      submittedAtMs: Date.now(),
    };

    const resolution = resolveRoundOutcome(selfSub, oppSub, {
      sequenceLength: match.sequence.length,
      stealOnMistake: Boolean(match.stealOnMistake),
      handicapMsByUser: match.handicapMsByUser,
    });
    const effSelfMs = resolution.effectiveTimeMsByUser?.[selfId];
    const effOppMs = resolution.effectiveTimeMsByUser?.[opp.userId];
    const enrichedSelfSub: RoundSubmission = {
      ...selfSub,
      ...(typeof effSelfMs === 'number' ? { effectiveTimeMs: effSelfMs } : {}),
      ...(resolution.stolenLettersByUser?.[selfId] !== undefined
        ? { stolenLetters: resolution.stolenLettersByUser[selfId] }
        : {}),
    };
    const enrichedOppSub: RoundSubmission = {
      ...oppSub,
      ...(typeof effOppMs === 'number' ? { effectiveTimeMs: effOppMs } : {}),
      ...(resolution.stolenLettersByUser?.[opp.userId] !== undefined
        ? { stolenLetters: resolution.stolenLettersByUser[opp.userId] }
        : {}),
    };

    match.submissions = { [selfId]: enrichedSelfSub, [opp.userId]: enrichedOppSub };
    if (resolution.winnerUserId) {
      match.scores[resolution.winnerUserId] = (match.scores[resolution.winnerUserId] ?? 0) + 1;
    }
    const summary: MatchRoundSummary = {
      roundNumber: body.round,
      winnerUserId: resolution.winnerUserId,
      replayed: resolution.replayed,
      sequenceMode: match.sequenceMode,
      ...(match.nextRoundRuleLabel ? { roundRuleLabel: match.nextRoundRuleLabel } : {}),
      letterCount: match.sequence.length,
      players: { ...match.submissions },
    };
    match.roundHistory = [...match.roundHistory, summary];

    const neededWins = Math.ceil(match.seriesFormat / 2);
    const myWins = match.scores[selfId] ?? 0;
    const oppWins = match.scores[opp.userId] ?? 0;
    const hitTieCap = resolution.replayed && match.roundHistory.length >= match.seriesFormat + 2;

    if (
      myWins >= neededWins ||
      oppWins >= neededWins ||
      (!resolution.replayed && body.round >= match.seriesFormat) ||
      hitTieCap
    ) {
      match.status = 'finished';
      match.winnerUserId = myWins >= oppWins ? selfId : opp.userId;
      pendingMatchId = null;

      if (match.mode === 'duel-daily') {
        const seriesScore = computeDuelSeriesLeaderboardScore({
          roundHistory: match.roundHistory,
          userId: selfId,
          seriesFormat: match.seriesFormat,
          winnerUserId: match.winnerUserId,
        });
        const selfTimes = match.roundHistory
          .map((rh) => rh.players[selfId]?.validTimeMs)
          .filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0);
        const bestSingleMs = selfTimes.length > 0 ? Math.min(...selfTimes) : null;
        const leaderboardTimeMs = seriesScore.combinedTimeMs;
        if (bestSingleMs !== null) {
          state.profile.recentTimes = [...state.profile.recentTimes.slice(-9), bestSingleMs];
        }
        if (leaderboardTimeMs !== null) {
          recordModePb(
            state.profile,
            `duel:${match.sequenceMode}`,
            `1v1 · ${match.sequenceMode}`,
            leaderboardTimeMs,
            match.dayKey
          );
        }
        advanceDailyStreakWithFreeze(state.profile, match.dayKey);
        if (match.winnerUserId === selfId) {
          state.duelDailyWinsByDay[match.dayKey] = true;
          recordLocalHumanWin(state, match.dayKey);
          awardDailyGrandSlam(state, match.dayKey);
          if (leaderboardTimeMs !== null) {
            const prevDuel = state.duelDailyByDay[match.dayKey];
            if (!prevDuel || leaderboardTimeMs < prevDuel.bestMs) {
              state.duelDailyByDay[match.dayKey] = {
                bestMs: leaderboardTimeMs,
                updatedAt: Date.now(),
              };
            }
          }
        }
        recordRecentMatch(state.profile, {
          id: match.matchId,
          mode: 'Daily 1v1',
          result: match.winnerUserId === selfId ? 'win' : 'loss',
          timeMs: leaderboardTimeMs ?? bestSingleMs,
          opponent: opp.username,
          dayKey: match.dayKey,
          atMs: Date.now(),
        });
      }
      if (match.mode === 'ranked' && !match.unrankedBotFallback) {
        const selfWonMatch = match.winnerUserId === selfId;
        const beforeRating = state.profile.rating;
        const eloCalc = calculateRankedEloOutcome({
          playerElo: beforeRating,
          opponentElo: opp.rating,
          won: selfWonMatch,
          matchesPlayed: state.profile.rankedWins + state.profile.rankedLosses,
          isSweepWin: selfWonMatch && oppWins === 0,
          currentWinStreak: state.profile.rankedWinStreak,
          isBot: opp.isBot,
        });
        const afterRating = Math.max(100, eloCalc.afterElo);
        const eloDelta = afterRating - beforeRating;
        state.profile.rating = afterRating;
        recordEloProgress(state.profile, match.dayKey, eloDelta, afterRating);
        const selfTimes = match.roundHistory
          .map((rh) => rh.players[selfId]?.validTimeMs)
          .filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0);
        const bestSelfTimeMs = selfTimes.length > 0 ? Math.min(...selfTimes) : null;
        if (selfWonMatch) {
          state.profile.rankedWins += 1;
          state.profile.rankedWinStreak += 1;
          state.profile.bestWinStreak = Math.max(
            state.profile.bestWinStreak ?? 0,
            state.profile.rankedWinStreak
          );
          recordLocalHumanWin(state, match.dayKey);
        } else {
          state.profile.rankedLosses += 1;
          state.profile.rankedWinStreak = 0;
        }
        state.profile.lastRankedAt = Date.now();
        recordRecentMatch(state.profile, {
          id: match.matchId,
          mode: 'Ranked 1v1',
          result: selfWonMatch ? 'win' : 'loss',
          timeMs: bestSelfTimeMs,
          opponent: opp.username,
          eloDelta,
          dayKey: match.dayKey,
          atMs: Date.now(),
        });
      }
      savePersistedState(state);
    } else {
      const now = Date.now();
      match.status = 'round-over';
      const nextRound = resolution.replayed ? body.round : body.round + 1;
      match.currentRound = nextRound;
      match.roundSeed = `${match.matchId}:r${nextRound}${resolution.replayed ? `:t${match.roundHistory.length}` : ''}`;
      match.submissions = {};
      match.lastProgressIndex = { [selfId]: 0, [opp.userId]: 0 };
      const nextSpec =
        match.mode === 'duel-daily' && match.duelKind
          ? getDailyDuelRoundInfo(match.dayKey, match.duelKind, match.matchId, nextRound)
          : {
              sequenceMode: match.sequenceMode,
              sequence: generateSequenceForKind(match.sequenceMode, {
                runs: match.runs,
                seed: match.roundSeed,
              }),
              ruleLabel: undefined,
            };
      match.sequence = nextSpec.sequence;
      match.sequenceMode = nextSpec.sequenceMode;
      match.nextRoundRuleLabel = nextSpec.ruleLabel;
      match.letterCount = nextSpec.sequence.length;
      const nextBotSched = generateSmartBotRoundSchedule({
        roundNumber: nextRound,
        recentTimesMsPerLetter: toPerLetterTimes(state.profile.recentTimes, nextSpec.sequence.length),
        letterCount: nextSpec.sequence.length,
        sequenceMode: nextSpec.sequenceMode,
        seed: match.roundSeed,
      });
      match.botSchedules = { ...(match.botSchedules ?? {}), [match.currentRound]: nextBotSched };
      match.readyBy = {
        [selfId]: false,
        [opp.userId]: false,
      };
      match.botReadyAt = opp.isBot ? { [opp.userId]: now + pickBotReadyDelayMs() } : undefined;
      match.readyDeadlineAt = now + LIVE_MATCH_CONFIG.interRoundBreakMs;
      match.roundStartAt = 0;
    }

    match.updatedAt = nowSyncedMs();
    return { match: cloneMatchSnapshot(match), serverNow: nowSyncedMs() };
  },

  async forfeitMatch(matchId: string): Promise<{ match: MatchState }> {
    const match = activeMatches.get(matchId);
    if (!match) throw new Error('Match session expired.');
    const selfId = resolveCurrentPlayerId();
    const oppId = match.playerIds.find((id) => id !== selfId) ?? match.players[1]!.userId;
    match.status = 'finished';
    match.winnerUserId = oppId;
    match.reason = 'Forfeited';
    pendingMatchId = null;
    return { match: cloneMatchSnapshot(match) };
  },

  async readyMatch(matchId: string): Promise<{ match: MatchState; serverNow: number }> {
    const match = activeMatches.get(matchId);
    if (!match) throw new Error('Match session expired.');
    const now = nowSyncedMs();
    const selfId = resolveCurrentPlayerId();
    const next = markPlayerReadyInState({
      state: {
        status: match.status,
        playerIds: match.playerIds,
        readyBy: match.readyBy,
        awayBy: match.awayBy,
        awayDeadlineAt: match.awayDeadlineAt,
        botReadyAtByUser: match.botReadyAt,
        readyDeadlineAt: match.readyDeadlineAt,
        roundStartAt: match.roundStartAt,
      },
      userId: selfId,
      nowMs: now,
      countdownMs: match.players.some((p) => p.isBot)
        ? LIVE_MATCH_CONFIG.countdownMs
        : LIVE_MATCH_CONFIG.readyCountdownMs,
    });
    match.status = next.status;
    match.readyBy = next.readyBy;
    match.awayBy = next.awayBy;
    match.awayDeadlineAt = next.awayDeadlineAt;
    match.roundStartAt = next.roundStartAt;
    if (next.status === 'cancelled') {
      match.winnerUserId = null;
      match.reason = next.cancelReason ?? 'ready-timeout';
      pendingMatchId = null;
    }
    match.updatedAt = now;
    return { match: cloneMatchSnapshot(match), serverNow: now };
  },

  async setMatchPresence(
    matchId: string,
    hidden: boolean
  ): Promise<{ match: MatchState; serverNow: number }> {
    const match = activeMatches.get(matchId);
    if (!match) throw new Error('Match session expired.');
    const now = nowSyncedMs();
    const selfId = resolveCurrentPlayerId();
    const next = markPlayerPresenceInState({
      state: {
        status: match.status,
        playerIds: match.playerIds,
        readyBy: match.readyBy,
        awayBy: match.awayBy,
        awayDeadlineAt: match.awayDeadlineAt,
        botReadyAtByUser: match.botReadyAt,
        readyDeadlineAt: match.readyDeadlineAt,
        roundStartAt: match.roundStartAt,
      },
      userId: selfId,
      hidden,
      botUserIds: match.players.filter((p) => p.isBot).map((p) => p.userId),
      nowMs: now,
      countdownMs: match.players.some((p) => p.isBot)
        ? LIVE_MATCH_CONFIG.countdownMs
        : LIVE_MATCH_CONFIG.readyCountdownMs,
    });
    match.status = next.status;
    match.readyBy = next.readyBy;
    match.awayBy = next.awayBy;
    match.awayDeadlineAt = next.awayDeadlineAt;
    match.readyDeadlineAt = next.readyDeadlineAt;
    match.roundStartAt = next.roundStartAt;
    match.updatedAt = now;
    return { match: cloneMatchSnapshot(match), serverNow: now };
  },

  async sendEmote(_matchId: string, _emote: MatchEmote): Promise<{ ok: boolean }> {
    return { ok: true };
  },

  async requestRematch(
    matchId: string
  ): Promise<{ match: MatchState; rematchMatch: MatchState; rematchStarted: boolean }> {
    const oldMatch = activeMatches.get(matchId);
    const state = loadPersistedState();
    const nextMatch = buildBotMatchVsPlayer({
      state,
      dayKey: oldMatch?.dayKey ?? getUtcDayKey(),
      queueOrigin: oldMatch?.queueOrigin ?? 'ranked',
      mode: oldMatch?.mode ?? 'ranked',
      unrankedBotFallback: true,
      sequenceMode: oldMatch?.sequenceMode ?? 'classic',
      seriesFormat: oldMatch?.seriesFormat ?? 3,
      taunts: oldMatch?.taunts,
    });
    return { match: nextMatch, rematchMatch: nextMatch, rematchStarted: true };
  },

  async shareResult(body: ShareRequest): Promise<ShareResponse> {
    const state = loadPersistedState();
    const dayKey = body.dayKey || getUtcDayKey();
    state.sharedByDay[dayKey] = true;
    savePersistedState(state);
    const grid =
      body.sequence && body.keyLog
        ? buildWordleEmojiGrid({ sequence: body.sequence, keyLog: body.keyLog }).gridString
        : '🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩\n🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩';
    const timeText = body.timeMs ? formatMs(body.timeMs) : 'DNF';
    const summaryText = `AtoZ 1v1 · ${body.challengeName ?? dayKey} · ${timeText}\n${grid}`;
    return {
      ok: true,
      alreadyShared: false,
      postedAs: 'CLIPBOARD',
      commentText: summaryText,
    };
  },

  async suggestChallenge(body: ChallengeSuggestRequest): Promise<ChallengeSuggestResponse> {
    const text = `Suggested ${body.kind} challenge: ${body.name || body.rule} (${body.limitSec}s)`;
    return {
      ok: true,
      postedAs: 'CLIPBOARD',
      commentText: text,
    };
  },

  async updatePreferences(
    patch: Partial<
      Pick<GameSettings, 'musicEnabled' | 'musicTrackId' | 'musicVolume' | 'battleMusicInMatches'>
    > & {
      showRankFlair?: boolean;
      challengeLeadAlerts?: boolean;
    }
  ): Promise<{ profile: PlayerProfile }> {
    const state = loadPersistedState();
    state.profile = { ...state.profile, ...patch };
    savePersistedState(state);
    return { profile: state.profile };
  },

  async getCupState(dayKey?: string): Promise<CupTournamentView> {
    const state = loadPersistedState();
    return buildCupTournamentView(state, dayKey ?? getUtcDayKey());
  },

  async joinCup(dayKey?: string): Promise<CupTournamentView> {
    const state = loadPersistedState();
    const dk = dayKey ?? getUtcDayKey();
    const dayState = getOrCreateLocalCupDay(state, dk);
    if (!dayState.joined) {
      const built = buildInitialCupGroups({
        dayKey: dk,
        humans: [
          {
            userId: state.profile.userId,
            username: state.profile.username,
            avatarUrl: null,
            countryCode: state.profile.countryCode,
            rating: state.profile.rating,
            isBot: false,
          },
        ],
      });
      const bestHumanMsToday = state.soloDailyByDay[dk]?.bestMs ?? null;
      dayState.groups = built.groups.map((grp) =>
        resolveGslGroupStep({
          group: grp,
          forceCloseForfeits: false,
          bestHumanMsToday,
          sittings: dayState.sittings,
        })
      );
      dayState.bracketSize = built.bracketSize;
      dayState.entrants = dayState.groups.flatMap((g) => g.participants);
      dayState.joined = true;
      savePersistedState(state);
    }
    return buildCupTournamentView(state, dk);
  },

  async startCupMatch(matchId: string, dayKey?: string): Promise<CupStartMatchResponse> {
    const state = loadPersistedState();
    const dk = dayKey ?? getUtcDayKey();
    const dayState = getOrCreateLocalCupDay(state, dk);
    const match =
      dayState.groups.flatMap((g) => g.matches).find((m) => m.matchId === matchId) ??
      dayState.playoffMatches.find((m) => m.matchId === matchId);
    if (!match || !match.p1 || !match.p2) {
      throw new Error('Cup match is not ready yet.');
    }
    if (match.status === 'finished' || match.playedBy.includes(state.profile.userId)) {
      throw new Error('This Cup match has already finished.');
    }
    const role: 'p1' | 'p2' = match.p1.userId === state.profile.userId ? 'p1' : 'p2';
    const opponent = role === 'p1' ? match.p2 : match.p1;
    const bestHumanMsToday = state.soloDailyByDay[dk]?.bestMs ?? null;
    const oppSitting =
      dayState.sittings[`${match.matchId}:${opponent.userId}`] ??
      dayState.sittings[opponent.userId] ??
      null;
    const { seriesFormat, opponentSource, opponentTargetMs, roundsData } = buildCupMatchRoundsData({
      dayKey: dk,
      match,
      opponent,
      bestHumanMsToday,
      opponentSitting: oppSitting,
    });
    const session: CupStartMatchResponse = {
      cupDayKey: dk,
      match,
      role,
      opponent,
      againstPacer: false,
      opponentSource,
      ...(opponentTargetMs !== undefined ? { opponentTargetMs } : {}),
      roundsData,
      limitMs: GAME_CONFIG.rankedRoundLimitMs,
      seriesFormat,
      sessionStatus: 'ready',
      currentRound: 1,
      playerScore: 0,
      opponentScore: 0,
      readyBy: { [state.profile.userId]: false, [opponent.userId]: false },
      botReadyAt: 0,
      roundStartAt: 0,
      roundResults: [],
      completedRounds: [],
    };
    activeCupSessions.set(matchId, session);
    pendingCupMatchId = matchId;
    return cloneCupSnapshot(session);
  },

  async getCupMatchState(
    matchId: string,
    _dayKey?: string
  ): Promise<{ session: CupStartMatchResponse; serverNow: number }> {
    const session = activeCupSessions.get(matchId);
    if (!session) throw new Error('Cup session not found.');
    const now = nowSyncedMs();
    const state = loadPersistedState();
    const selfId = state.profile.userId;
    if (session.sessionStatus === 'round-break') {
      const readyBy = { ...(session.readyBy ?? {}) };
      if (session.botReadyAt && now >= session.botReadyAt) {
        readyBy[session.opponent.userId] = true;
      }
      session.readyBy = readyBy;
      const allReady = Boolean(readyBy[selfId] && readyBy[session.opponent.userId]);
      if (allReady || (session.breakDeadlineAt && now >= session.breakDeadlineAt)) {
        session.sessionStatus = 'countdown';
        session.roundStartAt = now + LIVE_MATCH_CONFIG.readyCountdownMs;
      }
    } else if (
      session.sessionStatus === 'countdown' &&
      session.roundStartAt &&
      now >= session.roundStartAt
    ) {
      session.sessionStatus = 'racing';
    }
    return { session: cloneCupSnapshot(session), serverNow: now };
  },

  async readyCupMatch(
    matchId: string,
    _dayKey?: string
  ): Promise<{ session: CupStartMatchResponse; serverNow: number }> {
    const session = activeCupSessions.get(matchId);
    if (!session) throw new Error('Cup session not found.');
    const now = nowSyncedMs();
    const state = loadPersistedState();
    const selfId = state.profile.userId;
    const readyBy = { ...(session.readyBy ?? {}) };
    readyBy[selfId] = true;
    if (session.botReadyAt && now >= session.botReadyAt) {
      readyBy[session.opponent.userId] = true;
    }
    session.readyBy = readyBy;
    const allReady = Boolean(readyBy[selfId] && readyBy[session.opponent.userId]);
    if (allReady || (session.breakDeadlineAt && now >= session.breakDeadlineAt)) {
      session.sessionStatus = 'countdown';
      session.roundStartAt = now + LIVE_MATCH_CONFIG.readyCountdownMs;
    }
    return { session: cloneCupSnapshot(session), serverNow: now };
  },

  async startCupRound(
    matchId: string,
    round: number,
    _dayKey?: string
  ): Promise<{ session: CupStartMatchResponse; serverNow: number }> {
    const session = activeCupSessions.get(matchId);
    if (!session) throw new Error('Cup session not found.');
    session.currentRound = round;
    session.sessionStatus = 'countdown';
    session.roundStartAt =
      nowSyncedMs() +
      (round > 1 ? LIVE_MATCH_CONFIG.readyCountdownMs : LIVE_MATCH_CONFIG.countdownMs);
    return { session: cloneCupSnapshot(session), serverNow: nowSyncedMs() };
  },

  async finishCupRound(body: {
    dayKey: string;
    matchId: string;
    round: number;
    keyLog: KeyLogEntry[];
    falseStarted: boolean;
    timedOut: boolean;
    practiceGuideUsed?: boolean;
    inputMode?: 'keyboard' | 'pointer' | 'mixed' | undefined;
    inputIntegrity?: InputIntegrityTelemetry | undefined;
  }): Promise<{
    finished: boolean;
    session: CupStartMatchResponse;
    finishResponse?: CupFinishMatchResponse | undefined;
    serverNow: number;
  }> {
    const state = loadPersistedState();
    const session = activeCupSessions.get(body.matchId);
    if (!session) {
      const dayStateExisting = getOrCreateLocalCupDay(state, body.dayKey);
      const existingMatch =
        dayStateExisting.groups.flatMap((g) => g.matches).find((m) => m.matchId === body.matchId) ??
        dayStateExisting.playoffMatches.find((m) => m.matchId === body.matchId) ??
        null;
      if (existingMatch?.status === 'finished' && existingMatch.playedBy.includes(state.profile.userId)) {
        const cup = buildCupTournamentView(state, body.dayKey);
        const role: 'p1' | 'p2' = existingMatch.p1?.userId === state.profile.userId ? 'p1' : 'p2';
        const opp = role === 'p1' ? existingMatch.p2! : existingMatch.p1!;
        const myScore = existingMatch.scores[state.profile.userId] ?? 0;
        const oppScore = existingMatch.scores[opp.userId] ?? 0;
        return {
          finished: true,
          session: {
            cupDayKey: body.dayKey,
            match: existingMatch,
            role,
            opponent: opp,
            againstPacer: false,
            roundsData: [],
            limitMs: existingMatch.limitMs,
            seriesFormat: existingMatch.seriesFormat,
            sessionStatus: 'finished',
            playerScore: myScore,
            opponentScore: oppScore,
            roundResults: existingMatch.rounds.map((rr) => {
              const pSelf = rr.p1.userId === state.profile.userId ? rr.p1 : rr.p2;
              const pOpp = rr.p1.userId === state.profile.userId ? rr.p2 : rr.p1;
              return {
                roundNumber: rr.roundNumber,
                playerTimeMs: pSelf.timeMs,
                ghostTimeMs: pOpp.completed ? pOpp.timeMs : null,
                ghostCompleted: pOpp.completed,
                won: rr.winnerUserId === state.profile.userId,
                playerAccuracyPct: pSelf.accuracyPct,
                playerCursor: pSelf.cursor,
                oppCursor: pOpp.cursor,
              };
            }),
          },
          finishResponse: {
            cup,
            match: existingMatch,
            playedFirst: false,
            seriesWon: existingMatch.winnerUserId === state.profile.userId,
            isChampion: cup.champion?.userId === state.profile.userId,
            botTookCup: Boolean(cup.champion?.isBot),
          },
          serverNow: nowSyncedMs(),
        };
      }
      throw new Error('Cup session not found.');
    }
    const alreadySubmitted = (session.completedRounds ?? []).some(
      (r) => r.roundNumber === body.round
    );
    if (session.sessionStatus === 'finished' || alreadySubmitted) {
      const cup = buildCupTournamentView(state, body.dayKey);
      const existingMatch =
        cup.groups.flatMap((g) => g.matches).find((m) => m.matchId === body.matchId) ??
        cup.playoffMatches.find((m) => m.matchId === body.matchId) ??
        session.match;
      const pScoreNow = session.playerScore ?? 0;
      const oScoreNow = session.opponentScore ?? 0;
      return {
        finished: session.sessionStatus === 'finished',
        session: cloneCupSnapshot(session),
        ...(session.sessionStatus === 'finished'
          ? {
              finishResponse: {
                cup,
                match: existingMatch,
                playedFirst: false,
                seriesWon: pScoreNow > oScoreNow,
                isChampion: cup.champion?.userId === state.profile.userId,
                botTookCup: Boolean(cup.champion?.isBot),
              },
            }
          : {}),
        serverNow: nowSyncedMs(),
      };
    }
    const roundData =
      session.roundsData.find((r) => r.roundNumber === body.round) ?? session.roundsData[0]!;
    const val = evaluateRunKeyLog({
      expectedLength: roundData.sequence.length,
      keyLog: body.keyLog,
      inputMode: body.inputMode,
      falseStarted: body.falseStarted,
      timedOut: body.timedOut,
      inputIntegrity: body.inputIntegrity,
    });
    const playerTimeMs =
      val.accepted && val.completed && !val.flaggedUnverified ? val.timeMs : null;
    const ghostCompleted = roundData.ghost.completed !== false;
    const ghostTimeMs = ghostCompleted ? roundData.ghost.totalMs : null;
    const ghostCursor = ghostCompleted
      ? roundData.sequence.length
      : Math.min(
          roundData.sequence.length,
          roundData.ghost.cursor ?? roundData.ghost.offsetsMs.length
        );
    const p1Participant = session.match.p1!;
    const p2Participant = session.match.p2!;
    const selfLog: CupRoundPlayerLog = {
      userId: state.profile.userId,
      timeMs: playerTimeMs,
      completed: Boolean(playerTimeMs !== null),
      cursor: val.reachedIndex,
      mistakes: body.keyLog.filter((k) => !k[2]).length,
      accuracyPct: val.accuracyPct,
      offsetsMs: extractOffsetsFromKeyLog(body.keyLog),
    };
    const oppLog: CupRoundPlayerLog = {
      userId: session.opponent.userId,
      timeMs: ghostTimeMs,
      completed: ghostCompleted,
      cursor: ghostCursor,
      mistakes: roundData.ghost.mistakes ?? 0,
      accuracyPct: roundData.ghost.accuracyPct ?? 100,
      offsetsMs: roundData.ghost.offsetsMs,
    };
    const roundWinnerId = resolveCupRoundWinner(
      p1Participant,
      p2Participant,
      session.role === 'p1' ? selfLog : oppLog,
      session.role === 'p2' ? selfLog : oppLog
    );
    const won = roundWinnerId === state.profile.userId;

    const rSummary: CupRoundResultSummary = {
      roundNumber: body.round,
      playerTimeMs,
      ghostTimeMs,
      ghostCompleted,
      won,
      playerAccuracyPct: val.accuracyPct,
      playerCursor: val.reachedIndex,
      oppCursor: ghostCursor,
    };
    session.roundResults = [...(session.roundResults ?? []), rSummary];
    session.completedRounds = [
      ...(session.completedRounds ?? []),
      {
        roundNumber: body.round,
        keyLog: body.keyLog,
        falseStarted: body.falseStarted,
        timedOut: body.timedOut,
      },
    ];
    if (won) session.playerScore = (session.playerScore ?? 0) + 1;
    else session.opponentScore = (session.opponentScore ?? 0) + 1;

    const needed = getCupWinsNeeded(session.seriesFormat);
    const pScore = session.playerScore ?? 0;
    const oScore = session.opponentScore ?? 0;
    const finished =
      pScore >= needed || oScore >= needed || body.round >= session.seriesFormat;

    if (!finished) {
      const now = nowSyncedMs();
      session.sessionStatus = 'round-break';
      session.currentRound = body.round + 1;
      session.breakDeadlineAt = now + LIVE_MATCH_CONFIG.interRoundBreakMs;
      session.roundStartAt = 0;
      session.readyBy = {
        [state.profile.userId]: false,
        [session.opponent.userId]: false,
      };
      session.botReadyAt = now + pickBotReadyDelayMs();
      return { finished: false, session: cloneCupSnapshot(session), serverNow: now };
    }

    session.sessionStatus = 'finished';
    const matchWon = pScore > oScore;
    const dayState = getOrCreateLocalCupDay(state, body.dayKey);
    const replayRounds: CupMatchRoundReplay[] = (session.roundResults ?? []).map((rr, idx) => {
      const rd = session.roundsData[idx] ?? roundData;
      const completedRec = session.completedRounds?.[idx];
      const extractedOffsets = completedRec?.keyLog
        ? extractOffsetsFromKeyLog(completedRec.keyLog)
        : [];
      const selfCursor =
        rr.playerTimeMs !== null ? rd.sequence.length : Math.min(rd.sequence.length, extractedOffsets.length);
      const selfMistakes = completedRec?.keyLog
        ? Math.max(0, completedRec.keyLog.length - selfCursor)
        : 0;
      const wId = rr.won ? state.profile.userId : session.opponent.userId;
      const pSelf: CupRoundPlayerLog = {
        userId: state.profile.userId,
        timeMs: rr.playerTimeMs,
        completed: rr.playerTimeMs !== null,
        cursor: selfCursor,
        mistakes: selfMistakes,
        accuracyPct: rr.playerAccuracyPct,
        offsetsMs: extractedOffsets,
      };
      const rdGhostCompleted = rd.ghost.completed !== false;
      const rdGhostCursor = rdGhostCompleted
        ? rd.sequence.length
        : Math.min(rd.sequence.length, rd.ghost.cursor ?? rd.ghost.offsetsMs.length);
      const pOpp: CupRoundPlayerLog = {
        userId: session.opponent.userId,
        timeMs: rdGhostCompleted ? (rr.ghostTimeMs ?? rd.ghost.totalMs) : null,
        completed: rdGhostCompleted,
        cursor: rdGhostCursor,
        mistakes: rd.ghost.mistakes ?? 0,
        accuracyPct: rd.ghost.accuracyPct ?? 100,
        offsetsMs: rd.ghost.offsetsMs,
      };
      return {
        roundNumber: rr.roundNumber,
        sequence: rd.sequence,
        winnerUserId: wId,
        p1: session.role === 'p1' ? pSelf : pOpp,
        p2: session.role === 'p2' ? pSelf : pOpp,
      };
    });

    const updatedMatch: CupMatch = {
      ...session.match,
      status: 'finished',
      winnerUserId: matchWon ? state.profile.userId : session.opponent.userId,
      scores: {
        [session.match.p1!.userId]: session.role === 'p1' ? pScore : oScore,
        [session.match.p2!.userId]: session.role === 'p2' ? pScore : oScore,
      },
      playedBy: [state.profile.userId, session.opponent.userId],
      rounds: replayRounds,
      canWatch: true,
    };

    const cupBestMs = (session.roundResults ?? [])
      .map((rr) => rr.playerTimeMs)
      .filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0)
      .sort((a, b) => a - b)[0] ?? null;
    recordRecentMatch(state.profile, {
      id: body.matchId,
      mode: 'Daily Cup',
      ruleName: session.match.roundLabel,
      result: matchWon ? 'win' : 'loss',
      timeMs: cupBestMs,
      opponent: session.opponent.username,
      dayKey: body.dayKey,
      atMs: Date.now(),
    });
    if (matchWon) {
      recordLocalHumanWin(state, body.dayKey);
    }
    dayState.sittings[`${body.matchId}:${state.profile.userId}`] = {
      userId: state.profile.userId,
      submittedAt: Date.now(),
      rounds: replayRounds.map((rr, idx) => {
        const myLog = rr.p1.userId === state.profile.userId ? rr.p1 : rr.p2;
        return {
          roundNumber: rr.roundNumber,
          timeMs: myLog.timeMs,
          completed: myLog.completed,
          cursor: myLog.cursor,
          mistakes: myLog.mistakes,
          accuracyPct: myLog.accuracyPct,
          offsetsMs: myLog.offsetsMs,
          keyLog: session.completedRounds?.[idx]?.keyLog ?? [],
        };
      }),
    };
    advanceCupAfterUserMatch(state, dayState, updatedMatch);
    savePersistedState(state);
    activeCupSessions.delete(body.matchId);
    pendingCupMatchId = null;

    const cupView = buildCupTournamentView(state, body.dayKey);
    return {
      finished: true,
      session: cloneCupSnapshot(session),
      finishResponse: {
        cup: cupView,
        match: updatedMatch,
        playedFirst: false,
        seriesWon: matchWon,
        isChampion: cupView.champion?.userId === state.profile.userId,
        botTookCup: Boolean(cupView.champion?.isBot),
      },
      serverNow: Date.now(),
    };
  },

  async finishCupMatch(body: CupFinishMatchRequest): Promise<CupFinishMatchResponse> {
    const state = loadPersistedState();
    const dayState = getOrCreateLocalCupDay(state, body.dayKey);
    const cup = buildCupTournamentView(state, body.dayKey);
    const match =
      dayState.groups.flatMap((g) => g.matches).find((m) => m.matchId === body.matchId) ??
      dayState.playoffMatches.find((m) => m.matchId === body.matchId) ?? {
        matchId: body.matchId,
        roundKind: 'quarters' as const,
        roundLabel: 'Cup Match',
        bracketSlot: 0,
        seriesFormat: 3 as const,
        limitMs: GAME_CONFIG.rankedRoundLimitMs,
        windowStartAt: Date.now(),
        windowEndAt: Date.now() + 86_400_000,
        p1: null,
        p2: null,
        status: 'finished' as const,
        scores: { [state.profile.userId]: 2 },
        winnerUserId: state.profile.userId,
        playedBy: [state.profile.userId],
        rounds: [],
        canWatch: true,
      };
    return {
      cup,
      match,
      playedFirst: false,
      seriesWon: match.winnerUserId === state.profile.userId,
      isChampion: cup.champion?.userId === state.profile.userId,
      botTookCup: Boolean(cup.champion?.isBot),
    };
  },

  async abandonCupMatch(matchId?: string): Promise<{ ok: boolean }> {
    const target = matchId ?? pendingCupMatchId;
    if (target) {
      activeCupSessions.delete(target);
      if (pendingCupMatchId === target) {
        pendingCupMatchId = null;
      }
    } else if (pendingCupMatchId) {
      activeCupSessions.delete(pendingCupMatchId);
      pendingCupMatchId = null;
    }
    return { ok: true };
  },

  async getCupWatch(
    matchId: string,
    dayKey?: string
  ): Promise<{ ok: true; match: CupMatch; champion: CupParticipant | null; serverNow: number }> {
    const state = loadPersistedState();
    const dk = dayKey ?? getUtcDayKey();
    const dayState = getOrCreateLocalCupDay(state, dk);
    const match =
      dayState.playoffMatches.find((m) => m.matchId === matchId) ??
      dayState.groups.flatMap((g) => g.matches).find((m) => m.matchId === matchId);
    if (!match) throw new Error('Match not found.');
    return {
      ok: true,
      match,
      champion: dayState.champion,
      serverNow: Date.now(),
    };
  },

  async startDojo(body: {
    botId: string;
    sequenceMode: SequenceMode;
    seriesFormat: SeriesFormat;
  }): Promise<{ session: BotDojoSession; serverNow: number }> {
    const bot = BOT_PRESETS.find((b) => b.id === body.botId) ?? BOT_PRESETS[0]!;
    const dojoId = makeUid('dojo');
    const seq = generateSequenceForKind(body.sequenceMode, {
      runs: 1,
      seed: `${dojoId}:r1`,
    });
    const sched = generatePresetBotSchedule(bot, body.sequenceMode, seq.length, `${dojoId}:r1`);
    const state = loadPersistedState();
    const session: BotDojoSession = {
      dojoId,
      bot,
      sequenceMode: body.sequenceMode,
      seriesFormat: body.seriesFormat,
      currentRound: 1,
      playerScore: 0,
      botScore: 0,
      sequence: seq,
      limitMs: GAME_CONFIG.rankedRoundLimitMs,
      status: 'ready',
      breakDeadlineAt: 0,
      roundStartAt: nowSyncedMs() + LIVE_MATCH_CONFIG.countdownMs,
      readyBy: { [state.profile.userId]: false, [bot.id]: false },
      botReadyAt: 0,
      botSchedule: sched,
      roundResults: [],
    };
    activeDojoSessions.set(dojoId, session);
    pendingDojoId = dojoId;
    return { session: cloneDojoSnapshot(session), serverNow: nowSyncedMs() };
  },

  async getDojoState(dojoId: string): Promise<{ session: BotDojoSession; serverNow: number }> {
    const session = activeDojoSessions.get(dojoId);
    if (!session) throw new Error('Dojo session expired.');
    const now = nowSyncedMs();
    const state = loadPersistedState();
    const selfId = state.profile.userId;
    if (session.status === 'round-break') {
      if (session.botReadyAt && now >= session.botReadyAt) {
        session.readyBy[session.bot.id] = true;
      }
      const allReady = Boolean(session.readyBy[selfId] && session.readyBy[session.bot.id]);
      if (allReady || (session.breakDeadlineAt > 0 && now >= session.breakDeadlineAt)) {
        session.status = 'countdown';
        session.roundStartAt = now + LIVE_MATCH_CONFIG.readyCountdownMs;
      }
    } else if (session.status === 'countdown' && session.roundStartAt > 0 && now >= session.roundStartAt) {
      session.status = 'racing';
    }
    return { session: cloneDojoSnapshot(session), serverNow: now };
  },

  async readyDojo(dojoId: string): Promise<{ session: BotDojoSession; serverNow: number }> {
    const session = activeDojoSessions.get(dojoId);
    if (!session) throw new Error('Dojo session expired.');
    const now = nowSyncedMs();
    const state = loadPersistedState();
    const selfId = state.profile.userId;
    session.readyBy[selfId] = true;
    if (session.botReadyAt && now >= session.botReadyAt) {
      session.readyBy[session.bot.id] = true;
    }
    const allReady = Boolean(session.readyBy[selfId] && session.readyBy[session.bot.id]);
    if (allReady || (session.breakDeadlineAt > 0 && now >= session.breakDeadlineAt)) {
      session.status = 'countdown';
      session.roundStartAt = now + LIVE_MATCH_CONFIG.readyCountdownMs;
    }
    return { session: cloneDojoSnapshot(session), serverNow: now };
  },

  async startDojoRound(
    dojoId: string,
    round: number
  ): Promise<{ session: BotDojoSession; serverNow: number }> {
    const session = activeDojoSessions.get(dojoId);
    if (!session) throw new Error('Dojo session expired.');
    const seq = generateSequenceForKind(session.sequenceMode, {
      runs: 1,
      seed: `${dojoId}:r${round}`,
    });
    const sched = generatePresetBotSchedule(
      session.bot,
      session.sequenceMode,
      seq.length,
      `${dojoId}:r${round}`
    );
    session.currentRound = round;
    session.sequence = seq;
    session.botSchedule = { ...sched, roundNumber: round };
    session.status = 'countdown';
    session.roundStartAt =
      nowSyncedMs() +
      (round > 1 ? LIVE_MATCH_CONFIG.readyCountdownMs : LIVE_MATCH_CONFIG.countdownMs);
    return { session: cloneDojoSnapshot(session), serverNow: nowSyncedMs() };
  },

  async finishDojoRound(body: {
    dojoId: string;
    round: number;
    keyLog: KeyLogEntry[];
    falseStarted: boolean;
    timedOut: boolean;
  }): Promise<{
    finished: boolean;
    session: BotDojoSession;
    summary?: {
      won: boolean;
      playerScore: number;
      opponentScore: number;
      bestSplitMs: number;
      avgAccuracyPct: number;
    };
    serverNow: number;
  }> {
    const state = loadPersistedState();
    const session = activeDojoSessions.get(body.dojoId);
    if (!session) throw new Error('Dojo session expired.');
    const val = evaluateRunKeyLog({
      expectedLength: session.sequence.length,
      keyLog: body.keyLog,
      falseStarted: body.falseStarted,
      timedOut: body.timedOut,
    });
    const botTimeMs = session.botSchedule.totalMs ?? session.bot.targetMs;
    const playerTimeMs = val.accepted && val.completed ? val.timeMs : null;
    const won = playerTimeMs !== null && playerTimeMs <= botTimeMs;
    if (won) session.playerScore += 1;
    else session.botScore += 1;

    session.roundResults.push({
      roundNumber: body.round,
      playerTimeMs,
      botTimeMs,
      won,
      playerAccuracyPct: val.accuracyPct,
      playerCursor: val.reachedIndex,
      botCursor: session.sequence.length,
    });

    const needed = Math.ceil(session.seriesFormat / 2);
    const finished =
      session.playerScore >= needed ||
      session.botScore >= needed ||
      body.round >= session.seriesFormat;

    if (!finished) {
      const now = nowSyncedMs();
      const nextRound = body.round + 1;
      const nextSeq = generateSequenceForKind(session.sequenceMode, {
        runs: 1,
        seed: `${body.dojoId}:r${nextRound}`,
      });
      const nextSched = generatePresetBotSchedule(
        session.bot,
        session.sequenceMode,
        nextSeq.length,
        `${body.dojoId}:r${nextRound}`
      );
      session.status = 'round-break';
      session.currentRound = nextRound;
      session.sequence = nextSeq;
      session.botSchedule = { ...nextSched, roundNumber: nextRound };
      session.breakDeadlineAt = now + LIVE_MATCH_CONFIG.interRoundBreakMs;
      session.roundStartAt = 0;
      session.readyBy = {
        [state.profile.userId]: false,
        [session.bot.id]: false,
      };
      session.botReadyAt = now + pickBotReadyDelayMs();
      return { finished: false, session: cloneDojoSnapshot(session), serverNow: now };
    }

    session.status = 'finished';
    pendingDojoId = null;
    const validTimes = session.roundResults
      .map((r) => r.playerTimeMs)
      .filter((t): t is number => t !== null);
    const bestSplitMs =
      validTimes.length > 0 ? Math.min(...validTimes) : session.limitMs;
    const avgAccuracyPct = Math.round(
      session.roundResults.reduce((s, r) => s + r.playerAccuracyPct, 0) /
        Math.max(1, session.roundResults.length)
    );
    return {
      finished: true,
      session: cloneDojoSnapshot(session),
      summary: {
        won: session.playerScore > session.botScore,
        playerScore: session.playerScore,
        opponentScore: session.botScore,
        bestSplitMs,
        avgAccuracyPct,
      },
      serverNow: Date.now(),
    };
  },

  async abandonDojo(): Promise<{ ok: boolean }> {
    if (pendingDojoId) {
      activeDojoSessions.delete(pendingDojoId);
      pendingDojoId = null;
    }
    return { ok: true };
  },

  async startTwist(dayKey?: string): Promise<TwistStartResponse> {
    const state = loadPersistedState();
    const dk = dayKey ?? getUtcDayKey();
    const twist = getTwistForDay(dk);
    const boss = pickBossForDay(dk);
    const seq = getTwistSequence(twist.id, dk);
    const bossTargetMs = computeTwistBossTargetMs(twist, []);
    const raceId = makeUid('twist');
    activeTwistRaces.set(raceId, {
      raceId,
      dayKey: dk,
      twistId: twist.id,
      ruleId: twist.ruleId,
      sequence: seq,
      limitMs: twist.limitMs,
      bossTargetMs,
      startedAt: null,
    });
    return {
      raceId,
      ruleId: twist.ruleId,
      explainerClipId: twist.explainerClipId,
      dayKey: dk,
      postNumber: getDayNumber(dk),
      twist,
      boss,
      bossTargetMs,
      bossGhost: buildTwistBossGhost({
        dayKey: dk,
        twist,
        boss,
        targetMs: bossTargetMs,
      }),
      sequence: seq,
      limitMs: twist.limitMs,
      isPractice: Boolean(state.twistByDay[dk]),
    };
  },

  async finishTwist(body: TwistFinishRequest): Promise<TwistFinishResponse> {
    if (consumedLocalFinishRaceIds.has(body.raceId)) {
      throw new Error('Invalid, expired, or already-used raceId.');
    }
    if (inflightFinishRaces.has(body.raceId)) {
      throw new Error('Submission already in progress. Please wait.');
    }
    inflightFinishRaces.add(body.raceId);
    try {
    const state = loadPersistedState();
    const race = activeTwistRaces.get(body.raceId);
    const dk = race?.dayKey ?? getUtcDayKey();
    const twist = race ? getTwistSpecById(race.twistId) : getTwistForDay(dk);
    const boss = pickBossForDay(dk);
    const seq = race?.sequence ?? getTwistSequence(twist.id, dk);
    const sdEval = evaluateTwistKeyLog({
      twist,
      sequence: seq,
      keyLog: body.keyLog,
    });
    const val = evaluateRunKeyLog({
      expectedLength: seq.length,
      keyLog: body.keyLog,
      clickOnly: Boolean(twist.clickOnly || twist.mirrored),
      inputMode: body.inputMode,
      suddenDeath: twist.suddenDeath,
      falseStarted: body.falseStarted,
      timedOut: Boolean(body.timedOut),
      startedAtMs: race?.startedAt ?? null,
      inputIntegrity: body.inputIntegrity,
    });
    const completed = !sdEval.suddenDeathDied && val.completed;
    const limitMs = race?.limitMs ?? twist.limitMs;
    const withinLimit = val.timeMs !== null && val.timeMs <= limitMs;
    const overLimit = Boolean(
      val.accepted && completed && val.timeMs !== null && val.timeMs > limitMs
    );
    const unverified = !val.accepted || val.flaggedUnverified;
    const passed = val.accepted && !val.flaggedUnverified && completed && withinLimit;
    const timeMs = passed ? val.timeMs : null;
    const rawTimeMs = val.accepted && completed ? val.timeMs : null;
    const isPractice = Boolean(body.practiceGuideUsed);
    const bossTargetMs = race?.bossTargetMs ?? twist.defaultBossMs;
    const beatBoss = didBeatDailyBoss({
      completed,
      passed,
      timeMs,
      bossTargetMs,
    });

    let prevBeatBoss = false;
    if (passed && timeMs !== null && !isPractice) {
      const offsets = extractOffsetsFromKeyLog(body.keyLog);
      accumulateLetterStats(state.profile, seq, body.keyLog);
      state.profile.recentTimes = [...state.profile.recentTimes.slice(-9), timeMs];
      const prev = state.twistByDay[dk];
      prevBeatBoss = Boolean(prev?.beatBoss);
      if (!prev || timeMs < prev.timeMs) {
        state.twistByDay[dk] = {
          timeMs,
          beatBoss: Boolean(prev?.beatBoss || beatBoss),
        };
      }
      recordModePb(state.profile, `twist:${twist.id}`, `Twist · ${twist.name}`, timeMs, dk);
      const prevRulePb = state.pbGhostsByRule[race?.ruleId ?? `twist:${twist.id}`];
      if (!prevRulePb || timeMs < prevRulePb.timeMs) {
        state.pbGhostsByRule[race?.ruleId ?? `twist:${twist.id}`] = {
          userId: state.profile.userId,
          username: state.profile.username,
          avatarUrl: null,
          ruleId: race?.ruleId ?? `twist:${twist.id}`,
          timeMs,
          offsetsMs: offsets,
          updatedAt: Date.now(),
        };
      }
      if (state.profile.lastTwistStreakDay !== dk) {
        state.profile.twistStreak = areConsecutiveDays(state.profile.lastTwistStreakDay, dk)
          ? (state.profile.twistStreak ?? 0) + 1
          : 1;
        state.profile.bestTwistStreak = Math.max(
          state.profile.bestTwistStreak ?? 0,
          state.profile.twistStreak ?? 0
        );
        state.profile.lastTwistStreakDay = dk;
      }
      advanceDailyStreakWithFreeze(state.profile, dk);
      if (beatBoss) {
        const badges = new Set(state.profile.bossBadges ?? []);
        badges.add(boss.id);
        state.profile.bossBadges = Array.from(badges);
        if (!prevBeatBoss) {
          state.profile.bossesBeaten = (state.profile.bossesBeaten ?? 0) + 1;
          recordLocalHumanWin(state, dk);
        }
      }
      awardDailyGrandSlam(state, dk);
      recordRecentMatch(state.profile, {
        id: body.raceId,
        mode: 'Daily Twist',
        ruleName: twist.name,
        result: beatBoss ? 'win' : 'done',
        timeMs,
        opponent: boss.name,
        dayKey: dk,
        atMs: Date.now(),
      });
      savePersistedState(state);
    }
    if (val.accepted) {
      activeTwistRaces.delete(body.raceId);
      consumedLocalFinishRaceIds.add(body.raceId);
    }
    return {
      accepted: val.accepted,
      ...(val.reason ? { reason: val.reason } : {}),
      unverified,
      timeMs,
      rawTimeMs,
      overLimit,
      completed,
      passed,
      beatBoss,
      deadAtLetter: body.deadAtLetter ?? sdEval.deadAtLetter,
      bossTargetMs,
      boss,
      twist,
      limitMs: twist.limitMs,
      reachedIndex: sdEval.reachedIndex,
      totalLetters: seq.length,
      accuracyPct: val.accuracyPct,
      isOfficialFirstFinish: !isPractice && passed,
      isPractice,
      rank: state.twistByDay[dk] ? 1 : null,
      totalPlayers: state.twistByDay[dk] ? 1 : 0,
      twistStreak: state.profile.twistStreak ?? 0,
      bestTwistStreak: state.profile.bestTwistStreak ?? 0,
      beatenByCount: 0,
      profile: state.profile,
    };
    } finally {
      inflightFinishRaces.delete(body.raceId);
    }
  },

  async saveRoomGhost(body: {
    code: string;
    timeMs: number;
    keyLog: KeyLogEntry[];
    letterCount?: number;
  }): Promise<{ ok: true; room: FriendRoom; ghost: GhostRun }> {
    const state = loadPersistedState();
    const clean = normalizeChallengeJoinCode(body.code);
    const room =
      localFriendRooms.get(clean) ??
      state.friendRooms?.[clean] ??
      (await localStore.createRoom({ sequenceMode: 'classic', seriesFormat: 3 }));
    const ghost: GhostRun = {
      userId: state.profile.userId,
      username: state.profile.username,
      avatarUrl: null,
      totalMs: body.timeMs,
      offsetsMs: extractOffsetsFromKeyLog(body.keyLog),
      isOwnPb: true,
    };
    room.hostGhost = ghost;
    localFriendRooms.set(room.code, room);
    const storedRooms = { ...(state.friendRooms ?? {}), [room.code]: room };
    const prunedKeys = Object.keys(storedRooms).slice(-20);
    const nextFriendRooms: Record<string, FriendRoom> = {};
    for (const k of prunedKeys) {
      if (storedRooms[k]) nextFriendRooms[k] = storedRooms[k]!;
    }
    state.friendRooms = nextFriendRooms;
    savePersistedState(state);
    return { ok: true, room, ghost };
  },

  async getRoomGhostMatch(body: {
    code?: string | undefined;
    opponentUserId?: string | undefined;
    opponentUsername?: string | undefined;
    opponentAvatarUrl?: string | null | undefined;
    sequenceMode?: SequenceMode | undefined;
  }): Promise<{
    ghost: GhostRun;
    hasRealGhost: boolean;
    taunts?: FriendTauntConfig | undefined;
  }> {
    const clean = body.code ? normalizeChallengeJoinCode(body.code) : '';
    const state = loadPersistedState();
    const room = clean
      ? (localFriendRooms.get(clean) ?? state.friendRooms?.[clean])
      : undefined;
    if (room?.hostGhost) {
      return { ghost: room.hostGhost, hasRealGhost: true, taunts: room.taunts };
    }
    const preset = BOT_PRESETS[1]!;
    return {
      ghost: {
        userId: body.opponentUserId ?? preset.id,
        username: body.opponentUsername ?? preset.name,
        avatarUrl: null,
        totalMs: preset.targetMs,
        offsetsMs: buildBotGhostOffsets(preset.targetMs, GAME_CONFIG.alphabetLength),
        isBot: true,
      },
      hasRealGhost: false,
      taunts: room?.taunts,
    };
  },

  async getPbGhosts(
    ruleIds?: readonly string[]
  ): Promise<{ ghosts: Record<string, UserRulePbGhost> }> {
    const state = loadPersistedState();
    if (!ruleIds || ruleIds.length === 0) return { ghosts: state.pbGhostsByRule };
    const filtered: Record<string, UserRulePbGhost> = {};
    for (const id of ruleIds) {
      const resolved = resolveBestPbGhostForRule(state, id);
      if (resolved) filtered[id] = resolved;
    }
    return { ghosts: filtered };
  },

  async startTroll(dayKey?: string, variantId?: TrollChaosVariantId): Promise<TrollStartResponse> {
    const state = loadPersistedState();
    const dk = dayKey ?? getUtcDayKey();
    const dailyVariant = getDailyTrollVariant(dk);
    const chosenVariant = variantId ? getTrollVariantById(variantId) : dailyVariant;
    const isPracticeVariant = Boolean(variantId && chosenVariant.id !== dailyVariant.id);
    const seq = generateSequenceForKind(chosenVariant.reverseSequence ? 'reverse' : 'classic', {
      runs: 1,
      seed: `${dk}:troll`,
    });
    const rawPranks = getDailyTrollPranks(dk);
    const pranks = chosenVariant.reverseSequence ? adaptTrollPranksToSequence(rawPranks, seq) : rawPranks;
    const soloRec = state.soloDailyByDay[dk];
    const soloBest = soloRec && soloRec.scoreUnit !== 'letters' ? soloRec.bestMs : undefined;
    const targetMs = computeGremlinTargetMs(pranks, soloBest ? [soloBest] : [], dk);
    const raceId = makeUid('troll');
    activeTrollRaces.set(raceId, {
      raceId,
      dayKey: dk,
      sequence: seq,
      limitMs: TROLL_LIMIT_MS,
      gremlinTargetMs: targetMs,
      chaosVariant: chosenVariant,
      clickOnly: chosenVariant.clickOnly,
      isPracticeVariant,
      startedAt: null,
    });
    return {
      raceId,
      ruleId: 'troll:gremlin',
      explainerClipId: 'explain_troll_daily',
      dayKey: dk,
      postNumber: getDayNumber(dk),
      sequence: seq,
      isKeyboardDay: isTrollKeyboardDay(dk),
      clickOnly: chosenVariant.clickOnly,
      chaosVariant: chosenVariant,
      difficultyLabel: getTrollWeekdayDifficulty(dk).label,
      limitMs: TROLL_LIMIT_MS,
      gremlinTargetMs: targetMs,
      gremlinGhost: buildGremlinGhost({ dayKey: dk, targetMs, letterCount: seq.length }),
      pranks,
      isPractice: Boolean(state.trollByDay[dk]) || isPracticeVariant,
    };
  },

  async finishTroll(body: TrollFinishRequest): Promise<TrollFinishResponse> {
    if (consumedLocalFinishRaceIds.has(body.raceId)) {
      throw new Error('Invalid, expired, or already-used raceId.');
    }
    if (inflightFinishRaces.has(body.raceId)) {
      throw new Error('Submission already in progress. Please wait.');
    }
    inflightFinishRaces.add(body.raceId);
    try {
    const state = loadPersistedState();
    const race = activeTrollRaces.get(body.raceId);
    const dk = race?.dayKey ?? getUtcDayKey();
    const seq = race?.sequence ?? generateSequenceForKind('classic', { runs: 1, seed: `${dk}:troll` });
    const rawPranks = getDailyTrollPranks(dk);
    const pranks = race?.chaosVariant?.reverseSequence
      ? adaptTrollPranksToSequence(rawPranks, seq)
      : rawPranks;
    const rawVal = validateTrollKeyLog({
      pranks,
      keyLog: body.keyLog,
      startedAtMs: race?.startedAt ?? Math.max(0, nowSyncedMs() - 60_000),
      serverNowMs: nowSyncedMs(),
      fakeGoPenaltyMs: body.fakeGoPenaltyMs ?? 0,
      allowIncomplete: Boolean(body.timedOut),
      clickOnly: race?.clickOnly ?? false,
      ...(body.inputMode ? { inputMode: body.inputMode } : {}),
      inputIntegrity: body.inputIntegrity,
    });
    const blockedByClickOnly =
      Boolean(race?.clickOnly) &&
      (body.inputMode === 'keyboard' || body.inputMode === 'mixed');
    const val = blockedByClickOnly
      ? {
          ...rawVal,
          valid: false,
          reason: 'keyboard-not-allowed',
          completed: false,
          totalTimeMs: null,
        }
      : rawVal;
    const isPractice = Boolean(body.practiceGuideUsed) || Boolean(race?.isPracticeVariant);
    const limitMs = race?.limitMs ?? TROLL_LIMIT_MS;
    const targetMs = race?.gremlinTargetMs ?? computeGremlinTargetMs(pranks, [], dk);
    const withinLimit =
      val.valid && val.completed && val.totalTimeMs !== null && val.totalTimeMs <= limitMs;
    const overLimit = Boolean(
      val.valid && val.completed && val.totalTimeMs !== null && val.totalTimeMs > limitMs
    );
    const unverified = !val.valid || val.flaggedUnverified;
    const rawTimeMs = val.valid && val.completed ? val.totalTimeMs : null;
    const passed = val.valid && !val.flaggedUnverified && val.completed && withinLimit;
    const finalTimeMs = passed ? val.totalTimeMs : null;
    const beatGremlin = passed && finalTimeMs !== null && finalTimeMs <= targetMs;
    const prevTroll = state.trollByDay[dk];
    const badgeNewlyUnlocked = !isPractice && beatGremlin && !prevTroll?.beatGremlin;
    const rejectReason = blockedByClickOnly
      ? describeValidationRejection('keyboard-not-allowed')
      : !val.valid && val.reason
        ? describeValidationRejection(val.reason)
        : undefined;

    if (passed && finalTimeMs !== null && !isPractice) {
      accumulateLetterStats(state.profile, seq, body.keyLog);
      state.profile.recentTimes = [...state.profile.recentTimes.slice(-9), finalTimeMs];
      const prev = prevTroll;
      if (!prev || finalTimeMs < prev.timeMs) {
        state.trollByDay[dk] = {
          timeMs: finalTimeMs,
          beatGremlin: Boolean(prev?.beatGremlin || beatGremlin),
        };
      }
      recordModePb(state.profile, 'troll:daily', 'Daily Troll', finalTimeMs, dk);
      if (state.profile.lastTrollStreakDay !== dk) {
        state.profile.trollStreak = areConsecutiveDays(state.profile.lastTrollStreakDay, dk)
          ? (state.profile.trollStreak ?? 0) + 1
          : 1;
        state.profile.bestTrollStreak = Math.max(
          state.profile.bestTrollStreak ?? 0,
          state.profile.trollStreak ?? 0
        );
        state.profile.lastTrollStreakDay = dk;
      }
      advanceDailyStreakWithFreeze(state.profile, dk);
      if (beatGremlin) {
        state.profile.gremlinBadgeUnlocked = true;
        if (!prev?.beatGremlin) {
          state.profile.gremlinsSlain = (state.profile.gremlinsSlain ?? 0) + 1;
          recordLocalHumanWin(state, dk);
        }
      }
      awardDailyGrandSlam(state, dk);
      recordRecentMatch(state.profile, {
        id: body.raceId,
        mode: 'Daily Troll',
        result: beatGremlin ? 'win' : 'done',
        timeMs: finalTimeMs,
        opponent: 'The Gremlin',
        dayKey: dk,
        atMs: Date.now(),
      });
      savePersistedState(state);
    }

    const detourPrank = pranks.find((p) => p.kind === 'detour');
    if (val.valid) {
      activeTrollRaces.delete(body.raceId);
      consumedLocalFinishRaceIds.add(body.raceId);
    }
    return {
      accepted: val.valid,
      ...(rejectReason ? { reason: rejectReason } : {}),
      unverified,
      timeMs: finalTimeMs,
      rawTimeMs,
      overLimit,
      rawTypingMs: val.rawTypingMs,
      penaltyMs: val.penaltyMs,
      completed: val.completed,
      passed,
      beatGremlin,
      badgeNewlyUnlocked,
      gremlinTargetMs: targetMs,
      limitMs,
      reachedIndex: val.reachedIndex,
      totalLetters: seq.length + (detourPrank ? 1 : 0),
      accuracyPct: val.accuracyPct,
      isOfficialFirstFinish: !isPractice && passed,
      isPractice,
      rank: state.trollByDay[dk] ? 1 : null,
      totalPlayers: state.trollByDay[dk] ? 1 : 0,
      trollStreak: state.profile.trollStreak ?? 0,
      bestTrollStreak: state.profile.bestTrollStreak ?? 0,
      beatenByCount: 0,
      gremlinLine: beatGremlin ? GREMLIN_LINES.win : GREMLIN_LINES.lose,
      profile: state.profile,
    };
    } finally {
      inflightFinishRaces.delete(body.raceId);
    }
  },

  async getCustomQuota(): Promise<{ remainingDailyQuota: number }> {
    const state = loadPersistedState();
    return { remainingDailyQuota: getRemainingCustomQuota(state) };
  },

  async getCustomChallenge(id: string): Promise<{ view: CustomChallengeView }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[id];
    if (!challenge) throw new Error('Challenge not found.');
    return {
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: state.profile.userId,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: Date.now(),
      }),
    };
  },

  async getCustomChallengeByCode(code: string): Promise<{ view: CustomChallengeView }> {
    const state = loadPersistedState();
    const clean = normalizeChallengeJoinCode(code);
    const challenge = Object.values(state.customChallenges).find((c) => c.joinCode === clean);
    if (!challenge) throw new Error('Challenge code not found locally.');
    return {
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: state.profile.userId,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: Date.now(),
      }),
    };
  },

  async getMyChallenges(): Promise<MyChallengesResponse> {
    const state = loadPersistedState();
    const now = Date.now();
    const remainingQuota = getRemainingCustomQuota(state);
    const active: MyChallengeSummary[] = [];
    const joined: MyChallengeSummary[] = [];
    const finished: MyChallengeSummary[] = [];

    for (const c of Object.values(state.customChallenges).sort((a, b) => b.createdAt - a.createdAt)) {
      const view = buildCustomChallengeView({
        challenge: c,
        viewerUserId: state.profile.userId,
        remainingDailyQuota: remainingQuota,
        nowMs: now,
      });
      const summary: MyChallengeSummary = {
        challengeId: c.id,
        joinCode: c.joinCode ?? '',
        title: view.title,
        ruleLabel: c.ruleLabel,
        mode: c.mode,
        status: c.status,
        hostUserId: c.hostUserId,
        hostUsername: c.hostUsername,
        hostTimeMs: c.hostTimeMs,
        postId: null,
        postUrl: c.postUrl ?? buildWebInviteLink(c.joinCode ?? c.id, 'challenge'),
        createdAt: c.createdAt,
        editedAt: c.editedAt ?? null,
        rulesChangedResetAt: c.rulesChangedResetAt ?? null,
        customDescription: c.customDescription ?? null,
        expiresAt: c.expiresAt,
        closedAt: c.closedAt ?? null,
        timeLeftLabel: view.timeLeftLabel,
        joinedCount: view.joinedCount,
        playerLimit: c.playerLimit,
        slotsLabel: view.slotsLabel,
        leaderUsername: view.leaderUsername,
        leaderTimeMs: view.leaderTimeMs,
        winnerUsername: view.standings[0]?.username ?? null,
        winnerTimeMs: view.standings[0]?.bestTimeMs ?? null,
        myTimeMs: view.viewerBestTimeMs,
        myRank: view.viewerRank,
        totalFinished: view.standings.filter((s) => s.completed).length,
        isActive: !view.isClosed && !view.isExpired,
        viewerIsHost: view.viewerIsHost,
        topStandings: view.standings.slice(0, 3).map((s) => ({
          rank: s.rank,
          username: s.username,
          bestTimeMs: s.bestTimeMs,
          completed: s.completed,
          updatedAt: s.updatedAt,
        })),
      };
      if (view.isClosed) finished.push(summary);
      else if (view.viewerIsHost) active.push(summary);
      else joined.push(summary);
    }

    return { active, joined, finished };
  },

  async createCustomChallenge(body: {
    mode: CustomChallengeMode;
    ruleId: CustomChallengeRuleId;
    customTitle?: string | null | undefined;
    customDescription?: string | null | undefined;
    limitSec?: number | null | undefined;
    customLetters?: string | undefined;
    playerLimit: number | null;
    playerNoLimit: boolean;
    durationValue: number | null;
    durationUnit: CustomChallengeDurationUnit;
    durationNoLimit: boolean;
    approveJoiners: boolean;
    usePbGhost?: boolean | undefined;
    skipGhost?: boolean | undefined;
    recordedGhost?: CustomChallengeRecordedGhost | undefined;
    allowRunAsUser?: boolean | undefined;
    taunts?: FriendTauntConfig | undefined;
  }): Promise<{ view: CustomChallengeView; challengeId: string }> {
    const state = loadPersistedState();
    const todayKey = getUtcDayKey();
    if (getRemainingCustomQuota(state, todayKey) <= 0) {
      throw new Error(
        `Daily limit reached (${CUSTOM_CHALLENGE_DAILY_LIMIT} custom challenges per UTC day). Editing existing challenges is unlimited.`
      );
    }

    const spec = getCustomChallengeRule(body.ruleId);
    const titleCheck = validateCustomChallengeTitle(body.customTitle);
    if (!titleCheck.ok) throw new Error(titleCheck.error);
    const descCheck = validateCustomChallengeDescription(body.customDescription);
    if (!descCheck.ok) throw new Error(descCheck.error);
    const limitCheck = validateCustomPlayerLimit(body.playerLimit, body.playerNoLimit);
    if (!limitCheck.ok) throw new Error(limitCheck.error);
    const timeOpenCheck = validateCustomTimeOpen(
      body.durationValue,
      body.durationUnit,
      body.durationNoLimit
    );
    if (!timeOpenCheck.ok) throw new Error(timeOpenCheck.error);

    let seq = getCustomChallengeSequence(body.ruleId);
    if (body.customLetters && body.customLetters.trim().length > 0) {
      const normalized = validateCustomLetters(body.customLetters, seq);
      if (!normalized.ok) throw new Error(normalized.error);
      seq = normalized.value;
    }

    const limitSecCheck =
      body.limitSec !== undefined && body.limitSec !== null
        ? validateCustomTimeLimitSec(body.limitSec, spec.limitMs)
        : null;
    if (limitSecCheck && !limitSecCheck.ok) {
      throw new Error(limitSecCheck.error);
    }
    const limitMs = limitSecCheck?.ok ? limitSecCheck.value : spec.limitMs;

    const uid = state.profile.userId;
    const now = Date.now();
    let initialHostTimeMs: number | null = null;
    let initialHostGhost: GhostRun | null = null;
    const initialEntries: CustomChallengeEntry[] = [];

    const minValidTotalMs = Math.max(
      200,
      Math.round((seq.length / GAME_CONFIG.alphabetLength) * ANTI_CHEAT_CONFIG.minValid26Ms)
    );
    const recordedGhostFit = evaluateRecordedDraftGhostFit({
      recordedGhost: body.recordedGhost,
      ruleId: body.ruleId,
      limitMs,
      sequence: seq,
    });
    if (body.recordedGhost && !recordedGhostFit.ok) {
      throw new Error(
        recordedGhostFit.message ??
          'Recorded base time no longer matches these challenge settings.'
      );
    }
    if (
      recordedGhostFit.ok &&
      body.recordedGhost &&
      body.recordedGhost.offsetsMs.length === seq.length &&
      body.recordedGhost.timeMs >= minValidTotalMs
    ) {
      initialHostTimeMs = Math.round(body.recordedGhost.timeMs);
      initialHostGhost = {
        userId: uid,
        username: state.profile.username,
        avatarUrl: null,
        totalMs: initialHostTimeMs,
        offsetsMs: [...body.recordedGhost.offsetsMs],
        isOwnPb: true,
      };
      initialEntries.push({
        userId: uid,
        username: state.profile.username,
        avatarUrl: null,
        countryCode: state.profile.countryCode,
        bestTimeMs: initialHostTimeMs,
        completed: true,
        beatHost: false,
        accuracyPct: body.recordedGhost.accuracyPct,
        updatedAt: now,
      });
    } else if (body.usePbGhost) {
      const pb = resolveBestPbGhostForRule(state, spec.canonicalRuleId);
      if (
        pb &&
        pb.offsetsMs.length === seq.length &&
        pb.timeMs >= minValidTotalMs &&
        pb.timeMs <= limitMs
      ) {
        initialHostTimeMs = Math.round(pb.timeMs);
        initialHostGhost = {
          userId: uid,
          username: state.profile.username,
          avatarUrl: null,
          totalMs: initialHostTimeMs,
          offsetsMs: [...pb.offsetsMs],
          isOwnPb: true,
        };
        initialEntries.push({
          userId: uid,
          username: state.profile.username,
          avatarUrl: null,
          countryCode: state.profile.countryCode,
          bestTimeMs: initialHostTimeMs,
          completed: true,
          beatHost: false,
          accuracyPct: 100,
          updatedAt: now,
        });
      }
    }

    const hasInitialGhost = initialHostGhost !== null && initialHostTimeMs !== null;
    const status: CustomChallenge['status'] =
      hasInitialGhost || body.skipGhost ? 'open' : 'awaiting-host';

    const id = makeUid('custom');
    const joinCode = generateChallengeJoinCode(id);
    const challenge: CustomChallenge = {
      id,
      joinCode,
      postId: null,
      postUrl: buildWebInviteLink(joinCode, 'challenge'),
      dayKey: todayKey,
      hostUserId: uid,
      hostUsername: state.profile.username,
      hostAvatarUrl: null,
      hostCountryCode: state.profile.countryCode,
      mode: body.mode,
      ruleId: body.ruleId,
      canonicalRuleId: spec.canonicalRuleId,
      explainerClipId: spec.explainerClipId,
      ruleLabel: spec.label,
      ruleDescription: spec.description,
      customTitle: titleCheck.value,
      customDescription: descCheck.value,
      sequence: seq,
      limitMs,
      clickOnly: spec.clickOnly,
      suddenDeath: spec.suddenDeath,
      blackoutImmediate: spec.blackoutImmediate,
      mirrored: spec.mirrored,
      playerLimit: limitCheck.value,
      durationMs: timeOpenCheck.value.durationMs,
      approveJoiners: body.approveJoiners,
      quotaCounted: true,
      status,
      hostTimeMs: initialHostTimeMs,
      hostGhost: initialHostGhost,
      hostLastActiveAt: now,
      liveAutoFellBackToGhost: false,
      participants: {
        [uid]: {
          userId: uid,
          username: state.profile.username,
          avatarUrl: null,
          countryCode: state.profile.countryCode,
          status: 'approved',
          requestedAt: now,
        },
      },
      entries: initialEntries,
      createdAt: now,
      expiresAt: timeOpenCheck.value.durationMs ? now + timeOpenCheck.value.durationMs : null,
      closedAt: null,
      taunts: body.taunts,
    };

    state.customChallenges[id] = challenge;
    state.profile.challengeMakerCount = (state.profile.challengeMakerCount ?? 0) + 1;
    savePersistedState(state);
    return {
      challengeId: id,
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: uid,
        remainingDailyQuota: getRemainingCustomQuota(state, todayKey),
        nowMs: now,
      }),
    };
  },

  async startDraftGhostRun(body: {
    mode: CustomChallengeMode;
    ruleId: CustomChallengeRuleId;
    limitSec?: number | null | undefined;
    customLetters?: string | undefined;
    taunts?: FriendTauntConfig | undefined;
  }): Promise<{
    raceId: string;
    challengeId: string;
    isHostSetup: true;
    isDraftSetup: true;
    mode: CustomChallengeMode;
    ruleId: CustomChallengeRuleId;
    canonicalRuleId: string;
    explainerClipId: string;
    ruleLabel: string;
    ruleDescription: string;
    sequence: string[];
    limitMs: number;
    clickOnly: boolean;
    suddenDeath: boolean;
    blackoutImmediate: boolean;
    mirrored: boolean;
    hostUsername: string;
    hostTimeMs: null;
    hostGhost: null;
    taunts?: FriendTauntConfig | undefined;
  }> {
    const state = loadPersistedState();
    if (getRemainingCustomQuota(state) <= 0) {
      throw new Error(
        `Daily limit reached (${CUSTOM_CHALLENGE_DAILY_LIMIT} custom challenges per UTC day).`
      );
    }
    const spec = getCustomChallengeRule(body.ruleId);
    let seq = getCustomChallengeSequence(body.ruleId);
    if (body.customLetters && body.customLetters.trim().length > 0) {
      const normalized = validateCustomLetters(body.customLetters, seq);
      if (!normalized.ok) throw new Error(normalized.error);
      seq = normalized.value;
    }
    const limitSecCheck =
      body.limitSec !== undefined && body.limitSec !== null
        ? validateCustomTimeLimitSec(body.limitSec, spec.limitMs)
        : null;
    if (limitSecCheck && !limitSecCheck.ok) {
      throw new Error(limitSecCheck.error);
    }
    const limitMs = limitSecCheck?.ok ? limitSecCheck.value : spec.limitMs;

    const raceId = makeUid('cdraft');
    activeDraftGhostRaces.set(raceId, {
      raceId,
      ruleId: body.ruleId,
      sequence: seq,
      limitMs,
      clickOnly: Boolean(spec.clickOnly || spec.mirrored),
      suddenDeath: spec.suddenDeath,
      blackoutImmediate: spec.blackoutImmediate,
      mirrored: spec.mirrored,
      hostUsername: state.profile.username,
      startedAt: null,
    });

    return {
      raceId,
      challengeId: `draft:${raceId}`,
      isHostSetup: true,
      isDraftSetup: true,
      mode: body.mode,
      ruleId: body.ruleId,
      canonicalRuleId: spec.canonicalRuleId,
      explainerClipId: spec.explainerClipId,
      ruleLabel: spec.label,
      ruleDescription: spec.description,
      sequence: seq,
      limitMs,
      clickOnly: spec.clickOnly,
      suddenDeath: spec.suddenDeath,
      blackoutImmediate: spec.blackoutImmediate,
      mirrored: spec.mirrored,
      hostUsername: state.profile.username,
      hostTimeMs: null,
      hostGhost: null,
      ...(body.taunts ? { taunts: body.taunts } : {}),
    };
  },

  async finishDraftGhostRun(body: {
    raceId: string;
    keyLog: KeyLogEntry[];
    mistakes: number;
    falseStarted: boolean;
    timedOut?: boolean;
    inputMode?: 'keyboard' | 'pointer' | 'mixed';
    inputIntegrity?: InputIntegrityTelemetry | undefined;
  }): Promise<{
    accepted: boolean;
    reason?: string | undefined;
    unverified?: boolean | undefined;
    isHostSetup: true;
    isDraftSetup: true;
    timeMs: number | null;
    rawTimeMs?: number | null | undefined;
    overLimit?: boolean | undefined;
    completed: boolean;
    passed: boolean;
    beatHost: false;
    deadAtLetter: string | null;
    reachedIndex: number;
    totalLetters: number;
    accuracyPct: number;
    proposedHostGhost?: CustomChallengeRecordedGhost | undefined;
  }> {
    if (consumedLocalFinishRaceIds.has(body.raceId)) {
      throw new Error('Invalid or used draft ghost raceId.');
    }
    if (inflightFinishRaces.has(body.raceId)) {
      throw new Error('Submission already in progress. Please wait.');
    }
    inflightFinishRaces.add(body.raceId);
    try {
      const race = activeDraftGhostRaces.get(body.raceId);
      if (!race) throw new Error('Draft ghost run expired.');
      const spec = getCustomChallengeRule(race.ruleId);
      const sdEval = evaluateCustomChallengeKeyLog({
        rule: spec,
        sequence: race.sequence,
        keyLog: body.keyLog,
      });
      const val = evaluateRunKeyLog({
        expectedLength: race.sequence.length,
        keyLog: body.keyLog,
        clickOnly: race.clickOnly,
        inputMode: body.inputMode,
        suddenDeath: race.suddenDeath,
        falseStarted: body.falseStarted,
        timedOut: Boolean(body.timedOut),
        startedAtMs: race.startedAt,
        inputIntegrity: body.inputIntegrity,
      });
      const completed = !sdEval.suddenDeathDied && val.completed;
      const withinLimit = val.timeMs !== null && val.timeMs <= race.limitMs;
      const overLimit = Boolean(
        val.accepted && completed && val.timeMs !== null && val.timeMs > race.limitMs
      );
      const unverified = !val.accepted || val.flaggedUnverified;
      const passed = val.accepted && !val.flaggedUnverified && completed && withinLimit;
      const timeMs = passed ? val.timeMs : null;
      const rawTimeMs = val.accepted && completed ? val.timeMs : null;

      if (val.accepted) {
        activeDraftGhostRaces.delete(body.raceId);
        consumedLocalFinishRaceIds.add(body.raceId);
      }

      const proposedHostGhost: CustomChallengeRecordedGhost | undefined =
        passed && timeMs !== null
          ? {
              ruleId: race.ruleId,
              limitMs: race.limitMs,
              sequence: [...race.sequence],
              timeMs,
              offsetsMs: extractOffsetsFromKeyLog(body.keyLog),
              accuracyPct: val.accuracyPct,
            }
          : undefined;

      return {
        accepted: val.accepted,
        ...(val.reason ? { reason: val.reason } : {}),
        unverified,
        isHostSetup: true,
        isDraftSetup: true,
        timeMs,
        rawTimeMs,
        overLimit,
        completed,
        passed,
        beatHost: false,
        deadAtLetter: sdEval.deadAtLetter,
        reachedIndex: val.reachedIndex,
        totalLetters: race.sequence.length,
        accuracyPct: val.accuracyPct,
        ...(proposedHostGhost ? { proposedHostGhost } : {}),
      };
    } finally {
      inflightFinishRaces.delete(body.raceId);
    }
  },

  async confirmCustomHostGhost(body: {
    challengeId: string;
    ghost: CustomChallengeRecordedGhost;
  }): Promise<{ view: CustomChallengeView }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[body.challengeId];
    if (!challenge) throw new Error('Challenge not found.');
    const uid = state.profile.userId;
    if (challenge.hostUserId !== uid) {
      throw new Error('Only the challenge host can lock the base time.');
    }
    const now = Date.now();
    const timeMs = Math.round(body.ghost.timeMs);
    challenge.status = 'open';
    challenge.closedAt = null;
    challenge.hostTimeMs = timeMs;
    challenge.hostGhost = {
      userId: uid,
      username: state.profile.username,
      avatarUrl: null,
      totalMs: timeMs,
      offsetsMs: [...body.ghost.offsetsMs],
      isOwnPb: true,
    };
    challenge.hostLastActiveAt = now;

    const existingIdx = challenge.entries.findIndex((e) => e.userId === uid);
    const prevEntry = existingIdx >= 0 ? challenge.entries[existingIdx] : undefined;
    const prevBestLeader = [...challenge.entries]
      .filter((e) => e.completed && e.bestTimeMs !== null)
      .sort((a, b) => (a.bestTimeMs ?? Infinity) - (b.bestTimeMs ?? Infinity))[0];
    if (!prevEntry || prevEntry.bestTimeMs === null || timeMs < prevEntry.bestTimeMs) {
      const entry: CustomChallengeEntry = {
        userId: uid,
        username: state.profile.username,
        avatarUrl: null,
        countryCode: state.profile.countryCode,
        bestTimeMs: timeMs,
        completed: true,
        beatHost: false,
        accuracyPct: body.ghost.accuracyPct,
        updatedAt: now,
      };
      if (existingIdx >= 0) challenge.entries[existingIdx] = entry;
      else challenge.entries.push(entry);
    }
    if (
      prevBestLeader &&
      prevBestLeader.userId !== uid &&
      prevBestLeader.bestTimeMs !== null &&
      timeMs < prevBestLeader.bestTimeMs
    ) {
      challenge.leaderChangedAt = now;
      challenge.hostReclaimedAt = now;
    }

    savePersistedState(state);
    return {
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: uid,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: now,
      }),
    };
  },

  async editCustomChallenge(body: {
    challengeId: string;
    customTitle?: string | null | undefined;
    customDescription?: string | null | undefined;
    mode: CustomChallengeMode;
    ruleId: CustomChallengeRuleId;
    limitSec?: number | null | undefined;
    customLetters?: string | undefined;
    playerLimit: number | null;
    playerNoLimit: boolean;
    durationValue: number | null;
    durationUnit: CustomChallengeDurationUnit;
    durationNoLimit: boolean;
    updateDuration?: boolean | undefined;
    approveJoiners: boolean;
    taunts?: FriendTauntConfig | undefined;
    confirmBoardReset?: boolean | undefined;
  }): Promise<{
    view: CustomChallengeView;
    challengeId: string;
    boardReset: boolean;
    needsHostSetupRun: boolean;
    reopened: boolean;
  }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[body.challengeId];
    if (!challenge) throw new Error('Challenge not found.');
    const uid = state.profile.userId;
    if (challenge.hostUserId !== uid) {
      throw new Error('Only the host can edit this challenge.');
    }

    const spec = getCustomChallengeRule(body.ruleId);
    const titleCheck = validateCustomChallengeTitle(body.customTitle);
    if (!titleCheck.ok) throw new Error(titleCheck.error);
    const descCheck = validateCustomChallengeDescription(body.customDescription);
    if (!descCheck.ok) throw new Error(descCheck.error);

    const limitCheck = validateCustomPlayerLimit(body.playerLimit, body.playerNoLimit);
    if (!limitCheck.ok) throw new Error(limitCheck.error);
    const joinedCount = getCustomChallengeJoinedCount(challenge);
    if (limitCheck.value !== null && limitCheck.value < joinedCount) {
      throw new Error(
        `Cannot lower max players to ${limitCheck.value} — ${joinedCount} ${joinedCount === 1 ? 'player has' : 'players have'} already joined.`
      );
    }

    let nextSeq = getCustomChallengeSequence(body.ruleId);
    if (body.customLetters && body.customLetters.trim().length > 0) {
      const normalized = validateCustomLetters(body.customLetters, nextSeq);
      if (!normalized.ok) throw new Error(normalized.error);
      nextSeq = normalized.value;
    }

    const limitSecCheck =
      body.limitSec !== undefined && body.limitSec !== null
        ? validateCustomTimeLimitSec(body.limitSec, spec.limitMs)
        : null;
    if (limitSecCheck && !limitSecCheck.ok) {
      throw new Error(limitSecCheck.error);
    }
    const nextLimitMs = limitSecCheck?.ok ? limitSecCheck.value : spec.limitMs;

    const now = Date.now();
    const wasExpired = challenge.expiresAt !== null && now >= challenge.expiresAt;
    const wasClosed = challenge.status === 'closed';
    const reopened = wasExpired || wasClosed;

    if (body.updateDuration || reopened) {
      const timeOpenCheck = validateCustomTimeOpen(
        body.durationValue,
        body.durationUnit,
        body.durationNoLimit
      );
      if (!timeOpenCheck.ok) throw new Error(timeOpenCheck.error);
      challenge.durationMs = timeOpenCheck.value.durationMs;
      challenge.expiresAt = timeOpenCheck.value.durationMs
        ? now + timeOpenCheck.value.durationMs
        : null;
    }

    const impact = evaluateCustomChallengeEditImpact({
      existing: challenge,
      playedCount: challenge.entries.length,
      next: {
        mode: body.mode,
        ruleId: body.ruleId,
        limitMs: nextLimitMs,
        sequence: nextSeq,
      },
    });

    if (impact.requiresBoardReset && !body.confirmBoardReset) {
      throw new Error('Editing gameplay rules resets the board and requires confirmation.');
    }

    challenge.mode = body.mode;
    challenge.ruleId = body.ruleId;
    challenge.canonicalRuleId = spec.canonicalRuleId;
    challenge.explainerClipId = spec.explainerClipId;
    challenge.ruleLabel = spec.label;
    challenge.ruleDescription = spec.description;
    challenge.limitMs = nextLimitMs;
    challenge.sequence = nextSeq;
    challenge.clickOnly = spec.clickOnly;
    challenge.suddenDeath = spec.suddenDeath;
    challenge.blackoutImmediate = spec.blackoutImmediate;
    challenge.mirrored = spec.mirrored;
    challenge.customTitle = titleCheck.value;
    challenge.customDescription = descCheck.value;
    challenge.playerLimit = limitCheck.value;
    challenge.approveJoiners = body.approveJoiners;
    if (body.taunts !== undefined) {
      challenge.taunts = body.taunts;
    }
    challenge.closedAt = null;
    challenge.editedAt = now;
    challenge.hostLastActiveAt = now;

    if (impact.requiresBoardReset) {
      challenge.entries = [];
      challenge.leaderChangedAt = null;
      challenge.hostReclaimedAt = null;
      challenge.rulesChangedResetAt = now;
    }

    if (impact.needsHostSetupRun) {
      challenge.hostTimeMs = null;
      challenge.hostGhost = null;
      challenge.status = 'awaiting-host';
    } else if (challenge.mode === 'live' && challenge.status === 'awaiting-host') {
      challenge.status = 'awaiting-host';
    } else {
      challenge.status = 'open';
    }

    savePersistedState(state);
    return {
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: uid,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: now,
      }),
      challengeId: challenge.id,
      boardReset: impact.requiresBoardReset,
      needsHostSetupRun: impact.needsHostSetupRun,
      reopened,
    };
  },

  async closeCustomChallenge(challengeId: string): Promise<{ view: CustomChallengeView }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[challengeId];
    if (!challenge) throw new Error('Challenge not found.');
    const now = Date.now();
    challenge.status = 'closed';
    challenge.closedAt = now;
    savePersistedState(state);
    return {
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: state.profile.userId,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: now,
      }),
    };
  },

  async startLiveCustomChallenge(challengeId: string): Promise<{ view: CustomChallengeView }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[challengeId];
    if (!challenge) throw new Error('Challenge not found.');
    if (challenge.hostUserId !== state.profile.userId) {
      throw new Error('Only the host can start the live race.');
    }
    const now = Date.now();
    challenge.status = 'live-racing';
    challenge.liveStartedAt = now;
    challenge.hostLastActiveAt = now;
    savePersistedState(state);
    return {
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: state.profile.userId,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: now,
      }),
    };
  },

  async startCustomChallenge(
    challengeId: string,
    isHostSetup = false
  ): Promise<{
    raceId: string;
    challengeId: string;
    isHostSetup: boolean;
    mode: CustomChallengeMode;
    ruleId: CustomChallengeRuleId;
    canonicalRuleId: string;
    explainerClipId: string;
    ruleLabel: string;
    ruleDescription: string;
    sequence: string[];
    limitMs: number;
    clickOnly: boolean;
    suddenDeath: boolean;
    blackoutImmediate: boolean;
    mirrored: boolean;
    hostUsername: string;
    hostTimeMs: number | null;
    hostGhost: GhostRun | null;
    taunts?: FriendTauntConfig | undefined;
  }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[challengeId];
    if (!challenge) throw new Error('Challenge not found.');
    const now = Date.now();
    const expired = challenge.expiresAt !== null && now >= challenge.expiresAt;
    if (!isHostSetup && (challenge.status === 'closed' || expired)) {
      throw new Error('This challenge is closed or expired.');
    }
    const uid = state.profile.userId;
    if (uid === challenge.hostUserId) {
      challenge.hostLastActiveAt = now;
      savePersistedState(state);
    } else {
      const part = challenge.participants[uid];
      if (challenge.approveJoiners && part?.status !== 'approved') {
        throw new Error('Join approval required before racing.');
      }
    }
    const raceId = makeUid('crace');
    activeCustomRaces.set(raceId, {
      raceId,
      challengeId,
      isHostSetup,
      ruleId: challenge.ruleId,
      sequence: challenge.sequence,
      limitMs: challenge.limitMs,
      clickOnly: Boolean(challenge.clickOnly || challenge.mirrored),
      suddenDeath: challenge.suddenDeath,
      startedAt: null,
    });
    return {
      raceId,
      challengeId,
      isHostSetup,
      mode: challenge.mode,
      ruleId: challenge.ruleId,
      canonicalRuleId: challenge.canonicalRuleId,
      explainerClipId: challenge.explainerClipId,
      ruleLabel: challenge.ruleLabel,
      ruleDescription: challenge.ruleDescription,
      sequence: challenge.sequence,
      limitMs: challenge.limitMs,
      clickOnly: challenge.clickOnly,
      suddenDeath: challenge.suddenDeath,
      blackoutImmediate: challenge.blackoutImmediate,
      mirrored: challenge.mirrored,
      hostUsername: challenge.hostUsername,
      hostTimeMs: challenge.hostTimeMs,
      hostGhost: challenge.hostGhost,
      taunts: challenge.taunts,
    };
  },

  async finishCustomChallenge(body: {
    raceId: string;
    keyLog: KeyLogEntry[];
    mistakes: number;
    falseStarted: boolean;
    timedOut?: boolean;
    inputMode?: 'keyboard' | 'pointer' | 'mixed';
    inputIntegrity?: InputIntegrityTelemetry | undefined;
    deferHostLock?: boolean | undefined;
  }): Promise<{
    accepted: boolean;
    reason?: string | undefined;
    unverified?: boolean | undefined;
    isHostSetup: boolean;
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
    view: CustomChallengeView;
  }> {
    if (consumedLocalFinishRaceIds.has(body.raceId)) {
      throw new Error('Invalid or used custom challenge raceId.');
    }
    if (inflightFinishRaces.has(body.raceId)) {
      throw new Error('Submission already in progress. Please wait.');
    }
    inflightFinishRaces.add(body.raceId);
    try {
      const state = loadPersistedState();
      const race = activeCustomRaces.get(body.raceId);
      if (!race) throw new Error('Challenge run expired.');
      const challenge = state.customChallenges[race.challengeId];
      if (!challenge) throw new Error('Challenge not found.');

      const spec = getCustomChallengeRule(race.ruleId);
      const sdEval = evaluateCustomChallengeKeyLog({
        rule: spec,
        sequence: race.sequence,
        keyLog: body.keyLog,
      });
      const val = evaluateRunKeyLog({
        expectedLength: race.sequence.length,
        keyLog: body.keyLog,
        clickOnly: race.clickOnly,
        inputMode: body.inputMode,
        suddenDeath: race.suddenDeath,
        falseStarted: body.falseStarted,
        timedOut: Boolean(body.timedOut),
        startedAtMs: race.startedAt,
        inputIntegrity: body.inputIntegrity,
      });

      const completed = !sdEval.suddenDeathDied && val.completed;
      const withinLimit = val.timeMs !== null && val.timeMs <= race.limitMs;
      const overLimit = Boolean(
        val.accepted && completed && val.timeMs !== null && val.timeMs > race.limitMs
      );
      const unverified = !val.accepted || val.flaggedUnverified;
      const passed = val.accepted && !val.flaggedUnverified && completed && withinLimit;
      const timeMs = passed ? val.timeMs : null;
      const rawTimeMs = val.accepted && completed ? val.timeMs : null;
      const uid = state.profile.userId;
      const now = Date.now();
      const isHostReplay = !race.isHostSetup && uid === challenge.hostUserId;

      if (race.isHostSetup && body.deferHostLock) {
        if (val.accepted) {
          activeCustomRaces.delete(body.raceId);
          consumedLocalFinishRaceIds.add(body.raceId);
        }
        const proposedHostGhost: CustomChallengeRecordedGhost | undefined =
          passed && timeMs !== null
            ? {
                ruleId: race.ruleId,
                limitMs: race.limitMs,
                sequence: [...race.sequence],
                timeMs,
                offsetsMs: extractOffsetsFromKeyLog(body.keyLog),
                accuracyPct: val.accuracyPct,
              }
            : undefined;
        return {
          accepted: val.accepted,
          ...(val.reason ? { reason: val.reason } : {}),
          unverified,
          isHostSetup: true,
          timeMs,
          rawTimeMs,
          overLimit,
          completed,
          passed,
          beatHost: false,
          deadAtLetter: sdEval.deadAtLetter,
          reachedIndex: val.reachedIndex,
          totalLetters: race.sequence.length,
          accuracyPct: val.accuracyPct,
          ...(proposedHostGhost ? { proposedHostGhost } : {}),
          view: buildCustomChallengeView({
            challenge,
            viewerUserId: uid,
            remainingDailyQuota: getRemainingCustomQuota(state),
            nowMs: now,
          }),
        };
      }

      const prevLeader = [...challenge.entries]
        .filter((e) => e.completed && e.bestTimeMs !== null)
        .sort((a, b) => (a.bestTimeMs ?? Infinity) - (b.bestTimeMs ?? Infinity))[0];

      let tookLead = false;
      let hostReclaimedCrown = false;
      if (passed && timeMs !== null) {
        if (race.isHostSetup && (challenge.hostTimeMs === null || timeMs < challenge.hostTimeMs)) {
          challenge.status = 'open';
          challenge.hostTimeMs = timeMs;
          challenge.hostGhost = {
            userId: uid,
            username: state.profile.username,
            avatarUrl: null,
            totalMs: timeMs,
            offsetsMs: extractOffsetsFromKeyLog(body.keyLog),
            isOwnPb: true,
          };
        } else if (
          isHostReplay &&
          (challenge.hostTimeMs === null || timeMs < challenge.hostTimeMs)
        ) {
          challenge.hostTimeMs = timeMs;
          challenge.hostGhost = {
            userId: uid,
            username: state.profile.username,
            avatarUrl: null,
            totalMs: timeMs,
            offsetsMs: extractOffsetsFromKeyLog(body.keyLog),
            isOwnPb: true,
          };
        }
        const existingIdx = challenge.entries.findIndex((e) => e.userId === uid);
        const prevEntry = existingIdx >= 0 ? challenge.entries[existingIdx] : undefined;
        if (!prevEntry || prevEntry.bestTimeMs === null || timeMs < prevEntry.bestTimeMs) {
          const entry: CustomChallengeEntry = {
            userId: uid,
            username: state.profile.username,
            avatarUrl: null,
            countryCode: state.profile.countryCode,
            bestTimeMs: timeMs,
            completed: true,
            beatHost:
              uid !== challenge.hostUserId &&
              challenge.hostTimeMs !== null &&
              timeMs < challenge.hostTimeMs,
            accuracyPct: val.accuracyPct,
            updatedAt: now,
          };
          if (existingIdx >= 0) challenge.entries[existingIdx] = entry;
          else challenge.entries.push(entry);
        }

        const newLeader = [...challenge.entries]
          .filter((e) => e.completed && e.bestTimeMs !== null)
          .sort((a, b) => (a.bestTimeMs ?? Infinity) - (b.bestTimeMs ?? Infinity))[0];
        if (newLeader?.userId === uid && prevLeader?.userId !== uid) {
          tookLead = true;
          challenge.leaderChangedAt = now;
          if (isHostReplay && prevLeader && prevLeader.userId !== challenge.hostUserId) {
            hostReclaimedCrown = true;
            challenge.hostReclaimedAt = now;
          }
        }
        savePersistedState(state);
      }

      if (val.accepted) {
        activeCustomRaces.delete(body.raceId);
        consumedLocalFinishRaceIds.add(body.raceId);
      }
      return {
        accepted: val.accepted,
        ...(val.reason ? { reason: val.reason } : {}),
        unverified,
        isHostSetup: race.isHostSetup,
        isHostReplay,
        hostReclaimedCrown,
        tookLead,
        timeMs,
        rawTimeMs,
        overLimit,
        completed,
        passed,
        beatHost: Boolean(
          passed &&
            timeMs !== null &&
            uid !== challenge.hostUserId &&
            challenge.hostTimeMs !== null &&
            timeMs < challenge.hostTimeMs
        ),
        deadAtLetter: sdEval.deadAtLetter,
        reachedIndex: val.reachedIndex,
        totalLetters: race.sequence.length,
        accuracyPct: val.accuracyPct,
        view: buildCustomChallengeView({
          challenge,
          viewerUserId: uid,
          remainingDailyQuota: getRemainingCustomQuota(state),
          nowMs: now,
        }),
      };
    } finally {
      inflightFinishRaces.delete(body.raceId);
    }
  },

  async publishCustomChallengePost(body: {
    challengeId: string;
    allowRunAsUser?: boolean | undefined;
  }): Promise<{
    postedAs: 'USER' | 'APP' | 'LINK_FALLBACK';
    postId: string | null;
    postUrl: string | null;
    authorName?: string | null | undefined;
    view: CustomChallengeView;
  }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[body.challengeId];
    if (!challenge) throw new Error('Challenge not found.');
    const inviteUrl = buildWebInviteLink(challenge.joinCode ?? challenge.id, 'challenge');
    challenge.postUrl = inviteUrl;
    savePersistedState(state);
    return {
      postedAs: 'LINK_FALLBACK',
      postId: null,
      postUrl: inviteUrl,
      authorName: state.profile.username,
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: state.profile.userId,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: Date.now(),
      }),
    };
  },

  async joinCustomChallenge(challengeId: string): Promise<{
    joinStatus: 'approved' | 'pending';
    view: CustomChallengeView;
  }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[challengeId];
    if (!challenge) throw new Error('Challenge not found.');
    const now = Date.now();
    const expired = challenge.expiresAt !== null && now >= challenge.expiresAt;
    if (challenge.status === 'closed' || expired) {
      throw new Error('This challenge is closed or expired.');
    }
    const uid = state.profile.userId;
    const existing = challenge.participants[uid];
    if (existing) {
      return {
        joinStatus: existing.status === 'pending' ? 'pending' : 'approved',
        view: buildCustomChallengeView({
          challenge,
          viewerUserId: uid,
          remainingDailyQuota: getRemainingCustomQuota(state),
          nowMs: now,
        }),
      };
    }
    const joinedCount = getCustomChallengeJoinedCount(challenge);
    if (
      !challenge.approveJoiners &&
      challenge.playerLimit !== null &&
      joinedCount >= challenge.playerLimit
    ) {
      throw new Error('This challenge is full.');
    }
    const status = challenge.approveJoiners ? 'pending' : 'approved';
    challenge.participants[uid] = {
      userId: uid,
      username: state.profile.username,
      avatarUrl: null,
      countryCode: state.profile.countryCode,
      status,
      requestedAt: now,
    };
    savePersistedState(state);
    return {
      joinStatus: status,
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: uid,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: now,
      }),
    };
  },

  async decideCustomChallenge(body: {
    challengeId: string;
    targetUserId: string;
    decision: 'approve' | 'decline';
  }): Promise<{ view: CustomChallengeView }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[body.challengeId];
    if (!challenge) throw new Error('Challenge not found.');
    const p = challenge.participants[body.targetUserId];
    if (p) {
      if (body.decision === 'approve' && challenge.playerLimit !== null) {
        const joinedCount = getCustomChallengeJoinedCount(challenge);
        if (p.status !== 'approved' && joinedCount >= challenge.playerLimit) {
          throw new Error('Player limit reached — cannot approve more joiners.');
        }
      }
      p.status = body.decision === 'approve' ? 'approved' : 'declined';
      savePersistedState(state);
    }
    return {
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: state.profile.userId,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: Date.now(),
      }),
    };
  },

  async requestLiveCustomChallenge(
    challengeId: string
  ): Promise<{ roomCode: string; view: CustomChallengeView }> {
    const state = loadPersistedState();
    const challenge = state.customChallenges[challengeId];
    if (!challenge) throw new Error('Challenge not found.');
    const room = await localStore.createRoom({
      sequenceMode: 'classic',
      seriesFormat: 3,
      taunts: challenge.taunts,
    });
    return {
      roomCode: room.code,
      view: buildCustomChallengeView({
        challenge,
        viewerUserId: state.profile.userId,
        remainingDailyQuota: getRemainingCustomQuota(state),
        nowMs: Date.now(),
      }),
    };
  },

  async markVoiceWelcomeSeen(): Promise<{ ok: boolean; persisted: boolean }> {
    const state = loadPersistedState();
    state.voiceWelcomeSeen = true;
    savePersistedState(state);
    return { ok: true, persisted: true };
  },

  async markVoiceExplainerSeen(
    dayKey: string,
    ruleId: string
  ): Promise<{ ok: boolean; persisted: boolean }> {
    const state = loadPersistedState();
    state.voiceExplainersByDay[dayKey] = {
      ...(state.voiceExplainersByDay[dayKey] ?? {}),
      [ruleId]: true,
    };
    savePersistedState(state);
    return { ok: true, persisted: true };
  },

  async markVoiceFeatureExplainerSeen(
    featureId: string
  ): Promise<{ ok: boolean; persisted: boolean }> {
    const state = loadPersistedState();
    state.voiceFeatureExplainers[featureId] = true;
    savePersistedState(state);
    return { ok: true, persisted: true };
  },

  getLocalPlayerClaim(): {
    userId: string;
    username: string;
    countryCode?: string | undefined;
    rating: number;
    recentTimes?: number[] | undefined;
  } {
    const { profile } = loadPersistedState();
    return {
      userId: profile.userId,
      username: profile.username,
      ...(profile.countryCode ? { countryCode: profile.countryCode } : {}),
      rating: profile.rating,
      ...(profile.recentTimes.length > 0 ? { recentTimes: profile.recentTimes } : {}),
    };
  },

  recordRemoteMatchOutcome(match: MatchState): void {
    if (match.status !== 'finished') return;
    const state = loadPersistedState();
    const selfId = state.profile.userId;
    if (!match.playerIds.includes(selfId)) return;
    const recorded = state.recordedMatchIds ?? [];
    if (recorded.includes(match.matchId)) return;

    const opp = match.players.find((p) => p.userId !== selfId) ?? match.players[1]!;
    const selfWon = match.winnerUserId === selfId;
    const oppWins = match.scores[opp.userId] ?? 0;

    const selfTimes = match.roundHistory
      .map((rh) => rh.players[selfId]?.validTimeMs)
      .filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0);
    const bestSelfTimeMs = selfTimes.length > 0 ? Math.min(...selfTimes) : null;

    if (match.mode === 'duel-daily') {
      const seriesScore = computeDuelSeriesLeaderboardScore({
        roundHistory: match.roundHistory,
        userId: selfId,
        seriesFormat: match.seriesFormat,
        winnerUserId: match.winnerUserId,
      });
      const leaderboardTimeMs = seriesScore.combinedTimeMs;
      if (bestSelfTimeMs !== null) {
        state.profile.recentTimes = [...state.profile.recentTimes.slice(-9), bestSelfTimeMs];
      }
      if (leaderboardTimeMs !== null) {
        recordModePb(
          state.profile,
          `duel:${match.sequenceMode}`,
          `1v1 · ${match.sequenceMode}`,
          leaderboardTimeMs,
          match.dayKey
        );
      }
      advanceDailyStreakWithFreeze(state.profile, match.dayKey);
      if (selfWon) {
        state.duelDailyWinsByDay[match.dayKey] = true;
        recordLocalHumanWin(state, match.dayKey);
        awardDailyGrandSlam(state, match.dayKey);
        if (leaderboardTimeMs !== null) {
          const prevDuel = state.duelDailyByDay[match.dayKey];
          if (!prevDuel || leaderboardTimeMs < prevDuel.bestMs) {
            state.duelDailyByDay[match.dayKey] = {
              bestMs: leaderboardTimeMs,
              updatedAt: Date.now(),
            };
          }
        }
      }
      recordRecentMatch(state.profile, {
        id: match.matchId,
        mode: 'Daily 1v1',
        result: selfWon ? 'win' : 'loss',
        timeMs: leaderboardTimeMs ?? bestSelfTimeMs,
        opponent: opp.username,
        dayKey: match.dayKey,
        atMs: Date.now(),
      });
    }

    if (match.mode === 'ranked' && !match.unrankedBotFallback) {
      const serverElo = match.eloChanges?.[selfId];
      const beforeRating = state.profile.rating;
      let afterRating: number;
      let eloDelta: number;
      if (serverElo) {
        afterRating = Math.max(100, serverElo.after);
        eloDelta = serverElo.delta;
      } else {
        const eloCalc = calculateRankedEloOutcome({
          playerElo: beforeRating,
          opponentElo: opp.rating,
          won: selfWon,
          matchesPlayed: state.profile.rankedWins + state.profile.rankedLosses,
          isSweepWin: selfWon && oppWins === 0,
          currentWinStreak: state.profile.rankedWinStreak,
          isBot: opp.isBot,
        });
        afterRating = Math.max(100, eloCalc.afterElo);
        eloDelta = afterRating - beforeRating;
      }
      state.profile.rating = afterRating;
      recordEloProgress(state.profile, match.dayKey, eloDelta, afterRating);
      if (selfWon) {
        state.profile.rankedWins += 1;
        state.profile.rankedWinStreak += 1;
        state.profile.bestWinStreak = Math.max(
          state.profile.bestWinStreak ?? 0,
          state.profile.rankedWinStreak
        );
        recordLocalHumanWin(state, match.dayKey);
      } else {
        state.profile.rankedLosses += 1;
        state.profile.rankedWinStreak = 0;
      }
      state.profile.lastRankedAt = Date.now();
      recordRecentMatch(state.profile, {
        id: match.matchId,
        mode: 'Ranked 1v1',
        result: selfWon ? 'win' : 'loss',
        timeMs: bestSelfTimeMs,
        opponent: opp.username,
        eloDelta,
        dayKey: match.dayKey,
        atMs: Date.now(),
      });
    }

    if (match.mode === 'friend') {
      recordRecentMatch(state.profile, {
        id: match.matchId,
        mode: 'Friend 1v1',
        result: selfWon ? 'win' : 'loss',
        timeMs: bestSelfTimeMs,
        opponent: opp.username,
        dayKey: match.dayKey,
        atMs: Date.now(),
      });
    }

    state.recordedMatchIds = [match.matchId, ...recorded].slice(0, 60);
    savePersistedState(state);
  },

  recordRemoteCupOutcome(params: {
    dayKey: string;
    matchId: string;
    roundLabel: string;
    seriesWon: boolean;
    isChampion: boolean;
    opponentName: string;
    bestSplitMs: number | null;
    cup?: CupTournamentView | undefined;
  }): void {
    const state = loadPersistedState();
    const recorded = [...(state.recordedMatchIds ?? [])];
    const matchKey = `cup_match_${params.matchId}`;
    if (!recorded.includes(matchKey)) {
      recordRecentMatch(state.profile, {
        id: params.matchId,
        mode: 'Daily Cup',
        ruleName: params.roundLabel,
        result: params.seriesWon ? 'win' : 'loss',
        timeMs: params.bestSplitMs,
        opponent: params.opponentName,
        dayKey: params.dayKey,
        atMs: Date.now(),
      });
      if (params.seriesWon) {
        recordLocalHumanWin(state, params.dayKey);
      }
      recorded.unshift(matchKey);
    }

    const champKey = `cup_champ_${params.dayKey}`;
    if (params.isChampion && !recorded.includes(champKey)) {
      state.profile.cupWins = (state.profile.cupWins ?? 0) + 1;
      state.profile.cupChampUntil = Date.now() + 24 * 60 * 60 * 1000;
      recorded.unshift(champKey);
    }

    const podiumKey = `cup_podium_${params.dayKey}`;
    if (!recorded.includes(podiumKey) && params.cup) {
      const outcome = getViewerCupCeremonyOutcome(params.cup, state.profile.userId);
      if (
        outcome &&
        (outcome.kind === 'winner' || outcome.kind === 'runner-up' || outcome.kind === 'third')
      ) {
        state.profile.cupPodiums = (state.profile.cupPodiums ?? 0) + 1;
        recorded.unshift(podiumKey);
      }
    }

    state.recordedMatchIds = recorded.slice(0, 60);
    savePersistedState(state);
  },

  getCupSummaryFromView(cup: CupTournamentView): CupSummary {
    return toCupSummary(cup);
  },

  getLocalProfileSnapshot(): PlayerProfile {
    return loadPersistedState().profile;
  },

  restoreLocalProfileSnapshot(incoming: Partial<PlayerProfile>): PlayerProfile {
    const state = loadPersistedState();
    state.profile = {
      ...state.profile,
      ...incoming,
      // Keep valid fields while merging progression cleanly
      rating:
        typeof incoming.rating === 'number' && Number.isFinite(incoming.rating)
          ? incoming.rating
          : state.profile.rating,
      bestStreak: Math.max(state.profile.bestStreak, incoming.bestStreak ?? 0),
      streakFreezes: Math.max(state.profile.streakFreezes ?? 0, incoming.streakFreezes ?? 0),
      grandSlamCount: Math.max(state.profile.grandSlamCount ?? 0, incoming.grandSlamCount ?? 0),
      modePbs: {
        ...(state.profile.modePbs ?? {}),
        ...(incoming.modePbs ?? {}),
      },
      bossBadges: Array.from(
        new Set([...(state.profile.bossBadges ?? []), ...(incoming.bossBadges ?? [])])
      ),
    };
    savePersistedState(state);
    return state.profile;
  },

  getStoredCustomChallengeRaw(idOrCode: string): CustomChallenge | null {
    const state = loadPersistedState();
    if (state.customChallenges[idOrCode]) {
      return state.customChallenges[idOrCode] ?? null;
    }
    const clean = normalizeChallengeJoinCode(idOrCode);
    return (
      Object.values(state.customChallenges).find(
        (c) => normalizeChallengeJoinCode(c.joinCode ?? '') === clean
      ) ?? null
    );
  },

  hydrateCustomChallengeFromServer(challenge: CustomChallenge): CustomChallengeView {
    const state = loadPersistedState();
    state.customChallenges[challenge.id] = challenge;
    savePersistedState(state);
    return buildCustomChallengeView({
      challenge,
      viewerUserId: state.profile.userId,
      remainingDailyQuota: getRemainingCustomQuota(state),
      nowMs: Date.now(),
    });
  },

  mergeServerCustomChallenges(challenges: CustomChallenge[]): void {
    if (!Array.isArray(challenges) || challenges.length === 0) return;
    const state = loadPersistedState();
    let changed = false;
    for (const srv of challenges) {
      if (!srv || !srv.id) continue;
      const local = state.customChallenges[srv.id];
      const srvFreshness = Math.max(srv.editedAt ?? 0, srv.closedAt ?? 0, srv.createdAt ?? 0);
      const localFreshness = local
        ? Math.max(local.editedAt ?? 0, local.closedAt ?? 0, local.createdAt ?? 0)
        : -1;
      if (!local || srvFreshness >= localFreshness || srv.entries.length > local.entries.length) {
        state.customChallenges[srv.id] = srv;
        changed = true;
      }
    }
    if (changed) {
      savePersistedState(state);
    }
  },
};

export {
  buildCustomChallengeSharePayload,
  getDailyMetadata,
  getDuelChallengeByRuleId,
  getSoloChallengeByRuleId,
  ELO_CONFIG,
  ANTI_CHEAT_CONFIG,
  GAME_CONFIG,
  type MatchEmote,
};
