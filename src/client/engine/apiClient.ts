import { getUtcDayKey, getUtcMonthKey } from '../../shared/calendar';
import { computePercentileFaster } from '../../shared/scoring';
import { getDailyTrollVariant } from '../../shared/troll';
import type {
  BoardTabId,
  CupFinishMatchRequest,
  CupFinishMatchResponse,
  CupMatch,
  CupParticipant,
  CupStartMatchResponse,
  CupTournamentView,
  CustomChallengeView,
  FriendRoom,
  FriendRoomCreateRequest,
  GameSettings,
  GhostRun,
  InitPayload,
  InputIntegrityTelemetry,
  KeyLogEntry,
  LeaderboardResponse,
  LivePulseData,
  MatchEmote,
  MatchState,
  MyChallengesResponse,
  PlayerProfile,
  QueueStatusResponse,
  QueueType,
  SoloFinishRequest,
  SoloFinishResponse,
  TrollFinishRequest,
  TrollFinishResponse,
  TwistFinishRequest,
  TwistFinishResponse,
} from '../../shared/types';
import { showToast } from '../utils/toast';
import { localStore, setLocalClockOffsetMs } from './localStore';
import type {
  MatchSubscriptionHandlers,
  RoomSubscriptionHandlers,
} from './remoteMultiplayer';
import { getWebInviteCode } from './webBridge';

type RemoteMultiplayerModule = typeof import('./remoteMultiplayer');

