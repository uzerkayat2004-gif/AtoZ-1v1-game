import { LIVE_MATCH_CONFIG } from './config';

export const BOT_READY_DELAY_MIN_MS = 900;
export const BOT_READY_DELAY_MAX_MS = 2200;

export function pickBotReadyDelayMs(rngValue: number = Math.random()): number {
  const clamped = Number.isFinite(rngValue)
    ? Math.min(0.999999, Math.max(0, rngValue))
    : 0.5;
  return Math.round(
    BOT_READY_DELAY_MIN_MS + clamped * (BOT_READY_DELAY_MAX_MS - BOT_READY_DELAY_MIN_MS)
  );
}

export type ReadyMatchPhase =
  | 'ready-check'
  | 'countdown'
  | 'racing'
  | 'round-over'
  | 'finished'
  | 'cancelled';

export type ReadyCountdownState = {
  status: ReadyMatchPhase;
  playerIds: readonly [string, string];
  readyBy: Record<string, boolean>;
  awayBy?: Record<string, boolean> | undefined;
  awayDeadlineAt?: number | undefined;
  botReadyAtByUser?: Record<string, number> | undefined;
  readyDeadlineAt: number;
  roundStartAt: number;
  cancelReason?: string | undefined;
};

export function createInitialReadyState(params: {
  playerIds: readonly [string, string];
  botUserIds?: readonly string[] | undefined;
  awayBy?: Record<string, boolean> | undefined;
  nowMs: number;
  readyTimeoutMs?: number | undefined;
}): ReadyCountdownState {
  const awayMap: Record<string, boolean> = {};
  let hasAwayPlayer = false;
  if (params.awayBy) {
    for (const uid of params.playerIds) {
      if (params.awayBy[uid]) {
        awayMap[uid] = true;
        hasAwayPlayer = true;
      }
    }
  }
  const timeoutMs = hasAwayPlayer
    ? LIVE_MATCH_CONFIG.awayCancelMs
    : (params.readyTimeoutMs ?? LIVE_MATCH_CONFIG.readyTimeoutMs);
  const botSet = new Set(params.botUserIds ?? []);
  const readyBy: Record<string, boolean> = {};
  for (const uid of params.playerIds) {
    readyBy[uid] = botSet.has(uid);
  }

  return {
    status: 'ready-check',
    playerIds: params.playerIds,
    readyBy,
    ...(hasAwayPlayer ? { awayBy: awayMap, awayDeadlineAt: params.nowMs + LIVE_MATCH_CONFIG.awayCancelMs } : {}),
    readyDeadlineAt: params.nowMs + timeoutMs,
    roundStartAt: 0,
  };
}

/**
 * Starts a 30-second inter-round break between rounds of multi-round matches.
 * Both humans and bots start unready; bots click Ready after a short random delay,
 * and break expiry starts the next round automatically.
 */
export function createInterRoundBreakState(params: {
  playerIds: readonly [string, string];
  botUserIds?: readonly string[] | undefined;
  nowMs: number;
  breakDurationMs?: number | undefined;
  botReadyDelayMs?: number | undefined;
}): ReadyCountdownState {
  const breakMs = params.breakDurationMs ?? LIVE_MATCH_CONFIG.interRoundBreakMs;
  const botSet = new Set(params.botUserIds ?? []);
  const readyBy: Record<string, boolean> = {};
  const botReadyAtByUser: Record<string, number> = {};
  for (const uid of params.playerIds) {
    readyBy[uid] = false;
    if (botSet.has(uid)) {
      const delay = params.botReadyDelayMs ?? pickBotReadyDelayMs();
      botReadyAtByUser[uid] = params.nowMs + Math.max(0, delay);
    }
  }

  return {
    status: 'round-over',
    playerIds: params.playerIds,
    readyBy,
    ...(Object.keys(botReadyAtByUser).length > 0 ? { botReadyAtByUser } : {}),
    readyDeadlineAt: params.nowMs + breakMs,
    roundStartAt: 0,
  };
}

function applyElapsedBotReady(
  state: ReadyCountdownState,
  nowMs: number
): Record<string, boolean> {
  const bots = state.botReadyAtByUser;
  if (!bots) return state.readyBy;
  let updated: Record<string, boolean> | null = null;
  for (const [botId, readyAt] of Object.entries(bots)) {
    if (!state.readyBy[botId] && nowMs >= readyAt) {
      if (!updated) updated = { ...state.readyBy };
      updated[botId] = true;
    }
  }
  return updated ?? state.readyBy;
}

