import {
  generateSmartBotRoundSchedule,
  pickRivalForElo,
  pickSmartBotName,
} from '../../src/shared/bots';
import { getDailyMetadata, getDayNumber, getUtcDayKey } from '../../src/shared/calendar';
import {
  GAME_CONFIG,
  LIVE_MATCH_CONFIG,
} from '../../src/shared/config';
import { calculateRankedEloOutcome, getTierInfo, getTierOrderIndex, isPlaced } from '../../src/shared/elo';
import { generateSequenceForKind } from '../../src/shared/rules';
import { computeEloHandicapMsByUser } from '../../src/shared/scoring';
import { generateSequence, getDailyDuelRoundInfo } from '../../src/shared/sequences';
import type {
  BotRoundSchedule,
  EloChangeSummary,
  InputIntegrityTelemetry,
  KeyLogEntry,
  MatchState,
  QueueParticipant,
  RoundSubmission,
  SequenceMode,
  SeriesFormat,
} from '../../src/shared/types';
import {
  describeValidationRejection,
  sanitizeInputIntegrity,
  validateKeyLog,
  type KeyLogValidationInput,
} from '../../src/shared/validation';
import type { MatchInitPayload, PlayerClaim } from './types';

export function toPerLetterTimes(recentTimes: readonly number[] | undefined, letterCount: number): number[] {
  if (!recentTimes || recentTimes.length === 0) return [];
  const safeCount = Math.max(1, letterCount);
  return recentTimes
    .filter((v) => Number.isFinite(v) && v > 0)
    .map((v) => (v > 2000 ? v / safeCount : v));
}

export function playerClaimToParticipant(claim: PlayerClaim): QueueParticipant {
  return {
    userId: claim.userId,
    username: claim.username,
    avatarUrl: null,
    ...(claim.countryCode ? { countryCode: claim.countryCode } : {}),
    rating: claim.rating,
    isBot: false,
    ...(claim.recentTimes ? { recentTimes: claim.recentTimes } : {}),
  };
}

export function buildBotParticipantForPlayer(
  player: QueueParticipant,
  seed: string
): QueueParticipant {
  const preset = pickRivalForElo(player.rating);
  const botName = pickSmartBotName(seed);
  return {
    userId: `bot:${preset.id}:${seed}`,
    username: `${botName} [BOT]`,
    avatarUrl: null,
    rating: preset.elo,
    isBot: true,
    recentTimes: [preset.targetMs],
  };
}

export function buildServerEloChangeSummary(params: {
  playerElo: number;
  opponentElo: number;
  won: boolean;
  isSweepWin: boolean;
  isBot: boolean;
}): EloChangeSummary {
  const matchesBefore = 5;
  const matchesAfter = 6;
  const calc = calculateRankedEloOutcome({
    playerElo: params.playerElo,
    opponentElo: params.opponentElo,
    won: params.won,
    matchesPlayed: matchesBefore,
    isSweepWin: params.isSweepWin,
    currentWinStreak: 0,
    isBot: params.isBot,
  });
  const beforeInfo = getTierInfo(params.playerElo);
  const afterInfo = getTierInfo(calc.afterElo);
  const beforeIdx = getTierOrderIndex(beforeInfo.tier.name);
  const afterIdx = getTierOrderIndex(afterInfo.tier.name);
  return {
    before: params.playerElo,
    after: calc.afterElo,
    delta: calc.delta,
    matchesBefore,
    matchesAfter,
    placedBefore: isPlaced(matchesBefore),
    placedAfter: isPlaced(matchesAfter),
    tierBefore: beforeInfo.tier.name,
    tierAfter: afterInfo.tier.name,
    promoted: afterIdx > beforeIdx,
    demoted: afterIdx < beforeIdx,
    botHalfK: calc.botHalfK,
    botCutoffZero: calc.botCutoffZero,
  };
}

export function generateSequenceForMatchRound(
  match: Pick<MatchState, 'mode' | 'matchId' | 'sequenceMode' | 'runs' | 'mixedBo7' | 'duelKind' | 'dayKey'>,
  roundNumber: number
): { sequenceMode: SequenceMode; sequence: string[]; ruleLabel?: string | undefined } {
  const seed = `${match.matchId}:r${roundNumber}`;
  if (match.mode === 'duel-daily' && match.duelKind) {
    return getDailyDuelRoundInfo(match.dayKey, match.duelKind, match.matchId, roundNumber);
  }

  return {
    sequenceMode: match.sequenceMode,
    sequence: generateSequenceForKind(match.sequenceMode, { runs: match.runs, seed }),
  };
}