const RAW_ENV_URL =
  typeof import.meta !== 'undefined' &&
  typeof (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_MULTIPLAYER_URL ===
    'string'
    ? (import.meta as { env?: Record<string, string | undefined> }).env!.VITE_MULTIPLAYER_URL!
    : '';

function isRemoteMultiplayerConfigured(): boolean {
  const trimmed = RAW_ENV_URL.trim().replace(/\/+$/, '');
  if (/^(https?|wss?):\/\//i.test(trimmed)) return true;

  const env =
    typeof import.meta !== 'undefined'
      ? (import.meta as { env?: Record<string, unknown> }).env
      : undefined;
  if (!env?.VITEST && env?.PROD) {
    return (
      typeof window !== 'undefined' &&
      typeof window.location?.origin === 'string' &&
      /^https?:\/\//i.test(window.location.origin)
    );
  }
  return false;
}

function isRemoteMatchId(matchId: string): boolean {
  return /^(qm_|qb_|fr_|rm_)/.test(matchId);
}

let cachedRemote: RemoteMultiplayerModule | null = null;
let remoteLoadPromise: Promise<RemoteMultiplayerModule> | null = null;

async function getRemoteMultiplayer(): Promise<RemoteMultiplayerModule> {
  if (cachedRemote) return cachedRemote;
  if (!remoteLoadPromise) {
    remoteLoadPromise = import('./remoteMultiplayer')
      .then((mod) => {
        mod.setOnSessionIdentityRejected(() => localStore.rotateGuestUserId());
        cachedRemote = mod;
        return mod;
      })
      .catch((err) => {
        remoteLoadPromise = null;
        throw err;
      });
  }
  return remoteLoadPromise;
}

const pendingRaceStartReceipts = new Map<string, Promise<void>>();

function registerRemoteRaceStartBestEffort(
  raceId: string,
  boardId: 'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll' | 'sprint',
  dayKey: string
): void {
  if (!isRemoteMultiplayerConfigured()) return;
  const p = (async () => {
    try {
      const rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      await rm.remoteMultiplayer.startRaceReceipt({ raceId, boardId, dayKey }, claim);
      serverReachable = true;
    } catch {
      // Best-effort receipt registration — never block local play
    }
  })();
  pendingRaceStartReceipts.set(raceId, p);
  void p.finally(() => {
    if (pendingRaceStartReceipts.get(raceId) === p) {
      pendingRaceStartReceipts.delete(raceId);
    }
  });
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let serverClockOffsetMs = 0;
let activeQueueKind: QueueType = 'ranked';
let serverReachable = true;
const activeCupBackend = new Map<string, 'server' | 'local'>();
let lastStartedRemoteCupSession: { dayKey: string; matchId: string } | null = null;

function isCupFallbackError(err: unknown, rm: RemoteMultiplayerModule | null): boolean {
  if (!rm) return true;
  if (err instanceof rm.RemoteNetworkError) return true;
  if (err instanceof rm.RemoteHttpError && (err.status === 404 || err.status >= 500)) {
    return true;
  }
  return false;
}

export async function syncServerClock(serverNowMs?: number): Promise<void> {
  if (typeof serverNowMs === 'number' && Number.isFinite(serverNowMs)) {
    serverClockOffsetMs = serverNowMs - Date.now();
    setLocalClockOffsetMs(serverClockOffsetMs);
  }
}

export function getServerNowMs(): number {
  return Date.now() + serverClockOffsetMs;
}

export function isLiveMultiplayerActive(): boolean {
  return isRemoteMultiplayerConfigured() && serverReachable;
}

async function syncProfileToD1BestEffort(): Promise<void> {
  if (!isRemoteMultiplayerConfigured()) return;
  try {
    const rm = await getRemoteMultiplayer();
    const profile = localStore.getLocalProfileSnapshot();
    const claim = localStore.getLocalPlayerClaim();
    await rm.remoteMultiplayer.syncProfile(
      {
        username: profile.username,
        countryCode: profile.countryCode,
      },
      claim
    );
    serverReachable = true;
  } catch {
    // Never interrupt local play if server is unreachable
  }
}

async function syncCustomChallengeToD1BestEffort(challengeId: string): Promise<void> {
  if (!isRemoteMultiplayerConfigured()) return;
  const raw = localStore.getStoredCustomChallengeRaw(challengeId);
  if (!raw) return;
  try {
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    if (raw.hostUserId !== claim.userId) return;
    await rm.remoteMultiplayer.saveCustomChallenge(raw, claim);
  } catch {
    // Best-effort cross-device sync
  }
}

async function hydrateMyCustomChallengesBestEffort(): Promise<void> {
  if (!isRemoteMultiplayerConfigured()) return;
  try {
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    const res = await rm.remoteMultiplayer.fetchMyCustomChallenges(claim);
    if (res?.challenges?.length) {
      localStore.mergeServerCustomChallenges(res.challenges);
    }
  } catch {
    // Offline fallback
  }
}

function handleMatchSideEffects(match: MatchState, serverNow?: number): void {
  if (serverNow !== undefined) {
    void syncServerClock(serverNow);
  }
  if (match.status === 'finished') {
    localStore.recordRemoteMatchOutcome(match);
    // Ranked Elo, daily wins, and Daily 1v1 scores are persisted authoritatively by MatchDO in D1.
    void syncProfileToD1BestEffort();
  }
}

/**
 * Standalone public web API adapter:
 * - Uses Cloudflare Worker + Durable Objects + D1 (`remoteMultiplayer`) for live 1v1,
 *   Friend Rooms, global Daily/Ranked/Sprint leaderboards, profile sync, and cross-device
 *   Custom Challenges when `VITE_MULTIPLAYER_URL` is configured.
 * - Seamlessly falls back to `localStore` if offline or running local unit tests.
 */
export const apiClient = {
  ...localStore,

  async getInit(postDataChallengeId?: string | null): Promise<InitPayload> {
    const base = await localStore.getInit(postDataChallengeId);
    if (!isRemoteMultiplayerConfigured()) return base;

    void syncProfileToD1BestEffort();

    // Hydrate cross-device Custom Challenge from D1 when opened via ?c=CODE or challengeId
    const inviteCode = postDataChallengeId ?? getWebInviteCode();
    let hydratedChallenge = base.customChallenge;
    if (!hydratedChallenge && inviteCode && inviteCode.length >= 6) {
      try {
        const rm = await getRemoteMultiplayer();
        const remote = await rm.remoteMultiplayer.fetchCustomChallenge(inviteCode);
        if (remote?.challenge) {
          hydratedChallenge = localStore.hydrateCustomChallengeFromServer(remote.challenge);
        }
      } catch {
        // Not a challenge code (could be a 5-char Friend Room code) or offline
      }
    }

    // Hydrate global leaderboards + live Daily Cup state from Worker
    try {
      const rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      const [boardsSettled, cupSettled] = await Promise.allSettled([
        rm.remoteMultiplayer.fetchGlobalBoards(
          {
            dayKey: base.postDayKey,
            monthKey: getUtcMonthKey(base.postDayKey),
            scope: 'world',
            countryCode: base.profile?.countryCode,
            userId: base.profile?.userId,
          },
          claim
        ),
        rm.remoteMultiplayer.fetchCupState(base.postDayKey, claim),
      ]);

      let nextBoards = base.boards;
      if (boardsSettled.status === 'fulfilled') {
        serverReachable = true;
        void syncServerClock(boardsSettled.value.serverNow);
        nextBoards = boardsSettled.value.boards;
      }

      let nextCupSummary = base.cupSummary;
      if (cupSettled.status === 'fulfilled' && cupSettled.value?.cup) {
        serverReachable = true;
        void syncServerClock(cupSettled.value.serverNow);
        nextCupSummary = localStore.getCupSummaryFromView(cupSettled.value.cup);
      }

      return {
        ...base,
        boards: nextBoards,
        cupSummary: nextCupSummary,
        ...(hydratedChallenge ? { customChallenge: hydratedChallenge } : {}),
      };
    } catch {
      return hydratedChallenge ? { ...base, customChallenge: hydratedChallenge } : base;
    }
  },

  async getBoards(dayKey: string): Promise<Record<BoardTabId, LeaderboardResponse>> {
    if (isRemoteMultiplayerConfigured()) {
      try {
        const rm = await getRemoteMultiplayer();
        const profile = localStore.getLocalProfileSnapshot();
        const claim = localStore.getLocalPlayerClaim();
        const res = await rm.remoteMultiplayer.fetchGlobalBoards(
          {
            dayKey,
            monthKey: dayKey.slice(0, 7),
            scope: 'world',
            countryCode: profile.countryCode,
            userId: profile.userId,
          },
          claim
        );
        serverReachable = true;
        return res.boards;
      } catch {
        // Fall through to localStore
      }
    }
    return localStore.getBoards(dayKey);
  },

  async getScopedBoard(
    params: Parameters<typeof localStore.getScopedBoard>[0]
  ): Promise<LeaderboardResponse> {
    if (isRemoteMultiplayerConfigured()) {
      try {
        const rm = await getRemoteMultiplayer();
        const profile = localStore.getLocalProfileSnapshot();
        const claim = localStore.getLocalPlayerClaim();
        const dayKey = params.dayKey || getUtcDayKey();
        const monthKey = dayKey.slice(0, 7);
        const res = await rm.remoteMultiplayer.fetchGlobalBoards(
          {
            dayKey,
            monthKey,
            scope: params.scope,
            countryCode: params.filter ?? profile.countryCode,
            userId: profile.userId,
          },
          claim
        );
        serverReachable = true;
        return res.boards[params.tab];
      } catch {
        // Fall through to localStore
      }
    }
    return localStore.getScopedBoard(params);
  },

  async updatePlayerName(rawName: string): Promise<{ profile: PlayerProfile }> {
    const res = await localStore.updatePlayerName(rawName);
    await syncProfileToD1BestEffort();
    return res;
  },

  async updateCountry(
    countryCode: string
  ): Promise<{ profile: PlayerProfile; standing: import('../../shared/types').RankedStanding }> {
    const res = await localStore.updateCountry(countryCode);
    await syncProfileToD1BestEffort();
    return res;
  },

  async startRace(
    body: Parameters<typeof localStore.startRace>[0]
  ): ReturnType<typeof localStore.startRace> {
    const res = await localStore.startRace(body);
    if (!body.isBeatChallenge) {
      const boardId = body.mode === 'sprint' ? 'sprint' : 'today-solo';
      registerRemoteRaceStartBestEffort(res.raceId, boardId, res.dayKey);
    }
    return res;
  },

  async startTwist(
    dayKey?: string
  ): ReturnType<typeof localStore.startTwist> {
    const res = await localStore.startTwist(dayKey);
    registerRemoteRaceStartBestEffort(res.raceId, 'today-twist', res.dayKey);
    return res;
  },

  async startTroll(
    dayKey?: string,
    variantId?: Parameters<typeof localStore.startTroll>[1]
  ): ReturnType<typeof localStore.startTroll> {
    const res = await localStore.startTroll(dayKey, variantId);
    const isDailyVariant = !variantId || variantId === getDailyTrollVariant(res.dayKey).id;
    if (isDailyVariant) {
      registerRemoteRaceStartBestEffort(res.raceId, 'today-troll', res.dayKey);
    }
    return res;
  },

  async finishSoloRace(body: SoloFinishRequest): Promise<SoloFinishResponse> {
    const soloMeta = localStore.getActiveSoloRaceMeta(body.raceId);
    const res = await localStore.finishSoloRace(body);
    const hasSubmittableScore =
      res.timeMs !== null || (Boolean(res.countdownSprint) && (res.lettersCount ?? 0) >= 1);
    if (
      isRemoteMultiplayerConfigured() &&
      res.accepted &&
      !res.unverified &&
      hasSubmittableScore &&
      !res.isPractice &&
      !body.practiceGuideUsed &&
      !soloMeta?.isBeatChallenge
    ) {
      const profile = localStore.getLocalProfileSnapshot();
      const dayKey = getUtcDayKey();
      const boardId = body.mode === 'sprint' ? 'sprint' : 'today-solo';
      try {
        const pendingReceipt = pendingRaceStartReceipts.get(body.raceId);
        if (pendingReceipt) await pendingReceipt;
        const rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        await rm.remoteMultiplayer.submitGlobalScore(
          {
            username: profile.username,
            countryCode: profile.countryCode,
            raceId: body.raceId,
            boardId,
            dayKey,
            monthKey: dayKey.slice(0, 7),
            keyLog: body.keyLog,
            inputMode: body.inputMode,
            inputIntegrity: body.inputIntegrity,
            falseStarted: body.falseStarted,
          },
          claim
        );
        const boardsRes = await rm.remoteMultiplayer.fetchGlobalBoards(
          {
            dayKey,
            monthKey: dayKey.slice(0, 7),
            scope: 'world',
            countryCode: profile.countryCode,
            userId: profile.userId,
          },
          claim
        );
        const remoteBoard = boardsRes.boards[boardId];
        if (remoteBoard) {
          const nextRank = remoteBoard.currentUserRow?.rank ?? res.rank;
          const nextTotal = remoteBoard.totalPlayers;
          return {
            ...res,
            updatedBoard: remoteBoard,
            rank: nextRank,
            totalPlayers: nextTotal,
            percentileFaster:
              res.passed && nextRank !== null && nextTotal > 0
                ? computePercentileFaster(nextRank, nextTotal)
                : res.percentileFaster,
          };
        }
      } catch {
        // Best-effort global sync — never block local finish
      }
    }
    return res;
  },

  async finishTwist(body: TwistFinishRequest): Promise<TwistFinishResponse> {
    const res = await localStore.finishTwist(body);
    if (
      isRemoteMultiplayerConfigured() &&
      res.accepted &&
      !res.unverified &&
      res.timeMs !== null &&
      !res.isPractice &&
      !body.practiceGuideUsed
    ) {
      const profile = localStore.getLocalProfileSnapshot();
      const dayKey = getUtcDayKey();
      try {
        const pendingReceipt = pendingRaceStartReceipts.get(body.raceId);
        if (pendingReceipt) await pendingReceipt;
        const rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        await rm.remoteMultiplayer.submitGlobalScore(
          {
            username: profile.username,
            countryCode: profile.countryCode,
            raceId: body.raceId,
            boardId: 'today-twist',
            dayKey,
            monthKey: dayKey.slice(0, 7),
            keyLog: body.keyLog,
            inputMode: body.inputMode,
            inputIntegrity: body.inputIntegrity,
            falseStarted: body.falseStarted,
          },
          claim
        );
        const boardsRes = await rm.remoteMultiplayer.fetchGlobalBoards(
          {
            dayKey,
            monthKey: dayKey.slice(0, 7),
            scope: 'world',
            countryCode: profile.countryCode,
            userId: profile.userId,
          },
          claim
        );
        const remoteBoard = boardsRes.boards['today-twist'];
        if (remoteBoard) {
          return {
            ...res,
            rank: remoteBoard.currentUserRow?.rank ?? res.rank,
            totalPlayers: remoteBoard.totalPlayers,
          };
        }
      } catch {
        // Best-effort global sync
      }
    }
    return res;
  },

  async finishTroll(body: TrollFinishRequest): Promise<TrollFinishResponse> {
    const res = await localStore.finishTroll(body);
    if (
      isRemoteMultiplayerConfigured() &&
      res.accepted &&
      !res.unverified &&
      !res.isPractice &&
      res.timeMs !== null
    ) {
      const profile = localStore.getLocalProfileSnapshot();
      const dayKey = getUtcDayKey();
      try {
        const pendingReceipt = pendingRaceStartReceipts.get(body.raceId);
        if (pendingReceipt) await pendingReceipt;
        const rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        await rm.remoteMultiplayer.submitGlobalScore(
          {
            username: profile.username,
            countryCode: profile.countryCode,
            raceId: body.raceId,
            boardId: 'today-troll',
            dayKey,
            monthKey: dayKey.slice(0, 7),
            keyLog: body.keyLog,
            inputMode: body.inputMode,
            inputIntegrity: body.inputIntegrity,
            falseStarted: body.falseStarted,
          },
          claim
        );
        const boardsRes = await rm.remoteMultiplayer.fetchGlobalBoards(
          {
            dayKey,
            monthKey: dayKey.slice(0, 7),
            scope: 'world',
            countryCode: profile.countryCode,
            userId: profile.userId,
          },
          claim
        );
        const remoteBoard = boardsRes.boards['today-troll'];
        if (remoteBoard) {
          return {
            ...res,
            rank: remoteBoard.currentUserRow?.rank ?? res.rank,
            totalPlayers: remoteBoard.totalPlayers,
          };
        }
      } catch {
        // Best-effort global sync
      }
    }
    return res;
  },

  async getCupState(dayKey?: string): Promise<CupTournamentView> {
    const dk = dayKey ?? getUtcDayKey();
    if (isRemoteMultiplayerConfigured()) {
      let rm: RemoteMultiplayerModule | null = null;
      try {
        rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        const res = await rm.remoteMultiplayer.fetchCupState(dk, claim);
        serverReachable = true;
        void syncServerClock(res.serverNow);
        return res.cup;
      } catch (err) {
        if (!isCupFallbackError(err, rm)) throw err;
      }
    }
    return localStore.getCupState(dk);
  },

  async joinCup(dayKey?: string): Promise<CupTournamentView> {
    const dk = dayKey ?? getUtcDayKey();
    if (isRemoteMultiplayerConfigured()) {
      let rm: RemoteMultiplayerModule | null = null;
      try {
        rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        const res = await rm.remoteMultiplayer.joinCup(dk, claim);
        serverReachable = true;
        void syncServerClock(res.serverNow);
        return res.cup;
      } catch (err) {
        if (!isCupFallbackError(err, rm)) throw err;
      }
    }
    return localStore.joinCup(dk);
  },

  async startCupMatch(matchId: string, dayKey?: string): Promise<CupStartMatchResponse> {
    const dk = dayKey ?? getUtcDayKey();
    const key = `${dk}:${matchId}`;
    if (isRemoteMultiplayerConfigured()) {
      let rm: RemoteMultiplayerModule | null = null;
      try {
        rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        const session = await rm.remoteMultiplayer.startCupMatch(dk, matchId, claim);
        serverReachable = true;
        activeCupBackend.set(key, 'server');
        lastStartedRemoteCupSession = { dayKey: dk, matchId };
        return session;
      } catch (err) {
        if (!isCupFallbackError(err, rm)) throw err;
      }
    }
    activeCupBackend.set(key, 'local');
    return localStore.startCupMatch(matchId, dk);
  },

  async getCupMatchState(
    matchId: string,
    dayKey?: string
  ): Promise<{ session: CupStartMatchResponse; serverNow: number }> {
    const dk = dayKey ?? getUtcDayKey();
    const key = `${dk}:${matchId}`;
    if (isRemoteMultiplayerConfigured() && activeCupBackend.get(key) !== 'local') {
      let rm: RemoteMultiplayerModule | null = null;
      try {
        rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        const res = await rm.remoteMultiplayer.getCupMatchState(dk, matchId, claim);
        void syncServerClock(res.serverNow);
        return res;
      } catch (err) {
        if (!isCupFallbackError(err, rm)) throw err;
      }
    }
    return localStore.getCupMatchState(matchId, dk);
  },

  async readyCupMatch(
    matchId: string,
    dayKey?: string
  ): Promise<{ session: CupStartMatchResponse; serverNow: number }> {
    const dk = dayKey ?? getUtcDayKey();
    const key = `${dk}:${matchId}`;
    if (isRemoteMultiplayerConfigured() && activeCupBackend.get(key) !== 'local') {
      let rm: RemoteMultiplayerModule | null = null;
      try {
        rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        const res = await rm.remoteMultiplayer.readyCupMatch(dk, matchId, claim);
        void syncServerClock(res.serverNow);
        return res;
      } catch (err) {
        if (!isCupFallbackError(err, rm)) throw err;
      }
    }
    return localStore.readyCupMatch(matchId, dk);
  },

  async startCupRound(
    matchId: string,
    round: number,
    dayKey?: string
  ): Promise<{ session: CupStartMatchResponse; serverNow: number }> {
    const dk = dayKey ?? getUtcDayKey();
    const key = `${dk}:${matchId}`;
    if (isRemoteMultiplayerConfigured() && activeCupBackend.get(key) !== 'local') {
      let rm: RemoteMultiplayerModule | null = null;
      try {
        rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        const res = await rm.remoteMultiplayer.startCupRound(dk, matchId, round, claim);
        void syncServerClock(res.serverNow);
        return res;
      } catch (err) {
        if (!isCupFallbackError(err, rm)) throw err;
      }
    }
    return localStore.startCupRound(matchId, round, dk);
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
    const key = `${body.dayKey}:${body.matchId}`;
    if (isRemoteMultiplayerConfigured() && activeCupBackend.get(key) !== 'local') {
      let rm: RemoteMultiplayerModule | null = null;
      try {
        rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        const res = await rm.remoteMultiplayer.finishCupRound(body, claim);
        void syncServerClock(res.serverNow);
        if (res.finished && res.finishResponse) {
          activeCupBackend.delete(key);
          if (lastStartedRemoteCupSession?.matchId === body.matchId) {
            lastStartedRemoteCupSession = null;
          }
          const bestSplit = (res.session.roundResults ?? [])
            .map((rr) => rr.playerTimeMs)
            .filter((t): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0)
            .sort((a, b) => a - b)[0] ?? null;
          localStore.recordRemoteCupOutcome({
            dayKey: body.dayKey,
            matchId: body.matchId,
            roundLabel: res.finishResponse.match.roundLabel,
            seriesWon: Boolean(res.finishResponse.seriesWon),
            isChampion: res.finishResponse.isChampion,
            opponentName: res.session.opponent.username,
            bestSplitMs: bestSplit,
            cup: res.finishResponse.cup,
          });
          if (res.finishResponse.isChampion || res.finishResponse.seriesWon) {
            // Cup wins are incremented authoritatively by CupDO in D1.
            void syncProfileToD1BestEffort();
          }
        }
        return res;
      } catch (err) {
        if (!isCupFallbackError(err, rm)) throw err;
      }
    }
    const localRes = await localStore.finishCupRound(body);
    if (localRes.finished) activeCupBackend.delete(key);
    return localRes;
  },

  async abandonCupMatch(matchId?: string, dayKey?: string): Promise<{ ok: boolean }> {
    const dk = dayKey ?? lastStartedRemoteCupSession?.dayKey ?? getUtcDayKey();
    const targetMatchId = matchId ?? lastStartedRemoteCupSession?.matchId;
    const key = targetMatchId ? `${dk}:${targetMatchId}` : null;
    if (
      isRemoteMultiplayerConfigured() &&
      (!key || activeCupBackend.get(key) === 'server') &&
      (targetMatchId || lastStartedRemoteCupSession)
    ) {
      let rm: RemoteMultiplayerModule | null = null;
      try {
        rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        const res = await rm.remoteMultiplayer.abandonCupMatch(dk, targetMatchId, claim);
        if (key) activeCupBackend.delete(key);
        if (!targetMatchId || lastStartedRemoteCupSession?.matchId === targetMatchId) {
          lastStartedRemoteCupSession = null;
        }
        return res;
      } catch (err) {
        if (!isCupFallbackError(err, rm)) throw err;
      }
    }
    if (key) activeCupBackend.delete(key);
    if (!targetMatchId || lastStartedRemoteCupSession?.matchId === targetMatchId) {
      lastStartedRemoteCupSession = null;
    }
    return localStore.abandonCupMatch(targetMatchId);
  },

  async getCupWatch(
    matchId: string,
    dayKey?: string
  ): Promise<{ ok: true; match: CupMatch; champion: CupParticipant | null; serverNow: number }> {
    const dk = dayKey ?? getUtcDayKey();
    if (isRemoteMultiplayerConfigured()) {
      let rm: RemoteMultiplayerModule | null = null;
      try {
        rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        const res = await rm.remoteMultiplayer.getCupWatch(dk, matchId, claim);
        void syncServerClock(res.serverNow);
        return res;
      } catch (err) {
        if (!isCupFallbackError(err, rm)) throw err;
      }
    }
    return localStore.getCupWatch(matchId, dk);
  },

  async finishCupMatch(body: CupFinishMatchRequest): Promise<CupFinishMatchResponse> {
    const res = await localStore.finishCupMatch(body);
    if (isRemoteMultiplayerConfigured()) {
      void syncProfileToD1BestEffort();
    }
    return res;
  },

  async createCustomChallenge(
    body: Parameters<typeof localStore.createCustomChallenge>[0]
  ): ReturnType<typeof localStore.createCustomChallenge> {
    const res = await localStore.createCustomChallenge(body);
    await syncCustomChallengeToD1BestEffort(res.challengeId);
    return res;
  },

  async confirmCustomHostGhost(
    body: Parameters<typeof localStore.confirmCustomHostGhost>[0]
  ): ReturnType<typeof localStore.confirmCustomHostGhost> {
    const res = await localStore.confirmCustomHostGhost(body);
    await syncCustomChallengeToD1BestEffort(body.challengeId);
    return res;
  },

  async editCustomChallenge(
    body: Parameters<typeof localStore.editCustomChallenge>[0]
  ): ReturnType<typeof localStore.editCustomChallenge> {
    const res = await localStore.editCustomChallenge(body);
    await syncCustomChallengeToD1BestEffort(res.challengeId);
    return res;
  },

  async closeCustomChallenge(
    challengeId: string
  ): ReturnType<typeof localStore.closeCustomChallenge> {
    const res = await localStore.closeCustomChallenge(challengeId);
    await syncCustomChallengeToD1BestEffort(challengeId);
    return res;
  },

  async startLiveCustomChallenge(
    challengeId: string
  ): ReturnType<typeof localStore.startLiveCustomChallenge> {
    const res = await localStore.startLiveCustomChallenge(challengeId);
    await syncCustomChallengeToD1BestEffort(challengeId);
    return res;
  },

  async publishCustomChallengePost(
    body: Parameters<typeof localStore.publishCustomChallengePost>[0]
  ): ReturnType<typeof localStore.publishCustomChallengePost> {
    const res = await localStore.publishCustomChallengePost(body);
    await syncCustomChallengeToD1BestEffort(body.challengeId);
    return res;
  },

  async decideCustomChallenge(
    body: Parameters<typeof localStore.decideCustomChallenge>[0]
  ): ReturnType<typeof localStore.decideCustomChallenge> {
    const res = await localStore.decideCustomChallenge(body);
    if (isRemoteMultiplayerConfigured()) {
      const raw = localStore.getStoredCustomChallengeRaw(body.challengeId);
      const targetPart = raw?.participants?.[body.targetUserId];
      if (raw && targetPart) {
        try {
          const rm = await getRemoteMultiplayer();
          const claim = localStore.getLocalPlayerClaim();
          await rm.remoteMultiplayer.saveCustomChallenge(raw, claim);
        } catch {
          // Best-effort sync
        }
      }
    }
    return res;
  },

  async getMyChallenges(): Promise<MyChallengesResponse> {
    await hydrateMyCustomChallengesBestEffort();
    return localStore.getMyChallenges();
  },

  async getCustomQuota(): Promise<{ remainingDailyQuota: number }> {
    await hydrateMyCustomChallengesBestEffort();
    return localStore.getCustomQuota();
  },

  async getCustomChallenge(id: string): Promise<{ view: CustomChallengeView }> {
    if (isRemoteMultiplayerConfigured()) {
      try {
        const rm = await getRemoteMultiplayer();
        const remote = await rm.remoteMultiplayer.fetchCustomChallenge(id);
        if (remote?.challenge) {
          return { view: localStore.hydrateCustomChallengeFromServer(remote.challenge) };
        }
      } catch {
        // Fall through to localStore
      }
    }
    return localStore.getCustomChallenge(id);
  },

  async getCustomChallengeByCode(code: string): Promise<{ view: CustomChallengeView }> {
    if (isRemoteMultiplayerConfigured()) {
      try {
        const rm = await getRemoteMultiplayer();
        const remote = await rm.remoteMultiplayer.fetchCustomChallenge(code);
        if (remote?.challenge) {
          return { view: localStore.hydrateCustomChallengeFromServer(remote.challenge) };
        }
      } catch {
        // Fall through to localStore
      }
    }
    return localStore.getCustomChallengeByCode(code);
  },

  async joinCustomChallenge(
    challengeId: string
  ): ReturnType<typeof localStore.joinCustomChallenge> {
    const res = await localStore.joinCustomChallenge(challengeId);
    if (isRemoteMultiplayerConfigured()) {
      const raw = localStore.getStoredCustomChallengeRaw(challengeId);
      const profile = localStore.getLocalProfileSnapshot();
      const participant = raw?.participants?.[profile.userId];
      if (raw && participant) {
        try {
          const rm = await getRemoteMultiplayer();
          const claim = localStore.getLocalPlayerClaim();
          await rm.remoteMultiplayer.syncCustomChallengeAttempt(
            challengeId,
            { participant },
            claim
          );
        } catch {
          // Best-effort sync
        }
      }
    }
    return res;
  },

  async finishCustomChallenge(
    body: Parameters<typeof localStore.finishCustomChallenge>[0]
  ): ReturnType<typeof localStore.finishCustomChallenge> {
    const res = await localStore.finishCustomChallenge(body);
    if (isRemoteMultiplayerConfigured() && !body.deferHostLock) {
      const challengeId = res.view?.challenge?.id;
      const raw = challengeId ? localStore.getStoredCustomChallengeRaw(challengeId) : null;
      const profile = localStore.getLocalProfileSnapshot();
      const myEntry = raw?.entries.find((e) => e.userId === profile.userId);
      if (challengeId && raw && myEntry) {
        try {
          const rm = await getRemoteMultiplayer();
          const claim = localStore.getLocalPlayerClaim();
          if (raw.hostUserId === profile.userId) {
            await rm.remoteMultiplayer.saveCustomChallenge(raw, claim);
          } else {
            await rm.remoteMultiplayer.syncCustomChallengeAttempt(
              challengeId,
              {
                entry: myEntry,
                keyLog: body.keyLog,
                inputMode: body.inputMode,
                inputIntegrity: body.inputIntegrity,
                falseStarted: body.falseStarted,
              },
              claim
            );
          }
        } catch {
          // Best-effort sync
        }
      }
    }
    return res;
  },

  async saveRoomGhost(
    body: Parameters<typeof localStore.saveRoomGhost>[0]
  ): ReturnType<typeof localStore.saveRoomGhost> {
    const res = await localStore.saveRoomGhost(body);
    if (isRemoteMultiplayerConfigured()) {
      try {
        const rm = await getRemoteMultiplayer();
        const claim = localStore.getLocalPlayerClaim();
        await rm.remoteMultiplayer.saveRoomGhost(
          body.code,
          {
            timeMs: res.ghost.totalMs,
            offsetsMs: res.ghost.offsetsMs,
            username: claim.username,
          },
          claim
        );
      } catch {
        // Best-effort remote room ghost sync
      }
    }
    return res;
  },

  async getRoomGhostMatch(
    body: Parameters<typeof localStore.getRoomGhostMatch>[0]
  ): ReturnType<typeof localStore.getRoomGhostMatch> {
    if (isRemoteMultiplayerConfigured() && body.code) {
      try {
        const rm = await getRemoteMultiplayer();
        const status = await rm.remoteMultiplayer.getRoomStatus(body.code);
        const remoteGhost: GhostRun | undefined = status.room?.hostGhost ?? status.room?.guestGhost;
        if (remoteGhost) {
          return {
            ghost: remoteGhost,
            hasRealGhost: true,
            taunts: status.room?.taunts,
          };
        }
      } catch {
        // Fall through to localStore
      }
    }
    return localStore.getRoomGhostMatch(body);
  },

  isLiveMultiplayerActive,

  isMatchRealtimeConnected(matchId: string): boolean {
    return isRemoteMatchId(matchId) && Boolean(cachedRemote?.isMatchSocketConnected(matchId));
  },

  isRoomRealtimeConnected(code: string): boolean {
    return isLiveMultiplayerActive() && Boolean(cachedRemote?.isRoomSocketConnected(code));
  },

  trySendMatchWsPing(matchId: string): boolean {
    return isRemoteMatchId(matchId) && Boolean(cachedRemote?.trySendWsPing(matchId));
  },

  subscribeRoom(code: string, handlers: RoomSubscriptionHandlers): () => void {
    if (!isLiveMultiplayerActive()) return () => undefined;
    const claim = localStore.getLocalPlayerClaim();
    const wrappedHandlers: RoomSubscriptionHandlers = {
      onMatched: (match, serverNow) => {
        void syncServerClock(serverNow);
        handlers.onMatched(match, serverNow);
      },
    };
    if (cachedRemote) {
      return cachedRemote.subscribeRemoteRoom(code, claim, wrappedHandlers);
    }
    let disposed = false;
    let unsub: (() => void) | null = null;
    void getRemoteMultiplayer()
      .then((rm) => {
        if (!disposed) {
          unsub = rm.subscribeRemoteRoom(code, claim, wrappedHandlers);
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unsub?.();
    };
  },

  subscribeMatch(matchId: string, handlers: MatchSubscriptionHandlers): () => void {
    if (!isRemoteMultiplayerConfigured() || !isRemoteMatchId(matchId)) {
      return () => undefined;
    }
    const claim = localStore.getLocalPlayerClaim();
    const wrappedHandlers: MatchSubscriptionHandlers = {
      onMatch: (match, serverNow) => {
        handleMatchSideEffects(match, serverNow);
        handlers.onMatch?.(match, serverNow);
      },
      onProgress: handlers.onProgress,
      onEmote: handlers.onEmote,
      onRematch: (rematchMatch, parentMatch, serverNow) => {
        handleMatchSideEffects(parentMatch, serverNow);
        handlers.onRematch?.(rematchMatch, parentMatch, serverNow);
      },
    };
    if (cachedRemote) {
      return cachedRemote.subscribeRemoteMatch(matchId, claim, wrappedHandlers);
    }
    let disposed = false;
    let unsub: (() => void) | null = null;
    void getRemoteMultiplayer()
      .then((rm) => {
        if (!disposed) {
          unsub = rm.subscribeRemoteMatch(matchId, claim, wrappedHandlers);
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unsub?.();
    };
  },

  async joinQueue(
    queue: QueueType,
    opts?: { away?: boolean | undefined }
  ): Promise<QueueStatusResponse> {
    activeQueueKind = queue;
    if (!isRemoteMultiplayerConfigured()) {
      return localStore.joinQueue(queue, opts);
    }
    let rm: RemoteMultiplayerModule | null = null;
    try {
      rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      const res = await rm.remoteMultiplayer.joinQueue(queue, claim, opts);
      serverReachable = true;
      if (res.match) handleMatchSideEffects(res.match);
      return res;
    } catch (err) {
      if (rm && err instanceof rm.RemoteNetworkError) {
        serverReachable = false;
        showToast('Multiplayer server unreachable — matching with Smart Bot locally.');
        return localStore.joinQueue(queue, opts);
      }
      throw err;
    }
  },

  async getQueueStatus(opts?: { away?: boolean | undefined }): Promise<QueueStatusResponse> {
    if (!isRemoteMultiplayerConfigured() || !serverReachable) {
      return localStore.getQueueStatus(opts);
    }
    let rm: RemoteMultiplayerModule | null = null;
    try {
      rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      const res = await rm.remoteMultiplayer.getQueueStatus(claim, opts);
      if (res.match) handleMatchSideEffects(res.match);
      return res;
    } catch (err) {
      if (rm && err instanceof rm.RemoteNetworkError) {
        serverReachable = false;
        return localStore.getQueueStatus(opts);
      }
      throw err;
    }
  },

  leaveQueueKeepalive(): void {
    void localStore.leaveQueue().catch(() => undefined);
    if (isRemoteMultiplayerConfigured() && serverReachable && cachedRemote) {
      cachedRemote.remoteMultiplayer.leaveQueueKeepalive();
    }
  },

  async acceptBotMatch(): Promise<{ match: MatchState }> {
    if (!isRemoteMultiplayerConfigured() || !serverReachable) {
      return localStore.acceptBotMatch();
    }
    let rm: RemoteMultiplayerModule | null = null;
    try {
      rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      const res = await rm.remoteMultiplayer.acceptBotMatch(activeQueueKind, claim);
      handleMatchSideEffects(res.match);
      return res;
    } catch (err) {
      if (rm && err instanceof rm.RemoteNetworkError) {
        serverReachable = false;
        return localStore.acceptBotMatch();
      }
      throw err;
    }
  },

  async leaveQueue(): Promise<{ ok: boolean }> {
    if (!isRemoteMultiplayerConfigured() || !serverReachable) {
      return localStore.leaveQueue();
    }
    try {
      const rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      return await rm.remoteMultiplayer.leaveQueue(claim);
    } catch {
      return localStore.leaveQueue();
    }
  },

  async createRoom(body: FriendRoomCreateRequest): Promise<FriendRoom> {
    if (!isRemoteMultiplayerConfigured()) {
      return localStore.createRoom(body);
    }
    let rm: RemoteMultiplayerModule | null = null;
    try {
      rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      const room = await rm.remoteMultiplayer.createRoom(body, claim);
      serverReachable = true;
      return room;
    } catch (err) {
      if (rm && err instanceof rm.RemoteNetworkError) {
        serverReachable = false;
        showToast('Multiplayer server offline — opened local ghost room instead.');
        return localStore.createRoom(body);
      }
      throw err;
    }
  },

  async getRoomStatus(
    code: string
  ): Promise<{ room: FriendRoom | null; match: MatchState | null }> {
    if (!isRemoteMultiplayerConfigured()) {
      return localStore.getRoomStatus(code);
    }
    let rm: RemoteMultiplayerModule | null = null;
    try {
      rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      const res = await rm.remoteMultiplayer.getRoomStatus(code, claim);
      serverReachable = true;
      if (res.match) handleMatchSideEffects(res.match);
      return res;
    } catch (err) {
      if (rm && err instanceof rm.RemoteNetworkError) {
        serverReachable = false;
        return localStore.getRoomStatus(code);
      }
      throw err;
    }
  },

  async joinRoom(code: string): Promise<{ match: MatchState }> {
    if (!isRemoteMultiplayerConfigured()) {
      return localStore.joinRoom(code);
    }
    let rm: RemoteMultiplayerModule | null = null;
    try {
      rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      const res = await rm.remoteMultiplayer.joinRoom(code, claim);
      serverReachable = true;
      handleMatchSideEffects(res.match);
      return res;
    } catch (err) {
      if (rm && err instanceof rm.RemoteNetworkError) {
        serverReachable = false;
        throw new Error(
          'Could not reach multiplayer server — check your internet connection or race a Friend Ghost.',
          { cause: err }
        );
      }
      throw err;
    }
  },

  async leaveRoom(code: string): Promise<{ ok: boolean }> {
    if (!isRemoteMultiplayerConfigured() || !serverReachable) {
      return { ok: true };
    }
    try {
      const rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      return await rm.remoteMultiplayer.leaveRoom(code, claim);
    } catch {
      return { ok: true };
    }
  },

  async getMatchState(matchId: string): Promise<{ match: MatchState; serverNow: number }> {
    if (!isRemoteMatchId(matchId)) {
      return localStore.getMatchState(matchId);
    }
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    const res = await rm.remoteMultiplayer.getMatchState(matchId, claim);
    handleMatchSideEffects(res.match, res.serverNow);
    return res;
  },

  async readyMatch(matchId: string): Promise<{ match: MatchState; serverNow: number }> {
    if (!isRemoteMatchId(matchId)) {
      return localStore.readyMatch(matchId);
    }
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    const res = await rm.remoteMultiplayer.readyMatch(matchId, claim);
    handleMatchSideEffects(res.match, res.serverNow);
    return res;
  },

  async setMatchPresence(
    matchId: string,
    hidden: boolean
  ): Promise<{ match: MatchState; serverNow: number }> {
    if (!isRemoteMatchId(matchId)) {
      return localStore.setMatchPresence(matchId, hidden);
    }
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    const res = await rm.remoteMultiplayer.setMatchPresence(matchId, hidden, claim);
    handleMatchSideEffects(res.match, res.serverNow);
    return res;
  },

  async sendProgress(matchId: string, index: number): Promise<{ ok: boolean }> {
    if (!isRemoteMatchId(matchId)) {
      return localStore.sendProgress(matchId, index);
    }
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    return rm.remoteMultiplayer.sendProgress(matchId, index, claim);
  },

  async sendHeartbeat(matchId: string): Promise<{ match: MatchState; serverNow: number }> {
    if (!isRemoteMatchId(matchId)) {
      return localStore.sendHeartbeat(matchId);
    }
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    const res = await rm.remoteMultiplayer.sendHeartbeat(matchId, claim);
    handleMatchSideEffects(res.match, res.serverNow);
    return res;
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
    if (!isRemoteMatchId(body.matchId)) {
      return localStore.finishMatchRound(body);
    }
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    const res = await rm.remoteMultiplayer.finishMatchRound(body, claim);
    handleMatchSideEffects(res.match, res.serverNow);
    return res;
  },

  async forfeitMatch(matchId: string): Promise<{ match: MatchState }> {
    if (!isRemoteMatchId(matchId)) {
      return localStore.forfeitMatch(matchId);
    }
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    const res = await rm.remoteMultiplayer.forfeitMatch(matchId, claim);
    handleMatchSideEffects(res.match);
    return res;
  },

  async sendEmote(matchId: string, emote: MatchEmote): Promise<{ ok: boolean }> {
    if (!isRemoteMatchId(matchId)) {
      return localStore.sendEmote(matchId, emote);
    }
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    return rm.remoteMultiplayer.sendEmote(matchId, emote, claim);
  },

  async requestRematch(
    matchId: string
  ): Promise<{ match: MatchState; rematchMatch: MatchState; rematchStarted: boolean }> {
    if (!isRemoteMatchId(matchId)) {
      return localStore.requestRematch(matchId);
    }
    const rm = await getRemoteMultiplayer();
    const claim = localStore.getLocalPlayerClaim();
    return rm.remoteMultiplayer.requestRematch(matchId, claim);
  },

  async getLivePulse(dayKey?: string): Promise<LivePulseData | null> {
    if (!isRemoteMultiplayerConfigured()) return null;
    try {
      const rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      const res = await rm.remoteMultiplayer.fetchLivePulse(
        { dayKey: dayKey ?? getUtcDayKey(), userId: claim.userId },
        claim
      );
      return res.pulse ?? null;
    } catch {
      return null;
    }
  },

  async saveCrossDeviceSync(
    settings?: Partial<GameSettings>
  ): Promise<{ ok: boolean; syncCode?: string; updatedAt?: number; error?: string }> {
    if (!isRemoteMultiplayerConfigured()) {
      return { ok: false, error: 'Online sync server is not connected.' };
    }
    try {
      const rm = await getRemoteMultiplayer();
      const claim = localStore.getLocalPlayerClaim();
      const profile = localStore.getLocalProfileSnapshot();
      const res = await rm.remoteMultiplayer.saveSyncProfile(
        {
          profile: profile as unknown as Record<string, unknown>,
          ...(settings ? { settings: settings as unknown as Record<string, unknown> } : {}),
        },
        claim
      );
      return res;
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save sync code.',
      };
    }
  },

  async restoreCrossDeviceSync(syncCode: string): Promise<{
    ok: boolean;
    profile?: PlayerProfile;
    settings?: Partial<GameSettings>;
    error?: string;
  }> {
    if (!isRemoteMultiplayerConfigured()) {
      return { ok: false, error: 'Online sync server is not connected.' };
    }
    try {
      const rm = await getRemoteMultiplayer();
      const res = await rm.remoteMultiplayer.restoreSyncProfile(syncCode);
      if (!res.ok || !res.profile) {
        return { ok: false, error: res.error ?? 'Invalid sync code.' };
      }
      const restoredProfile = localStore.restoreLocalProfileSnapshot(
        res.profile as Partial<PlayerProfile>
      );
      return {
        ok: true,
        profile: restoredProfile,
        ...(res.settings ? { settings: res.settings as Partial<GameSettings> } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to restore sync code.',
      };
    }
  },

  trackFunnelEvent(event: string): void {
    if (!isRemoteMultiplayerConfigured()) return;
    void getRemoteMultiplayer()
      .then((rm) => rm.remoteMultiplayer.trackMetricEvent(event))
      .catch(() => undefined);
  },
};