export function areAllPlayersReady(
  playerIds: readonly [string, string],
  readyBy: Readonly<Record<string, boolean>>
): boolean {
  return playerIds.every((uid) => Boolean(readyBy[uid]));
}

export function markPlayerReadyInState(params: {
  state: ReadyCountdownState;
  userId: string;
  nowMs: number;
  countdownMs?: number | undefined;
}): ReadyCountdownState {
  const { state, userId, nowMs } = params;
  if (state.status !== 'ready-check' && state.status !== 'round-over') {
    return state;
  }
  if (state.status === 'round-over' && state.roundStartAt > 0) {
    return state;
  }
  if (!state.playerIds.includes(userId)) {
    return state;
  }

  const cdMs = params.countdownMs ?? LIVE_MATCH_CONFIG.readyCountdownMs;
  const syncedReadyBy = applyElapsedBotReady(state, nowMs);
  const effectiveDeadline =
    state.awayDeadlineAt && state.awayDeadlineAt > 0
      ? Math.min(state.readyDeadlineAt, state.awayDeadlineAt)
      : state.readyDeadlineAt;

  if (nowMs >= effectiveDeadline) {
    if (state.status === 'ready-check') {
      const hadAway =
        Object.values(state.awayBy ?? {}).some(Boolean) ||
        Boolean(state.awayDeadlineAt && nowMs >= state.awayDeadlineAt);
      return {
        ...state,
        readyBy: syncedReadyBy,
        status: 'cancelled',
        cancelReason: hadAway ? 'away-timeout' : 'ready-timeout',
      };
    }
    // Inter-round break: 30s elapsed -> start the 5-second countdown automatically
    return {
      ...state,
      status: 'countdown',
      readyBy: { ...syncedReadyBy, [userId]: true },
      roundStartAt: nowMs + cdMs,
    };
  }

  const nextAwayBy = state.awayBy ? { ...state.awayBy, [userId]: false } : undefined;
  const anyRemainingAway = Boolean(
    nextAwayBy && state.playerIds.some((uid) => Boolean(nextAwayBy[uid]))
  );
  const nextReadyBy = { ...syncedReadyBy, [userId]: true };
  if (areAllPlayersReady(state.playerIds, nextReadyBy) && !anyRemainingAway) {
    return {
      ...state,
      ...(nextAwayBy ? { awayBy: nextAwayBy } : {}),
      awayDeadlineAt: undefined,
      status: 'countdown',
      readyBy: nextReadyBy,
      roundStartAt: nowMs + cdMs,
    };
  }

  return {
    ...state,
    ...(nextAwayBy ? { awayBy: nextAwayBy } : {}),
    ...(!anyRemainingAway ? { awayDeadlineAt: undefined } : {}),
    readyBy: nextReadyBy,
  };
}

export function markPlayerPresenceInState(params: {
  state: ReadyCountdownState;
  userId: string;
  hidden: boolean;
  botUserIds?: readonly string[] | undefined;
  nowMs: number;
  countdownMs?: number | undefined;
}): ReadyCountdownState {
  const { state, userId, hidden, nowMs } = params;
  if (!state.playerIds.includes(userId)) return state;

  const nextAwayBy: Record<string, boolean> = {
    ...(state.awayBy ?? {}),
    [userId]: hidden,
  };
  const anyAway = state.playerIds.some((uid) => Boolean(nextAwayBy[uid]));

  if (state.status !== 'ready-check') {
    return {
      ...state,
      awayBy: nextAwayBy,
    };
  }

  const syncedReadyBy = applyElapsedBotReady(state, nowMs);
  if (hidden) {
    const awayDeadlineAt = state.awayDeadlineAt ?? nowMs + LIVE_MATCH_CONFIG.awayCancelMs;
    return {
      ...state,
      awayBy: nextAwayBy,
      awayDeadlineAt,
      readyDeadlineAt: Math.min(state.readyDeadlineAt, awayDeadlineAt),
      readyBy: { ...syncedReadyBy, [userId]: false },
    };
  }

  // Player became visible again. Never auto-ready: players must explicitly press Start / Enter
  // after reading today's rules (including vs bots and after returning from a hidden tab).
  const nextReadyBy = syncedReadyBy;
  const cdMs = params.countdownMs ?? LIVE_MATCH_CONFIG.readyCountdownMs;

  if (!anyAway && areAllPlayersReady(state.playerIds, nextReadyBy)) {
    return {
      ...state,
      awayBy: nextAwayBy,
      awayDeadlineAt: undefined,
      readyBy: nextReadyBy,
      status: 'countdown',
      roundStartAt: nowMs + cdMs,
    };
  }

  return {
    ...state,
    awayBy: nextAwayBy,
    ...(anyAway
      ? {}
      : {
          awayDeadlineAt: undefined,
          readyDeadlineAt: Math.max(state.readyDeadlineAt, nowMs + LIVE_MATCH_CONFIG.readyTimeoutMs),
        }),
    readyBy: nextReadyBy,
  };
}