export function createInitialMatchState(payload: MatchInitPayload): MatchState {
  const now = Date.now();
  const dayKey = getUtcDayKey();
  const dailyDuel = payload.mode === 'duel-daily' ? getDailyMetadata(dayKey).duel : null;

  const sequenceMode: SequenceMode = dailyDuel?.sequenceMode ?? payload.sequenceMode ?? 'classic';
  const seriesFormat: SeriesFormat = dailyDuel?.seriesFormat ?? payload.seriesFormat ?? 3;
  const runs = dailyDuel?.runs ?? 1;
  const roundLimitMs =
    dailyDuel?.roundLimitMs ??
    (payload.mode === 'friend'
      ? GAME_CONFIG.friendRoomRoundLimitMs
      : GAME_CONFIG.rankedRoundLimitMs);

  const p1 = payload.players[0];
  const p2 = payload.players[1];
  const round1Info =
    payload.mode === 'duel-daily' && dailyDuel
      ? getDailyDuelRoundInfo(dayKey, dailyDuel.kind, payload.matchId, 1)
      : {
          sequenceMode,
          sequence: generateSequence(sequenceMode, {
            runs,
            seed: `${payload.matchId}:r1`,
          }),
          ruleLabel: undefined,
        };
  const round1Mode = round1Info.sequenceMode;
  const seq = round1Info.sequence;
  const handicapMsByUser = dailyDuel?.handicapEnabled
    ? computeEloHandicapMsByUser([p1, p2])
    : undefined;

  const isBotMatch = Boolean(p1.isBot || p2.isBot);
  const humanPlayer = p1.isBot ? p2 : p1;
  const botPlayer = p1.isBot ? p1 : p2.isBot ? p2 : null;

  let botSchedules: Record<number, BotRoundSchedule> | undefined;
  if (botPlayer) {
    botSchedules = {
      1: generateSmartBotRoundSchedule({
        roundNumber: 1,
        recentTimesMsPerLetter: toPerLetterTimes(humanPlayer.recentTimes, seq.length),
        letterCount: seq.length,
        sequenceMode: round1Mode as SequenceMode,
        seed: `${payload.matchId}:r1`,
      }),
    };
  }

  const awayMap: Record<string, boolean> = {};
  let hasAwayPlayer = false;
  if (payload.awayBy) {
    for (const p of [p1, p2]) {
      if (!p.isBot && payload.awayBy[p.userId]) {
        awayMap[p.userId] = true;
        hasAwayPlayer = true;
      }
    }
  }

  const startImmediately = Boolean(payload.startImmediately && !hasAwayPlayer);
  const readyBy: Record<string, boolean> = {};
  if (botPlayer) readyBy[botPlayer.userId] = true;
  if (startImmediately) readyBy[humanPlayer.userId] = true;

  const readyTimeoutMs = hasAwayPlayer
    ? LIVE_MATCH_CONFIG.awayCancelMs
    : payload.mode === 'friend'
      ? LIVE_MATCH_CONFIG.friendReadyTimeoutMs
      : LIVE_MATCH_CONFIG.readyTimeoutMs;

  return {
    matchId: payload.matchId,
    ruleId:
      dailyDuel?.ruleId ??
      (payload.mode === 'ranked'
        ? 'duel:ranked'
        : seriesFormat === 5 && sequenceMode === 'classic'
          ? 'duel:first-to-3'
          : `web:${payload.mode}`),
    explainerClipId:
      dailyDuel?.explainerClipId ??
      (payload.mode === 'ranked'
        ? 'explain_duel_ranked'
        : seriesFormat === 5 && sequenceMode === 'classic'
          ? 'explain_duel_first_to_3'
          : 'explain_feature_invite'),
    dayKey,
    postNumber: getDayNumber(dayKey),
    mode: payload.mode,
    queueOrigin: payload.queueOrigin,
    unrankedBotFallback: payload.unrankedBotFallback,
    ...(dailyDuel?.kind ? { duelKind: dailyDuel.kind } : {}),
    sequenceMode: round1Mode,
    ...(dailyDuel?.mixedBo7 && round1Info.ruleLabel ? { nextRoundRuleLabel: round1Info.ruleLabel } : {}),
    seriesFormat,
    runs,
    letterCount: seq.length,
    roundLimitMs,
    ...(dailyDuel?.clickOnly || dailyDuel?.mirrored ? { clickOnly: true, mirrored: true } : {}),
    ...(dailyDuel?.suddenDeath ? { suddenDeath: true } : {}),
    ...(dailyDuel?.handicapEnabled ? { handicapEnabled: true, handicapMsByUser } : {}),
    ...(dailyDuel?.tugOfWar ? { tugOfWar: true } : {}),
    ...(dailyDuel?.stealOnMistake ? { stealOnMistake: true } : {}),
    ...(dailyDuel?.pressureShrink ? { pressureShrink: true } : {}),
    ...(dailyDuel?.mixedBo7 ? { mixedBo7: true } : {}),
    ...(payload.taunts ? { taunts: payload.taunts } : {}),
    status: startImmediately ? 'countdown' : 'ready-check',
    players: [p1, p2],
    playerIds: [p1.userId, p2.userId],
    readyBy,
    ...(hasAwayPlayer ? { awayBy: awayMap, awayDeadlineAt: now + LIVE_MATCH_CONFIG.awayCancelMs } : {}),
    readyDeadlineAt: now + readyTimeoutMs,
    scores: {
      [p1.userId]: 0,
      [p2.userId]: 0,
    },
    currentRound: 1,
    roundStartAt: startImmediately ? now + LIVE_MATCH_CONFIG.readyCountdownMs : 0,
    roundSeed: `${payload.matchId}:r1`,
    sequence: seq,
    submissions: {},
    roundHistory: [],
    winnerUserId: null,
    ...(botSchedules ? { botSchedules } : {}),
    lastHeartbeatAt: {
      [p1.userId]: now,
      [p2.userId]: now,
    },
    lastProgressAt: {},
    lastProgressIndex: {
      [p1.userId]: 0,
      [p2.userId]: 0,
    },
    createdAt: now,
    updatedAt: now,
  };
}