export function advanceReadyAndCountdownState(params: {
  state: ReadyCountdownState;
  nowMs: number;
  countdownMs?: number | undefined;
}): ReadyCountdownState {
  const { state, nowMs } = params;
  const breakCountdownMs = params.countdownMs ?? LIVE_MATCH_CONFIG.readyCountdownMs;
  const legacyCountdownMs = params.countdownMs ?? LIVE_MATCH_CONFIG.countdownMs;

  if (state.status === 'ready-check') {
    const anyAway = state.playerIds.some((uid) => Boolean(state.awayBy?.[uid]));
    if (areAllPlayersReady(state.playerIds, state.readyBy) && !anyAway) {
      return {
        ...state,
        status: 'countdown',
        roundStartAt:
          state.roundStartAt > 0
            ? state.roundStartAt
            : nowMs + LIVE_MATCH_CONFIG.readyCountdownMs,
      };
    }
    const effectiveDeadline =
      state.awayDeadlineAt && state.awayDeadlineAt > 0
        ? Math.min(state.readyDeadlineAt, state.awayDeadlineAt)
        : state.readyDeadlineAt;
    if (nowMs >= effectiveDeadline) {
      const hadAway =
        anyAway || Boolean(state.awayDeadlineAt && nowMs >= state.awayDeadlineAt);
      return {
        ...state,
        status: 'cancelled',
        cancelReason: hadAway ? 'away-timeout' : 'ready-timeout',
      };
    }
    return state;
  }

  if (state.status === 'round-over') {
    const syncedReadyBy = applyElapsedBotReady(state, nowMs);
    if (state.roundStartAt > 0) {
      if (nowMs >= state.roundStartAt) {
        return { ...state, readyBy: syncedReadyBy, status: 'racing' };
      }
      if (nowMs >= state.roundStartAt - legacyCountdownMs) {
        return { ...state, readyBy: syncedReadyBy, status: 'countdown' };
      }
      return syncedReadyBy !== state.readyBy ? { ...state, readyBy: syncedReadyBy } : state;
    }

    if (
      areAllPlayersReady(state.playerIds, syncedReadyBy) ||
      nowMs >= state.readyDeadlineAt
    ) {
      return {
        ...state,
        readyBy: syncedReadyBy,
        status: 'countdown',
        roundStartAt: nowMs + breakCountdownMs,
      };
    }
    return syncedReadyBy !== state.readyBy ? { ...state, readyBy: syncedReadyBy } : state;
  }

  if (state.status === 'countdown' && state.roundStartAt > 0 && nowMs >= state.roundStartAt) {
    return { ...state, status: 'racing' };
  }

  return state;
}

export function getCountdownNumber(
  roundStartAt: number,
  nowMs: number,
  maxSeconds: number
): number {
  const remaining = roundStartAt - nowMs;
  if (remaining <= 0) return 0;
  return Math.min(maxSeconds, Math.max(1, Math.ceil(remaining / 1000)));
}

export type ForfeitResolution = {
  changed: boolean;
  status: ReadyMatchPhase;
  winnerUserId: string | null;
  reason?: string | undefined;
};

/**
 * Leaving during ready-check cancels cleanly; leaving once countdown or play starts counts as a loss.
 */
export function resolveForfeitState(params: {
  status: ReadyMatchPhase;
  playerIds: readonly [string, string];
  leavingUserId: string;
}): ForfeitResolution {
  const { status, playerIds, leavingUserId } = params;
  if (!playerIds.includes(leavingUserId) || status === 'finished' || status === 'cancelled') {
    return { changed: false, status, winnerUserId: null };
  }
  if (status === 'ready-check') {
    return {
      changed: true,
      status: 'cancelled',
      winnerUserId: null,
      reason: 'player-left-ready',
    };
  }
  const opponentId = playerIds.find((id) => id !== leavingUserId) ?? null;
  return {
    changed: true,
    status: 'finished',
    winnerUserId: opponentId,
    reason: 'player-forfeit',
  };
}