export function validateMatchRoundSubmission(params: {
  match: MatchState;
  userId: string;
  keyLog: KeyLogEntry[];
  falseStarted: boolean;
  timedOut: boolean;
  mistakes?: number | undefined;
  inputMode?: 'keyboard' | 'pointer' | 'mixed' | undefined;
  inputIntegrity?: InputIntegrityTelemetry | undefined;
  strictBotHeuristics?: boolean | undefined;
  nowMs: number;
}): RoundSubmission {
  if (!params.match.roundStartAt || params.match.roundStartAt <= 0 || params.nowMs < params.match.roundStartAt) {
    console.warn('[MatchDO] rejected submission: submitted before round started');
    return {
      userId: params.userId,
      finished: true,
      validTimeMs: null,
      cursor: 0,
      mistakes: 0,
      accuracyPct: 0,
      forfeited: false,
      unverified: true,
      submittedAtMs: params.nowMs,
    };
  }

  const startedAtMs = params.match.roundStartAt;
  const clickOnly = Boolean(
    params.match.clickOnly || params.match.mirrored
  );
  const cleanIntegrity = sanitizeInputIntegrity(params.inputIntegrity);
  const input: KeyLogValidationInput = {
    keyLog: params.keyLog,
    expectedLength: params.match.sequence.length,
    startedAtMs,
    serverNowMs: params.nowMs,
    falseStarted: params.falseStarted,
    clickOnly,
    inputMode: params.inputMode,
    allowIncomplete: params.timedOut || Boolean(params.match.suddenDeath),
    wallClockToleranceMs: 1200,
    maxWallClockLagMs: Math.max(15_000, params.match.roundLimitMs + 15_000),
    mistakeStunMs: undefined,
    ...(cleanIntegrity ? { inputIntegrity: cleanIntegrity } : {}),
    ...(params.strictBotHeuristics ? { strictBotHeuristics: true } : {}),
  };

  const val = validateKeyLog(input);
  if (val.valid) {
    const failedSuddenDeath = Boolean(params.match.suddenDeath && val.mistakesInLog > 0);
    const exceededLimit =
      val.timeMs !== null &&
      params.match.roundLimitMs > 0 &&
      val.timeMs > params.match.roundLimitMs + 1500;
    const validCompletedTime =
      val.completed && !val.flaggedUnverified && !failedSuddenDeath && !exceededLimit
        ? val.timeMs
        : null;
    return {
      userId: params.userId,
      finished: true,
      validTimeMs: validCompletedTime,
      cursor: val.flaggedUnverified ? 0 : val.reachedIndex,
      mistakes: val.mistakesInLog,
      accuracyPct: val.accuracyPct,
      forfeited: false,
      unverified: val.flaggedUnverified,
      submittedAtMs: params.nowMs,
    };
  }

  console.warn('[MatchDO] rejected submission:', describeValidationRejection(val.reason));

  return {
    userId: params.userId,
    finished: true,
    validTimeMs: null,
    cursor: 0,
    mistakes: 0,
    accuracyPct: 0,
    forfeited: false,
    unverified: true,
    submittedAtMs: params.nowMs,
  };
}
