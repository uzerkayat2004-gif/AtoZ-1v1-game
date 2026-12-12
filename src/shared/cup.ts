import { generateBotScheduleFromParams, pickSmartBotName } from './bots';
import { parseDayKeyToUtcMs } from './calendar';
import { GAME_CONFIG } from './config';
import { buildBotGhostOffsets, extractOffsetsFromKeyLog, scaleGhostOffsets } from './ghosts';
import { PAR_MS } from './par';
import { hash32, mulberry32, seededRange } from './rng';
import { ALPHABET } from './sequences';
import type {
  BotRoundSchedule,
  CupBracketSize,
  CupGroup,
  CupMatch,
  CupMatchRoundReplay,
  CupParticipant,
  CupPhase,
  CupRoundKind,
  CupRoundPlayerLog,
  CupSittingRecord,
  CupStartMatchResponse,
  CupWindowScheduleItem,
} from './types';

const HOUR_MS = 3_600_000;

export const CUP_ROUND_LIMIT_MS = 30_000;

export const CUP_GROUP_JOIN_HOURS = 6;

const CUP_BOT_SUFFIXES = [
  'Atlas',
  'Cipher',
  'Vortex',
  'Nova',
  'Byte',
  'Flux',
  'Volt',
  'Echo',
  'Spark',
  'Orbit',
  'Pulse',
  'Apex',
  'Beacon',
  'Kilo',
  'Drift',
  'Zenith',
  'Cobalt',
  'Vector',
  'Quirk',
  'Nimble',
  'Glitch',
  'Signal',
  'Raster',
  'Turbo',
  'Matrix',
  'Phantom',
  'Prism',
  'Delta',
  'CipherX',
  'Helix',
  'Nimbus',
  'Pixel',
] as const;

export const MAX_CUP_BRACKET_HUMANS = 32;

export function determineCupGroupCount(humanCount: number): 2 | 4 | 8 {
  if (humanCount <= 8) return 2;
  if (humanCount <= 16) return 4;
  return 8;
}

export function determineCupBracketSize(groupCount: number): CupBracketSize {
  if (groupCount <= 2) return 4;
  if (groupCount <= 4) return 8;
  return 16;
}

export function computeCupBracketSizeForField(humanCount: number): CupBracketSize {
  const clamped = Math.min(MAX_CUP_BRACKET_HUMANS, Math.max(1, Math.floor(humanCount)));
  return determineCupBracketSize(determineCupGroupCount(clamped));
}

export const DEFAULT_INITIAL_CUP_BRACKET_SIZE: CupBracketSize = computeCupBracketSizeForField(1);

export function getCupWinsNeeded(seriesFormat: 3 | 5): number {
  return seriesFormat === 5 ? 3 : 2;
}

export function canReceiveCupChampionRewards(
  champion: Pick<CupParticipant, 'isBot'> | null | undefined
): boolean {
  return Boolean(champion && !champion.isBot);
}

/**
 * Computes UTC round windows relative to 00:00 UTC reset for a given bracket size:
 * - Joining: 0h -> +6h
 * - Groups: +6h -> +12h
 * - 8-team playoffs: Quarters +12h..+16h, Semis +16h..+20h, Final +20h..+24h
 * - 4-team playoffs: Semis +12h..+20h, Final +20h..+24h
 * - 16-team playoffs: R16 +12h..+15h, Quarters +15h..+18h, Semis +18h..+21h, Final +21h..+24h
 */
export function getCupWindowSchedule(
  dayKey: string,
  bracketSize: CupBracketSize = 8
): CupWindowScheduleItem[] {
  const base = parseDayKeyToUtcMs(dayKey);
  const common: CupWindowScheduleItem[] = [
    {
      phase: 'joining',
      label: 'Sign-ups Open',
      startAt: base,
      endAt: base + 6 * HOUR_MS,
    },
    {
      phase: 'groups',
      label: 'Group Stage (GSL)',
      startAt: base + 6 * HOUR_MS,
      endAt: base + 12 * HOUR_MS,
    },
  ];

  if (bracketSize === 4) {
    return [
      ...common,
      {
        phase: 'semis',
        label: 'Semifinals',
        startAt: base + 12 * HOUR_MS,
        endAt: base + 20 * HOUR_MS,
      },
      {
        phase: 'final',
        label: 'Grand Final',
        startAt: base + 20 * HOUR_MS,
        endAt: base + 24 * HOUR_MS,
      },
    ];
  }

  if (bracketSize === 16) {
    return [
      ...common,
      {
        phase: 'r16',
        label: 'Round of 16',
        startAt: base + 12 * HOUR_MS,
        endAt: base + 15 * HOUR_MS,
      },
      {
        phase: 'quarters',
        label: 'Quarterfinals',
        startAt: base + 15 * HOUR_MS,
        endAt: base + 18 * HOUR_MS,
      },
      {
        phase: 'semis',
        label: 'Semifinals',
        startAt: base + 18 * HOUR_MS,
        endAt: base + 21 * HOUR_MS,
      },
      {
        phase: 'final',
        label: 'Grand Final',
        startAt: base + 21 * HOUR_MS,
        endAt: base + 24 * HOUR_MS,
      },
    ];
  }

  return [
    ...common,
    {
      phase: 'quarters',
      label: 'Quarterfinals',
      startAt: base + 12 * HOUR_MS,
      endAt: base + 16 * HOUR_MS,
    },
    {
      phase: 'semis',
      label: 'Semifinals',
      startAt: base + 16 * HOUR_MS,
      endAt: base + 20 * HOUR_MS,
    },
    {
      phase: 'final',
      label: 'Grand Final',
      startAt: base + 20 * HOUR_MS,
      endAt: base + 24 * HOUR_MS,
    },
  ];
}

export function getCupPhaseAtTime(
  dayKey: string,
  nowMs: number,
  bracketSize: CupBracketSize = 8
): { phase: CupPhase; label: string; startAt: number; endAt: number } {
  const schedule = getCupWindowSchedule(dayKey, bracketSize);
  for (const w of schedule) {
    if (nowMs < w.endAt) {
      return {
        phase: w.phase,
        label: w.label,
        startAt: w.startAt,
        endAt: w.endAt,
      };
    }
  }
  const dayEnd = parseDayKeyToUtcMs(dayKey) + 24 * HOUR_MS;
  return {
    phase: 'finished',
    label: 'Tournament Complete',
    startAt: dayEnd,
    endAt: dayEnd,
  };
}

export function formatRemainingTimeShort(remainingMs: number): string {
  const clamped = Math.max(0, Math.floor(remainingMs / 1000));
  if (clamped < 60) return `${clamped}s left`;
  const totalMin = Math.floor(clamped / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
}

export function getCupBotDifficultyForRound(
  roundKind: CupRoundKind,
  bestHumanMsToday: number | null
): {
  difficulty: 'easy' | 'medium' | 'hard' | 'very-hard';
  targetMs: number;
  jitterRatio: number;
  mistakeChance: number;
} {
  if (
    roundKind === 'group-open' ||
    roundKind === 'group-winners' ||
    roundKind === 'group-elim' ||
    roundKind === 'group-decider'
  ) {
    return {
      difficulty: 'easy',
      targetMs: 16_500,
      jitterRatio: 0.28,
      mistakeChance: 0.08,
    };
  }
  if (roundKind === 'r16' || roundKind === 'quarters') {
    return {
      difficulty: 'medium',
      targetMs: roundKind === 'r16' ? 14_500 : 13_200,
      jitterRatio: 0.22,
      mistakeChance: 0.055,
    };
  }
  if (roundKind === 'semis') {
    return {
      difficulty: 'hard',
      targetMs: 12_000,
      jitterRatio: 0.16,
      mistakeChance: 0.035,
    };
  }

  // Grand Final: competitive vs humans today, never faster than Classic par (11s)
  const rawBest = bestHumanMsToday && bestHumanMsToday > PAR_MS.classic ? bestHumanMsToday : 11_200;
  const clampedTarget = Math.max(PAR_MS.classic, Math.min(13_500, Math.round(rawBest * 1.04)));
  return {
    difficulty: 'very-hard',
    targetMs: clampedTarget,
    jitterRatio: 0.12,
    mistakeChance: 0.03,
  };
}

export function buildBotRoundScheduleForCup(params: {
  roundKind: CupRoundKind;
  roundNumber: number;
  bestHumanMsToday: number | null;
  seed: string;
}): BotRoundSchedule {
  const cfg = getCupBotDifficultyForRound(params.roundKind, params.bestHumanMsToday);
  const rng = mulberry32(hash32(`${params.seed}:cup-bot`));
  const variance = seededRange(rng, 0.96, 1.07);
  const schedule = generateBotScheduleFromParams({
    roundNumber: params.roundNumber,
    msPerLetter: (cfg.targetMs * variance) / GAME_CONFIG.alphabetLength,
    letterCount: GAME_CONFIG.alphabetLength,
    sequenceMode: 'classic',
    jitterRatio: cfg.jitterRatio,
    mistakeChance: cfg.mistakeChance,
    reactionDelayMinMs: 140,
    reactionDelayMaxMs: 260,
    minTotalMs: Math.max(PAR_MS.classic, cfg.targetMs),
    seed: `${params.seed}:events`,
  });

  // Never perfect: ensure bots always have natural imperfection (at least 1 mistake across a round if RNG hit 0)
  if (schedule.mistakes === 0 && schedule.events.length > 8) {
    const injectIdx = 6 + (hash32(params.seed) % 14);
    const events = schedule.events.map((ev) => ({ ...ev }));
    const pivot = events.find((ev) => ev.type === 'key' && ev.index === injectIdx);
    const stunMs = 250;
    const adjusted = events.map((ev) =>
      pivot && ev.atMs >= pivot.atMs ? { ...ev, atMs: ev.atMs + stunMs } : ev
    );
    if (pivot) {
      const insertAt = adjusted.findIndex((ev) => ev.type === 'key' && ev.index === injectIdx);
      adjusted.splice(insertAt, 0, {
        atMs: Math.max(200, pivot.atMs - 20),
        type: 'stun',
        index: injectIdx - 1,
      });
    }
    const lastKey = adjusted[adjusted.length - 1];
    return {
      roundNumber: params.roundNumber,
      totalMs: lastKey ? lastKey.atMs : schedule.totalMs + stunMs,
      events: adjusted,
      accuracyPct: Math.round((26 / 27) * 1000) / 10,
      mistakes: 1,
    };
  }

  return schedule;
}

export function extractOffsetsFromBotSchedule(schedule: BotRoundSchedule): number[] {
  const out: number[] = [];
  for (const ev of schedule.events) {
    if (ev.type === 'key') {
      out.push(ev.atMs);
    }
  }
  return out.length === GAME_CONFIG.alphabetLength
    ? out
    : buildBotGhostOffsets(schedule.totalMs, GAME_CONFIG.alphabetLength);
}

export function buildBotCupSitting(params: {
  botUserId: string;
  matchId: string;
  roundKind: CupRoundKind;
  seriesFormat: 3 | 5;
  bestHumanMsToday: number | null;
  limitMs?: number | undefined;
}): CupSittingRecord {
  const limitMs = params.limitMs ?? CUP_ROUND_LIMIT_MS;
  const rounds: CupSittingRecord['rounds'] = [];
  for (let r = 1; r <= params.seriesFormat; r++) {
    const schedule = buildBotRoundScheduleForCup({
      roundKind: params.roundKind,
      roundNumber: r,
      bestHumanMsToday: params.bestHumanMsToday,
      seed: `${params.matchId}:${params.botUserId}:r${r}`,
    });
    const offsetsMs = extractOffsetsFromBotSchedule(schedule);
    const finished = schedule.totalMs <= limitMs;
    const cursor = finished
      ? ALPHABET.length
      : offsetsMs.filter((t) => t <= limitMs).length;
    rounds.push({
      roundNumber: r,
      timeMs: finished ? schedule.totalMs : null,
      completed: finished,
      cursor,
      mistakes: schedule.mistakes,
      accuracyPct: schedule.accuracyPct,
      offsetsMs,
      keyLog: offsetsMs.map((t, idx) => [idx, t, true] as const),
    });
  }
  return {
    userId: params.botUserId,
    submittedAt: Date.now(),
    rounds,
  };
}

function getReserveRoundForSitting(
  sitting: CupSittingRecord,
  roundNumber: number,
  seedKey: string
): CupSittingRecord['rounds'][number] {
  const exact = sitting.rounds.find((r) => r.roundNumber === roundNumber);
  if (exact) return exact;

  const completed = sitting.rounds.filter((r) => r.completed && r.timeMs !== null);
  const template = completed[0] ?? sitting.rounds[0];
  if (!template) {
    const fallbackOffsets = buildBotGhostOffsets(7500, ALPHABET.length);
    return {
      roundNumber,
      timeMs: 7500,
      completed: true,
      cursor: ALPHABET.length,
      mistakes: 1,
      accuracyPct: 96.3,
      offsetsMs: fallbackOffsets,
      keyLog: fallbackOffsets.map((t, idx) => [idx, t, true] as const),
    };
  }

  // If the contender never finished any round in this sitting, preserve their authentic DNF
  // progress instead of fabricating a synthetic completed run!
  if (completed.length === 0) {
    return {
      roundNumber,
      timeMs: null,
      completed: false,
      cursor: Math.max(0, Math.min(ALPHABET.length, template.cursor)),
      mistakes: template.mistakes,
      accuracyPct: template.accuracyPct,
      offsetsMs: [...template.offsetsMs],
      keyLog: [...template.keyLog],
    };
  }

  const avgMs = Math.round(
    completed.reduce((sum, r) => sum + (r.timeMs ?? 7500), 0) / completed.length
  );
  const rng = mulberry32(hash32(`${seedKey}:reserve:${roundNumber}`));
  const variedMs = Math.max(2600, Math.round(avgMs * seededRange(rng, 0.97, 1.04)));
  const offsetsMs = scaleGhostOffsets(template.offsetsMs, variedMs, ALPHABET.length);

  return {
    roundNumber,
    timeMs: variedMs,
    completed: true,
    cursor: ALPHABET.length,
    mistakes: template.mistakes,
    accuracyPct: template.accuracyPct,
    offsetsMs,
    keyLog: offsetsMs.map((t, idx) => [idx, t, true] as const),
  };
}

function toRoundPlayerLog(
  userId: string,
  round: CupSittingRecord['rounds'][number]
): CupRoundPlayerLog {
  const offsets =
    round.offsetsMs.length > 0
      ? round.offsetsMs
      : round.keyLog.length > 0
        ? extractOffsetsFromKeyLog(round.keyLog)
        : [];
  return {
    userId,
    timeMs: round.timeMs,
    completed: round.completed,
    cursor: round.cursor,
    mistakes: round.mistakes,
    accuracyPct: round.accuracyPct,
    offsetsMs: offsets,
  };
}

export function resolveCupRoundWinner(
  p1: CupParticipant,
  p2: CupParticipant,
  r1: CupRoundPlayerLog,
  r2: CupRoundPlayerLog
): string {
  if (r1.completed && !r2.completed) return p1.userId;
  if (!r1.completed && r2.completed) return p2.userId;
  if (r1.completed && r2.completed && r1.timeMs !== null && r2.timeMs !== null) {
    if (r1.timeMs !== r2.timeMs) {
      return r1.timeMs < r2.timeMs ? p1.userId : p2.userId;
    }
    if (r1.mistakes !== r2.mistakes) {
      return r1.mistakes < r2.mistakes ? p1.userId : p2.userId;
    }
  }
  if (r1.cursor !== r2.cursor) {
    return r1.cursor > r2.cursor ? p1.userId : p2.userId;
  }
  return p1.seed <= p2.seed ? p1.userId : p2.userId;
}

export function resolveCupSeriesMatch(params: {
  match: CupMatch;
  p1Sitting: CupSittingRecord;
  p2Sitting: CupSittingRecord;
}): {
  scores: Record<string, number>;
  winnerUserId: string;
  loserUserId: string;
  rounds: CupMatchRoundReplay[];
} {
  const { match, p1Sitting, p2Sitting } = params;
  const p1 = match.p1;
  const p2 = match.p2;
  if (!p1 || !p2) {
    throw new Error(`Cannot resolve match ${match.matchId} without both players`);
  }

  const winsNeeded = getCupWinsNeeded(match.seriesFormat);
  let p1Wins = 0;
  let p2Wins = 0;
  const rounds: CupMatchRoundReplay[] = [];

  for (let r = 1; r <= match.seriesFormat; r++) {
    if (p1Wins >= winsNeeded || p2Wins >= winsNeeded) break;
    const raw1 = getReserveRoundForSitting(p1Sitting, r, `${match.matchId}:${p1.userId}`);
    const raw2 = getReserveRoundForSitting(p2Sitting, r, `${match.matchId}:${p2.userId}`);
    const log1 = toRoundPlayerLog(p1.userId, raw1);
    const log2 = toRoundPlayerLog(p2.userId, raw2);
    const roundWinnerId = resolveCupRoundWinner(p1, p2, log1, log2);
    if (roundWinnerId === p1.userId) p1Wins += 1;
    else p2Wins += 1;

    rounds.push({
      roundNumber: r,
      sequence: [...ALPHABET],
      winnerUserId: roundWinnerId,
      p1: log1,
      p2: log2,
    });
  }

  const winnerUserId = p1Wins >= p2Wins ? p1.userId : p2.userId;
  const loserUserId = winnerUserId === p1.userId ? p2.userId : p1.userId;
  return {
    scores: {
      [p1.userId]: p1Wins,
      [p2.userId]: p2Wins,
    },
    winnerUserId,
    loserUserId,
    rounds,
  };
}

export function applyMatchForfeit(match: CupMatch): CupMatch {
  const p1 = match.p1;
  const p2 = match.p2;
  if (!p1 && !p2) return match;
  if (p1 && !p2) {
    return {
      ...match,
      status: 'finished',
      winnerUserId: p1.userId,
      scores: { [p1.userId]: getCupWinsNeeded(match.seriesFormat) },
      forfeitReason: 'bye',
      canWatch: false,
    };
  }
  if (!p1 && p2) {
    return {
      ...match,
      status: 'finished',
      winnerUserId: p2.userId,
      scores: { [p2.userId]: getCupWinsNeeded(match.seriesFormat) },
      forfeitReason: 'bye',
      canWatch: false,
    };
  }
  if (!p1 || !p2) return match;

  const winsNeeded = getCupWinsNeeded(match.seriesFormat);
  const p1Played = match.playedBy.includes(p1.userId);
  const p2Played = match.playedBy.includes(p2.userId);

  // Bots never no-show: if a human misses the round window against a bot,
  // it is always a forfeit loss ("No-show") for the human, never a win.
  if (!p1.isBot && p2.isBot) {
    if (p1Played) {
      return {
        ...match,
        status: 'finished',
        winnerUserId: p1.userId,
        scores: { [p1.userId]: winsNeeded, [p2.userId]: 0 },
        forfeitReason: 'no-show-p2',
        canWatch: false,
      };
    }
    return {
      ...match,
      status: 'finished',
      winnerUserId: p2.userId,
      scores: { [p1.userId]: 0, [p2.userId]: winsNeeded },
      forfeitReason: 'no-show-p1',
      canWatch: false,
    };
  }
  if (p1.isBot && !p2.isBot) {
    if (p2Played) {
      return {
        ...match,
        status: 'finished',
        winnerUserId: p2.userId,
        scores: { [p1.userId]: 0, [p2.userId]: winsNeeded },
        forfeitReason: 'no-show-p1',
        canWatch: false,
      };
    }
    return {
      ...match,
      status: 'finished',
      winnerUserId: p1.userId,
      scores: { [p1.userId]: winsNeeded, [p2.userId]: 0 },
      forfeitReason: 'no-show-p2',
      canWatch: false,
    };
  }

  if (p1Played && !p2Played) {
    return {
      ...match,
      status: 'finished',
      winnerUserId: p1.userId,
      scores: { [p1.userId]: winsNeeded, [p2.userId]: 0 },
      forfeitReason: 'no-show-p2',
      canWatch: false,
    };
  }
  if (!p1Played && p2Played) {
    return {
      ...match,
      status: 'finished',
      winnerUserId: p2.userId,
      scores: { [p1.userId]: 0, [p2.userId]: winsNeeded },
      forfeitReason: 'no-show-p1',
      canWatch: false,
    };
  }

  // Neither human played: double no-show — NEVER award a human a free win.
  return {
    ...match,
    status: 'finished',
    winnerUserId: null,
    scores: { [p1.userId]: 0, [p2.userId]: 0 },
    forfeitReason: 'double-no-show-seed',
    canWatch: false,
  };
}

export function createCupBotParticipant(dayKey: string, slotIndex: number, seed: number): CupParticipant {
  const nameSuffix =
    CUP_BOT_SUFFIXES[slotIndex % CUP_BOT_SUFFIXES.length] ?? pickSmartBotName(`${dayKey}:${slotIndex}`);
  return {
    userId: `cupbot-${dayKey}-${slotIndex + 1}`,
    username: `Bot ${nameSuffix}`,
    avatarUrl: null,
    rating: 1000 + ((slotIndex * 45) % 400),
    seed,
    isBot: true,
  };
}

function makeEmptyGroupMatch(params: {
  dayKey: string;
  groupIndex: number;
  suffix: string;
  roundKind: CupRoundKind;
  roundLabel: string;
  bracketSlot: number;
  p1: CupParticipant | null;
  p2: CupParticipant | null;
  windowStartAt: number;
  windowEndAt: number;
}): CupMatch {
  const scores: Record<string, number> = {};
  if (params.p1) scores[params.p1.userId] = 0;
  if (params.p2) scores[params.p2.userId] = 0;
  return {
    matchId: `cup-${params.dayKey}-g${params.groupIndex}-${params.suffix}`,
    roundKind: params.roundKind,
    roundLabel: params.roundLabel,
    groupIndex: params.groupIndex,
    bracketSlot: params.bracketSlot,
    seriesFormat: 3,
    limitMs: CUP_ROUND_LIMIT_MS,
    windowStartAt: params.windowStartAt,
    windowEndAt: params.windowEndAt,
    p1: params.p1,
    p2: params.p2,
    status: params.p1 && params.p2 ? 'open' : 'pending',
    scores,
    winnerUserId: null,
    playedBy: [],
    rounds: [],
    canWatch: false,
  };
}

/**
 * Randomly distributes human entrants across 2, 4, or 8 groups of 4,
 * fills remaining slots with Bots, and initializes GSL group cards.
 */
export function buildInitialCupGroups(params: {
  dayKey: string;
  humans: readonly Omit<CupParticipant, 'seed' | 'groupIndex'>[];
}): { groups: CupGroup[]; bracketSize: CupBracketSize } {
  const { dayKey } = params;
  const groupCount = determineCupGroupCount(params.humans.length);
  const bracketSize = determineCupBracketSize(groupCount);
  const windows = getCupWindowSchedule(dayKey, bracketSize);
  const groupWindow = windows.find((w) => w.phase === 'groups')!;

  const maxHumans = groupCount * 4;
  const candidateHumans =
    params.humans.length > maxHumans
      ? [params.humans[0]!, ...params.humans.slice(1, maxHumans)]
      : [...params.humans];
  const shuffledHumans = candidateHumans;
  const rng = mulberry32(hash32(`${dayKey}:cup-draw:${shuffledHumans.length}`));
  for (let i = shuffledHumans.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = shuffledHumans[i];
    const b = shuffledHumans[j];
    if (a && b) {
      shuffledHumans[i] = b;
      shuffledHumans[j] = a;
    }
  }

  const slotsByGroup: Array<Array<CupParticipant>> = Array.from({ length: groupCount }, () => []);
  shuffledHumans.forEach((h, idx) => {
    const gIdx = idx % groupCount;
    slotsByGroup[gIdx]!.push({
      ...h,
      seed: idx + 1,
      groupIndex: gIdx,
      isBot: false,
    });
  });

  let botCounter = 0;
  let nextSeed = shuffledHumans.length + 1;
  for (let gIdx = 0; gIdx < groupCount; gIdx++) {
    const bucket = slotsByGroup[gIdx]!;
    while (bucket.length < 4) {
      const bot = createCupBotParticipant(dayKey, botCounter, nextSeed);
      bot.groupIndex = gIdx;
      bucket.push(bot);
      botCounter += 1;
      nextSeed += 1;
    }
  }

  const groups: CupGroup[] = slotsByGroup.map((players, gIdx) => {
    const groupLetter = String.fromCharCode(65 + gIdx);
    const p1 = players[0]!;
    const p2 = players[1]!;
    const p3 = players[2]!;
    const p4 = players[3]!;

    const m1 = makeEmptyGroupMatch({
      dayKey,
      groupIndex: gIdx,
      suffix: 'm1',
      roundKind: 'group-open',
      roundLabel: `Group ${groupLetter} · Opening A`,
      bracketSlot: 0,
      p1,
      p2,
      windowStartAt: groupWindow.startAt,
      windowEndAt: groupWindow.endAt,
    });
    const m2 = makeEmptyGroupMatch({
      dayKey,
      groupIndex: gIdx,
      suffix: 'm2',
      roundKind: 'group-open',
      roundLabel: `Group ${groupLetter} · Opening B`,
      bracketSlot: 1,
      p1: p3,
      p2: p4,
      windowStartAt: groupWindow.startAt,
      windowEndAt: groupWindow.endAt,
    });
    const m3 = makeEmptyGroupMatch({
      dayKey,
      groupIndex: gIdx,
      suffix: 'win',
      roundKind: 'group-winners',
      roundLabel: `Group ${groupLetter} · Winners'`,
      bracketSlot: 2,
      p1: null,
      p2: null,
      windowStartAt: groupWindow.startAt,
      windowEndAt: groupWindow.endAt,
    });
    const m4 = makeEmptyGroupMatch({
      dayKey,
      groupIndex: gIdx,
      suffix: 'elim',
      roundKind: 'group-elim',
      roundLabel: `Group ${groupLetter} · Elimination`,
      bracketSlot: 3,
      p1: null,
      p2: null,
      windowStartAt: groupWindow.startAt,
      windowEndAt: groupWindow.endAt,
    });
    const m5 = makeEmptyGroupMatch({
      dayKey,
      groupIndex: gIdx,
      suffix: 'dec',
      roundKind: 'group-decider',
      roundLabel: `Group ${groupLetter} · Decider`,
      bracketSlot: 4,
      p1: null,
      p2: null,
      windowStartAt: groupWindow.startAt,
      windowEndAt: groupWindow.endAt,
    });

    return {
      groupIndex: gIdx,
      name: `Group ${groupLetter}`,
      participants: players,
      matches: [m1, m2, m3, m4, m5],
      firstSeedUserId: null,
      secondSeedUserId: null,
      eliminatedUserIds: [],
    };
  });

  return { groups, bracketSize };
}

function getParticipantFromMatch(match: CupMatch, winnerOrLoser: 'winner' | 'loser'): CupParticipant | null {
  if (match.status !== 'finished' || !match.winnerUserId || !match.p1 || !match.p2) return null;
  if (winnerOrLoser === 'winner') {
    return match.winnerUserId === match.p1.userId ? match.p1 : match.p2;
  }
  return match.winnerUserId === match.p1.userId ? match.p2 : match.p1;
}

function populateMatchParticipants(
  match: CupMatch,
  p1: CupParticipant | null,
  p2: CupParticipant | null
): CupMatch {
  const nextP1 = match.p1 ?? p1;
  const nextP2 = match.p2 ?? p2;
  if (!nextP1 && !nextP2) return match;
  if (nextP1 === match.p1 && nextP2 === match.p2) return match;
  const scores: Record<string, number> = { ...match.scores };
  if (nextP1 && scores[nextP1.userId] === undefined) scores[nextP1.userId] = 0;
  if (nextP2 && scores[nextP2.userId] === undefined) scores[nextP2.userId] = 0;
  return {
    ...match,
    p1: nextP1,
    p2: nextP2,
    status:
      match.status === 'finished'
        ? 'finished'
        : nextP1 && nextP2
          ? 'open'
          : 'pending',
    scores,
  };
}

function autoResolveBotVsBotIfReady(
  match: CupMatch,
  bestHumanMsToday: number | null,
  sittings: Record<string, CupSittingRecord>
): CupMatch {
  if (match.status === 'finished' || !match.p1 || !match.p2) return match;
  if (!match.p1.isBot || !match.p2.isBot) return match;

  const s1 = buildBotCupSitting({
    botUserId: match.p1.userId,
    matchId: match.matchId,
    roundKind: match.roundKind,
    seriesFormat: match.seriesFormat,
    bestHumanMsToday,
    limitMs: match.limitMs,
  });
  const s2 = buildBotCupSitting({
    botUserId: match.p2.userId,
    matchId: match.matchId,
    roundKind: match.roundKind,
    seriesFormat: match.seriesFormat,
    bestHumanMsToday,
    limitMs: match.limitMs,
  });
  sittings[`${match.matchId}:${match.p1.userId}`] = s1;
  sittings[`${match.matchId}:${match.p2.userId}`] = s2;

  const resolved = resolveCupSeriesMatch({ match, p1Sitting: s1, p2Sitting: s2 });
  return {
    ...match,
    status: 'finished',
    scores: resolved.scores,
    winnerUserId: resolved.winnerUserId,
    playedBy: [match.p1.userId, match.p2.userId],
    rounds: resolved.rounds,
    canWatch: true,
  };
}

/**
 * Pure GSL group step:
 * 1) Propagates M1+M2 -> M3 (Winners) & M4 (Elimination)
 * 2) Propagates L(M3)+W(M4) -> M5 (Decider)
 * 3) Auto-resolves Bot vs Bot matches so they are immediately watchable
 * 4) If forceCloseForfeits=true, closes any unfinished group match via forfeit rules sequentially
 */
export function resolveGslGroupStep(params: {
  group: CupGroup;
  forceCloseForfeits: boolean;
  bestHumanMsToday: number | null;
  sittings: Record<string, CupSittingRecord>;
  onAdvanceLog?: (msg: string) => void;
}): CupGroup {
  const { forceCloseForfeits, bestHumanMsToday, sittings, onAdvanceLog } = params;
  let [m1, m2, m3, m4, m5] = params.group.matches;

  const finishOpening = (m: CupMatch): CupMatch => {
    let next = autoResolveBotVsBotIfReady(m, bestHumanMsToday, sittings);
    if (forceCloseForfeits && next.status !== 'finished') {
      next = applyMatchForfeit(next);
      onAdvanceLog?.(
        `[cup] Group ${params.group.name} ${next.matchId} forfeit-resolved -> ${next.winnerUserId} (${next.forfeitReason ?? 'win'})`
      );
    }
    return next;
  };

  m1 = finishOpening(m1);
  m2 = finishOpening(m2);

  if (m1.status === 'finished' && m2.status === 'finished') {
    const w1 = getParticipantFromMatch(m1, 'winner');
    const w2 = getParticipantFromMatch(m2, 'winner');
    const l1 = getParticipantFromMatch(m1, 'loser');
    const l2 = getParticipantFromMatch(m2, 'loser');
    m3 = populateMatchParticipants(m3, w1, w2);
    m4 = populateMatchParticipants(m4, l1, l2);
  }

  const finishMid = (m: CupMatch): CupMatch => {
    if (!m.p1 && !m.p2) return m;
    if (m.p1 && m.p2) {
      let next = autoResolveBotVsBotIfReady(m, bestHumanMsToday, sittings);
      if (forceCloseForfeits && next.status !== 'finished') {
        next = applyMatchForfeit(next);
        onAdvanceLog?.(
          `[cup] Group ${params.group.name} ${next.matchId} forfeit-resolved -> ${next.winnerUserId ?? 'none'} (${next.forfeitReason ?? 'win'})`
        );
      }
      return next;
    }
    if (forceCloseForfeits && m.status !== 'finished') {
      const bye = applyMatchForfeit(m);
      onAdvanceLog?.(
        `[cup] Group ${params.group.name} ${bye.matchId} bye -> ${bye.winnerUserId ?? 'none'}`
      );
      return bye;
    }
    return m;
  };

  m3 = finishMid(m3);
  m4 = finishMid(m4);

  if (m3.status === 'finished' && m4.status === 'finished') {
    const l3 = getParticipantFromMatch(m3, 'loser');
    const w4 = getParticipantFromMatch(m4, 'winner');
    m5 = populateMatchParticipants(m5, l3, w4);
    m5 = finishMid(m5);
  }

  const firstSeedUserId = m3.status === 'finished' ? m3.winnerUserId : null;
  const elimLoser = getParticipantFromMatch(m4, 'loser')?.userId ?? null;
  const deciderWinner = m5.status === 'finished' ? m5.winnerUserId : null;
  const deciderLoser = getParticipantFromMatch(m5, 'loser')?.userId ?? null;
  const eliminatedUserIds = [elimLoser, deciderLoser].filter(
    (id): id is string => Boolean(id)
  );

  return {
    ...params.group,
    matches: [m1, m2, m3, m4, m5],
    firstSeedUserId,
    secondSeedUserId: deciderWinner,
    eliminatedUserIds,
  };
}

function findParticipantInGroup(group: CupGroup, userId: string | null): CupParticipant | null {
  if (!userId) return null;
  return group.participants.find((p) => p.userId === userId) ?? null;
}

/**
 * Generates the empty playoff bracket structure (4, 8, or 16 players) for a day.
 */
export function createPlayoffScaffold(dayKey: string, bracketSize: CupBracketSize): CupMatch[] {
  const windows = getCupWindowSchedule(dayKey, bracketSize);
  const matches: CupMatch[] = [];

  const getWin = (phase: Exclude<CupPhase, 'finished'>) =>
    windows.find((w) => w.phase === phase)!;

  if (bracketSize === 16) {
    const r16Win = getWin('r16');
    for (let i = 0; i < 8; i++) {
      matches.push({
        matchId: `cup-${dayKey}-r16-${i + 1}`,
        roundKind: 'r16',
        roundLabel: `Round of 16 · Match ${i + 1}`,
        bracketSlot: i,
        seriesFormat: 3,
        limitMs: CUP_ROUND_LIMIT_MS,
        windowStartAt: r16Win.startAt,
        windowEndAt: r16Win.endAt,
        p1: null,
        p2: null,
        status: 'pending',
        scores: {},
        winnerUserId: null,
        playedBy: [],
        rounds: [],
        canWatch: false,
      });
    }
  }

  if (bracketSize >= 8) {
    const qfWin = getWin('quarters');
    for (let i = 0; i < 4; i++) {
      matches.push({
        matchId: `cup-${dayKey}-qf-${i + 1}`,
        roundKind: 'quarters',
        roundLabel: `Quarterfinal ${i + 1}`,
        bracketSlot: i,
        seriesFormat: 3,
        limitMs: CUP_ROUND_LIMIT_MS,
        windowStartAt: qfWin.startAt,
        windowEndAt: qfWin.endAt,
        p1: null,
        p2: null,
        status: 'pending',
        scores: {},
        winnerUserId: null,
        playedBy: [],
        rounds: [],
        canWatch: false,
      });
    }
  }

  const sfWin = getWin('semis');
  for (let i = 0; i < 2; i++) {
    matches.push({
      matchId: `cup-${dayKey}-sf-${i + 1}`,
      roundKind: 'semis',
      roundLabel: `Semifinal ${i + 1}`,
      bracketSlot: i,
      seriesFormat: 3,
      limitMs: CUP_ROUND_LIMIT_MS,
      windowStartAt: sfWin.startAt,
      windowEndAt: sfWin.endAt,
      p1: null,
      p2: null,
      status: 'pending',
      scores: {},
      winnerUserId: null,
      playedBy: [],
      rounds: [],
      canWatch: false,
    });
  }

  const finalWin = getWin('final');
  matches.push({
    matchId: `cup-${dayKey}-final`,
    roundKind: 'final',
    roundLabel: 'Grand Final',
    bracketSlot: 0,
    seriesFormat: 5,
    limitMs: CUP_ROUND_LIMIT_MS,
    windowStartAt: finalWin.startAt,
    windowEndAt: finalWin.endAt,
    p1: null,
    p2: null,
    status: 'pending',
    scores: {},
    winnerUserId: null,
    playedBy: [],
    rounds: [],
    canWatch: false,
  });

  return matches;
}

/**
 * Populates first playoff round pairs from finished GSL groups, propagates winners through
 * R16 -> QF -> SF -> Grand Final, resolves Bot vs Bot matches, and resolves forfeits when
 * each round window closes.
 */
export function resolvePlayoffBracketStep(params: {
  groups: readonly CupGroup[];
  playoffMatches: readonly CupMatch[];
  bracketSize: CupBracketSize;
  nowMs: number;
  bestHumanMsToday: number | null;
  sittings: Record<string, CupSittingRecord>;
  forceCloseForfeits?: boolean;
  onAdvanceLog?: (msg: string) => void;
}): { playoffMatches: CupMatch[]; champion: CupParticipant | null } {
  const {
    groups,
    bracketSize,
    nowMs,
    bestHumanMsToday,
    sittings,
    forceCloseForfeits = true,
    onAdvanceLog,
  } = params;
  const next = params.playoffMatches.map((m) => ({ ...m, scores: { ...m.scores } }));

  const groupsFinished = groups.every(
    (g) => Boolean(g.firstSeedUserId && g.secondSeedUserId)
  );

  if (groupsFinished) {
    const firstRoundKind: CupRoundKind =
      bracketSize === 16 ? 'r16' : bracketSize === 8 ? 'quarters' : 'semis';
    const firstRound = next.filter((m) => m.roundKind === firstRoundKind);
    const numGroups = groups.length;
    for (let i = 0; i < firstRound.length; i++) {
      const m = firstRound[i]!;
      if (m.p1 && m.p2) continue;
      const gA = groups[i % numGroups];
      const gB = groups[(numGroups - 1 - (i % numGroups) + (i >= numGroups ? 1 : 0)) % numGroups];
      const p1 = gA ? findParticipantInGroup(gA, gA.firstSeedUserId) : null;
      const oppGroup = gB && gB.groupIndex !== gA?.groupIndex ? gB : groups[(i + 1) % numGroups];
      const p2 = oppGroup ? findParticipantInGroup(oppGroup, oppGroup.secondSeedUserId) : null;
      const idx = next.findIndex((x) => x.matchId === m.matchId);
      if (idx >= 0) {
        next[idx] = populateMatchParticipants(m, p1, p2);
      }
    }
  }

  const order: CupRoundKind[] =
    bracketSize === 16
      ? ['r16', 'quarters', 'semis', 'final']
      : bracketSize === 8
        ? ['quarters', 'semis', 'final']
        : ['semis', 'final'];

  for (let rIdx = 0; rIdx < order.length; rIdx++) {
    const rk = order[rIdx]!;
    const roundMatches = next
      .filter((m) => m.roundKind === rk)
      .sort((a, b) => a.bracketSlot - b.bracketSlot);

    for (const m of roundMatches) {
      const arrIdx = next.findIndex((x) => x.matchId === m.matchId);
      if (arrIdx < 0) continue;
      let updated = next[arrIdx]!;
      updated = autoResolveBotVsBotIfReady(updated, bestHumanMsToday, sittings);
      if (
        forceCloseForfeits &&
        updated.status !== 'finished' &&
        (updated.p1 || updated.p2) &&
        nowMs >= updated.windowEndAt
      ) {
        updated = applyMatchForfeit(updated);
        onAdvanceLog?.(
          `[cup] Playoff ${updated.matchId} window closed -> ${updated.winnerUserId ?? 'none'} (${updated.forfeitReason ?? 'win'})`
        );
      }
      next[arrIdx] = updated;
    }

    const nextRk = order[rIdx + 1];
    if (nextRk) {
      const resolvedRoundMatches = next
        .filter((m) => m.roundKind === rk)
        .sort((a, b) => a.bracketSlot - b.bracketSlot);
      const nextRoundMatches = next
        .filter((m) => m.roundKind === nextRk)
        .sort((a, b) => a.bracketSlot - b.bracketSlot);
      for (let slot = 0; slot < nextRoundMatches.length; slot++) {
        const feedA = resolvedRoundMatches[slot * 2];
        const feedB = resolvedRoundMatches[slot * 2 + 1];
        const winA = feedA ? getParticipantFromMatch(feedA, 'winner') : null;
        const winB = feedB ? getParticipantFromMatch(feedB, 'winner') : null;
        const target = nextRoundMatches[slot];
        if (!target) continue;
        const targetIdx = next.findIndex((x) => x.matchId === target.matchId);
        if (targetIdx >= 0 && (winA || winB)) {
          const prevStatus = next[targetIdx]!.status;
          next[targetIdx] = populateMatchParticipants(next[targetIdx]!, winA, winB);
          if (prevStatus === 'pending' && next[targetIdx]!.status === 'open' && winA && winB) {
            onAdvanceLog?.(
              `[cup] Advanced ${winA.username} vs ${winB.username} into ${next[targetIdx]!.roundLabel}`
            );
          }
        }
      }
    }
  }

  // Final check on Grand Final after propagation (e.g. two bots reached Final or deadline passed)
  const finalIdx = next.findIndex((m) => m.roundKind === 'final');
  let champion: CupParticipant | null = null;
  if (finalIdx >= 0) {
    let f = next[finalIdx]!;
    f = autoResolveBotVsBotIfReady(f, bestHumanMsToday, sittings);
    if (forceCloseForfeits && f.status !== 'finished' && (f.p1 || f.p2) && nowMs >= f.windowEndAt) {
      f = applyMatchForfeit(f);
      onAdvanceLog?.(
        `[cup] Grand Final ${f.matchId} window closed -> Champion ${f.winnerUserId ?? 'none'} (${f.forfeitReason ?? 'win'})`
      );
    }
    next[finalIdx] = f;
    champion = getParticipantFromMatch(f, 'winner');
  }

  return { playoffMatches: next, champion };
}

export type CupSimpleStatusChip = 'SIGN-UPS OPEN' | 'LIVE NOW' | 'FINISHED';

export function getCupSimpleStatusChip(cup: {
  phase: CupPhase;
  champion: CupParticipant | null;
}): CupSimpleStatusChip {
  if (cup.phase === 'finished' || cup.champion) return 'FINISHED';
  if (cup.phase === 'joining') return 'SIGN-UPS OPEN';
  return 'LIVE NOW';
}

const STAGE_DEPTH: Record<string, { rank: number; label: string }> = {
  final: { rank: 5, label: 'Grand Final' },
  semis: { rank: 4, label: 'Semifinals' },
  quarters: { rank: 3, label: 'Quarterfinals' },
  r16: { rank: 2, label: 'Round of 16' },
  'group-decider': { rank: 1, label: 'Groups (Decider)' },
  'group-winners': { rank: 1, label: 'Groups' },
  'group-elim': { rank: 1, label: 'Groups' },
  'group-open': { rank: 1, label: 'Groups' },
  'group-opening': { rank: 1, label: 'Groups' },
};

export function findBestHumanInCup(cup: {
  groups: readonly CupGroup[];
  playoffMatches: readonly CupMatch[];
  entrants?: readonly CupParticipant[] | undefined;
  champion: CupParticipant | null;
}): { username: string; userId: string; stage: string } | null {
  if (cup.champion && !cup.champion.isBot) {
    return {
      username: cup.champion.username,
      userId: cup.champion.userId,
      stage: 'Champion',
    };
  }

  let best: { username: string; userId: string; stage: string; depth: number } | null = null;
  const consider = (p: CupParticipant | null, roundKind: string) => {
    if (!p || p.isBot) return;
    const info = STAGE_DEPTH[roundKind] ?? { rank: 1, label: 'Groups' };
    if (!best || info.rank > best.depth) {
      best = { username: p.username, userId: p.userId, stage: info.label, depth: info.rank };
    }
  };

  for (const m of cup.playoffMatches) {
    consider(m.p1, m.roundKind);
    consider(m.p2, m.roundKind);
  }
  for (const g of cup.groups) {
    for (const m of g.matches) {
      consider(m.p1, m.roundKind);
      consider(m.p2, m.roundKind);
    }
    for (const p of g.participants) {
      consider(p, 'group-opening');
    }
  }
  if (!best && cup.entrants) {
    const firstHuman = cup.entrants.find((e) => !e.isBot);
    if (firstHuman) {
      return { username: firstHuman.username, userId: firstHuman.userId, stage: 'Sign-ups' };
    }
  }
  if (!best) return null;
  const resolved = best as { username: string; userId: string; stage: string; depth: number };
  return { username: resolved.username, userId: resolved.userId, stage: resolved.stage };
}

export function getCupFinalBestTimeMs(playoffMatches: readonly CupMatch[]): number | null {
  const finalM = playoffMatches.find((m) => m.roundKind === 'final');
  if (!finalM || finalM.rounds.length === 0) return null;
  let best: number | null = null;
  for (const r of finalM.rounds) {
    for (const t of [r.p1?.timeMs, r.p2?.timeMs]) {
      if (typeof t === 'number' && t > 0 && (best === null || t < best)) {
        best = t;
      }
    }
  }
  return best;
}

export function getViewerCupSummaryLine(
  cup: {
    joined: boolean;
    phase: CupPhase;
    champion: CupParticipant | null;
    groups: readonly CupGroup[];
    playoffMatches: readonly CupMatch[];
    viewerActiveMatch: CupMatch | null;
    viewerEliminated: boolean;
  },
  viewerId: string | null
): string {
  if (!viewerId || !cup.joined) {
    return "You didn't enter today";
  }
  if (cup.champion && !cup.champion.isBot && cup.champion.userId === viewerId) {
    return 'You: Champion 🏆';
  }

  const allMatches: CupMatch[] = [
    ...cup.playoffMatches,
    ...cup.groups.flatMap((g) => g.matches),
  ];
  // Find the deepest finished match where the viewer lost
  const lostMatches = allMatches
    .filter(
      (m) =>
        m.status === 'finished' &&
        m.winnerUserId &&
        m.winnerUserId !== viewerId &&
        (m.p1?.userId === viewerId || m.p2?.userId === viewerId)
    )
    .sort(
      (a, b) =>
        (STAGE_DEPTH[b.roundKind]?.rank ?? 0) - (STAGE_DEPTH[a.roundKind]?.rank ?? 0)
    );

  if (!cup.viewerEliminated && cup.viewerActiveMatch) {
    const rk = cup.viewerActiveMatch.roundKind;
    if (rk === 'group-elim') {
      return 'You: Lower Bracket · Elimination';
    }
    if (rk === 'group-decider') {
      return 'You: Group Decider · Win & In';
    }
    const stageLabel =
      STAGE_DEPTH[rk]?.label ?? cup.viewerActiveMatch.roundLabel;
    return `You: alive in ${stageLabel}`;
  }

  if (cup.viewerEliminated || lostMatches.length > 0) {
    const elimMatch = lostMatches[0];
    if (elimMatch) {
      const opp = elimMatch.p1?.userId === viewerId ? elimMatch.p2 : elimMatch.p1;
      const stageLabel = STAGE_DEPTH[elimMatch.roundKind]?.label ?? elimMatch.roundLabel;
      const oppLabel = opp ? opp.username : 'opponent';
      return `You: out in ${stageLabel} vs ${oppLabel}`;
    }
    return 'You: eliminated today';
  }

  if (cup.phase === 'joining') {
    return "You: entered in today's Cup";
  }
  return "You: competing in today's Cup";
}

export type CupCeremonyOutcome = {
  kind: 'winner' | 'runner-up' | 'third' | 'eliminated';
  stageLabel: string;
  opponentName?: string | undefined;
  finalTimeMs?: number | null | undefined;
};

export function getViewerCupCeremonyOutcome(
  cup: {
    phase: CupPhase;
    joined: boolean;
    champion: CupParticipant | null;
    groups: readonly CupGroup[];
    playoffMatches: readonly CupMatch[];
  },
  viewerId: string | null
): CupCeremonyOutcome | null {
  if (!viewerId || !cup.joined) return null;
  if (cup.phase !== 'finished' && !cup.champion) return null;

  const finalBestMs = getCupFinalBestTimeMs(cup.playoffMatches);
  if (cup.champion && !cup.champion.isBot && cup.champion.userId === viewerId) {
    return { kind: 'winner', stageLabel: 'Grand Final', finalTimeMs: finalBestMs };
  }

  const finalM = cup.playoffMatches.find((m) => m.roundKind === 'final');
  if (finalM && (finalM.p1?.userId === viewerId || finalM.p2?.userId === viewerId)) {
    const opp = finalM.p1?.userId === viewerId ? finalM.p2 : finalM.p1;
    return {
      kind: 'runner-up',
      stageLabel: 'Grand Final (#2)',
      opponentName: opp?.username,
      finalTimeMs: finalBestMs,
    };
  }

  const semiM = cup.playoffMatches.find(
    (m) => m.roundKind === 'semis' && (m.p1?.userId === viewerId || m.p2?.userId === viewerId)
  );
  if (semiM) {
    const opp = semiM.p1?.userId === viewerId ? semiM.p2 : semiM.p1;
    return {
      kind: 'third',
      stageLabel: 'Semifinals (#3)',
      opponentName: opp?.username,
    };
  }

  const allMatches = [...cup.playoffMatches, ...cup.groups.flatMap((g) => g.matches)];
  const lost = allMatches
    .filter(
      (m) =>
        m.status === 'finished' &&
        m.winnerUserId &&
        m.winnerUserId !== viewerId &&
        (m.p1?.userId === viewerId || m.p2?.userId === viewerId)
    )
    .sort(
      (a, b) =>
        (STAGE_DEPTH[b.roundKind]?.rank ?? 0) - (STAGE_DEPTH[a.roundKind]?.rank ?? 0)
    )[0];

  const opp = lost ? (lost.p1?.userId === viewerId ? lost.p2 : lost.p1) : null;
  return {
    kind: 'eliminated',
    stageLabel: lost ? (STAGE_DEPTH[lost.roundKind]?.label ?? lost.roundLabel) : 'Groups',
    opponentName: opp?.username,
  };
}

/**
 * Returns true if a finished match involving a human has a fake/simulated result
 * (e.g., a human awarded a win without playing, a double-no-show seed auto-win,
 * or a finished non-forfeit human match with zero played rounds).
 */
export function isFakeHumanCupMatch(match: CupMatch): boolean {
  if (match.status !== 'finished') return false;
  const humans = [match.p1, match.p2].filter((p): p is CupParticipant => Boolean(p && !p.isBot));
  if (humans.length === 0) return false;

  if (match.forfeitReason === 'double-no-show-seed' && match.winnerUserId !== null) {
    return true;
  }
  for (const h of humans) {
    if (match.winnerUserId === h.userId && match.forfeitReason !== 'bye') {
      if (!match.playedBy.includes(h.userId)) return true;
      if (!match.forfeitReason && match.rounds.length === 0) return true;
    }
  }
  if (!match.forfeitReason && match.rounds.length === 0) {
    return true;
  }
  return false;
}

/**
 * Returns true only if the match was genuinely played by its human participant(s)
 * with recorded round replays.
 */
export function isGenuinePlayedHumanCupMatch(match: CupMatch): boolean {
  if (match.status !== 'finished' || match.forfeitReason || match.rounds.length === 0) return false;
  const humans = [match.p1, match.p2].filter((p): p is CupParticipant => Boolean(p && !p.isBot));
  if (humans.length === 0) return false;
  return humans.every((h) => match.playedBy.includes(h.userId));
}

/**
 * Counts only genuinely played finished matches for a given player (never forfeits,
 * byes, or unplayed/simulated matches).
 */
export function countRealHumanMatchesPlayed(
  cup: {
    groups: readonly CupGroup[];
    playoffMatches: readonly CupMatch[];
  },
  userId: string | null
): number {
  if (!userId) return 0;
  const all = [...cup.groups.flatMap((g) => g.matches), ...cup.playoffMatches];
  let count = 0;
  for (const m of all) {
    if (
      m.status === 'finished' &&
      !m.forfeitReason &&
      m.rounds.length > 0 &&
      m.playedBy.includes(userId) &&
      (m.p1?.userId === userId || m.p2?.userId === userId)
    ) {
      count += 1;
    }
  }
  return count;
}

/**
 * Computes real per-player group standings (wins, losses, played) strictly from
 * finished group matches with real results (never fake/unplayed matches).
 */
export function getCupGroupStandings(
  group: CupGroup
): Record<string, { wins: number; losses: number; played: number }> {
  const table: Record<string, { wins: number; losses: number; played: number }> = {};
  for (const p of group.participants) {
    table[p.userId] = { wins: 0, losses: 0, played: 0 };
  }
  for (const m of group.matches) {
    if (m.status !== 'finished' || !m.p1 || !m.p2 || isFakeHumanCupMatch(m)) continue;
    if (!m.winnerUserId) continue;
    const winnerId = m.winnerUserId;
    const loserId = winnerId === m.p1.userId ? m.p2.userId : m.p1.userId;
    const wRow = table[winnerId];
    const lRow = table[loserId];
    if (wRow) {
      wRow.wins += 1;
      if (!m.forfeitReason && m.rounds.length > 0) wRow.played += 1;
    }
    if (lRow) {
      lRow.losses += 1;
      if (!m.forfeitReason && m.rounds.length > 0) lRow.played += 1;
    }
  }
  return table;
}

function samePair(a: CupMatch, b: CupMatch): boolean {
  if (!a.p1 || !a.p2 || !b.p1 || !b.p2) return false;
  return (
    (a.p1.userId === b.p1.userId && a.p2.userId === b.p2.userId) ||
    (a.p1.userId === b.p2.userId && a.p2.userId === b.p1.userId)
  );
}

/**
 * Detects and repairs any Cup state that contains fake/simulated human match results
 * (such as old double-no-show-seed human auto-wins or instant playoff forfeits).
 * Preserves every genuine played human match (e.g. a real opening win) and rebuilds
 * downstream slots cleanly so the player resumes from the first match they haven't played.
 */
export function repairFakeHumanCupState(params: {
  dayKey: string;
  bracketSize: CupBracketSize;
  groups: readonly CupGroup[];
  playoffMatches: readonly CupMatch[];
  sittings: Record<string, CupSittingRecord>;
  champion: CupParticipant | null;
  bestHumanMsToday: number | null;
}): {
  repaired: boolean;
  groups: CupGroup[];
  playoffMatches: CupMatch[];
  champion: CupParticipant | null;
} {
  const { dayKey, bracketSize, groups, playoffMatches, sittings, champion, bestHumanMsToday } =
    params;

  const allMatches = [...groups.flatMap((g) => g.matches), ...playoffMatches];
  const hasFakeMatch = allMatches.some((m) => isFakeHumanCupMatch(m));
  const finalMatch = playoffMatches.find((m) => m.roundKind === 'final') ?? null;
  const hasFakeChampion = Boolean(
    champion &&
      !champion.isBot &&
      (!finalMatch || !isGenuinePlayedHumanCupMatch(finalMatch) || finalMatch.winnerUserId !== champion.userId)
  );

  if (!hasFakeMatch && !hasFakeChampion) {
    return {
      repaired: false,
      groups: [...groups],
      playoffMatches: [...playoffMatches],
      champion,
    };
  }

  // Keep every genuine played human match (with real rounds) keyed by matchId
  const realHumanMatches = new Map<string, CupMatch>();
  for (const m of allMatches) {
    if (isGenuinePlayedHumanCupMatch(m)) {
      realHumanMatches.set(m.matchId, { ...m, canWatch: true });
    }
  }

  const windows = getCupWindowSchedule(dayKey, bracketSize);
  const groupWindow = windows.find((w) => w.phase === 'groups')!;

  const rebuiltGroups: CupGroup[] = groups.map((g) => {
    const [p1, p2, p3, p4] = g.participants;
    const groupLetter = String.fromCharCode(65 + g.groupIndex);
    const makeFresh = (
      suffix: string,
      roundKind: CupRoundKind,
      roundLabel: string,
      bracketSlot: number,
      a: CupParticipant | null,
      b: CupParticipant | null
    ): CupMatch =>
      makeEmptyGroupMatch({
        dayKey,
        groupIndex: g.groupIndex,
        suffix,
        roundKind,
        roundLabel,
        bracketSlot,
        p1: a,
        p2: b,
        windowStartAt: groupWindow.startAt,
        windowEndAt: groupWindow.endAt,
      });

    let m1 = makeFresh('m1', 'group-open', `Group ${groupLetter} · Opening A`, 0, p1 ?? null, p2 ?? null);
    let m2 = makeFresh('m2', 'group-open', `Group ${groupLetter} · Opening B`, 1, p3 ?? null, p4 ?? null);
    const m3 = makeFresh('m3', 'group-winners', `Group ${groupLetter} · Winners`, 2, null, null);
    const m4 = makeFresh('m4', 'group-elim', `Group ${groupLetter} · Elimination`, 3, null, null);
    const m5 = makeFresh('m5', 'group-decider', `Group ${groupLetter} · Decider`, 4, null, null);

    const r1 = realHumanMatches.get(m1.matchId);
    if (r1 && samePair(r1, m1)) m1 = r1;
    const r2 = realHumanMatches.get(m2.matchId);
    if (r2 && samePair(r2, m2)) m2 = r2;

    let stepped = resolveGslGroupStep({
      group: {
        ...g,
        matches: [m1, m2, m3, m4, m5],
        firstSeedUserId: null,
        secondSeedUserId: null,
        eliminatedUserIds: [],
      },
      forceCloseForfeits: false,
      bestHumanMsToday,
      sittings,
    });

    // Restore genuinely played M3/M4 if participants match, then re-step
    const nextMatches = [...stepped.matches] as [CupMatch, CupMatch, CupMatch, CupMatch, CupMatch];
    for (const idx of [2, 3] as const) {
      const cur = nextMatches[idx];
      const real = realHumanMatches.get(cur.matchId);
      if (real && samePair(real, cur)) {
        nextMatches[idx] = real;
      }
    }
    stepped = resolveGslGroupStep({
      group: { ...stepped, matches: nextMatches },
      forceCloseForfeits: false,
      bestHumanMsToday,
      sittings,
    });

    // Restore genuinely played M5 (Decider) if participants match
    const deciderReal = realHumanMatches.get(stepped.matches[4].matchId);
    if (deciderReal && samePair(deciderReal, stepped.matches[4])) {
      const mList = [...stepped.matches] as [CupMatch, CupMatch, CupMatch, CupMatch, CupMatch];
      mList[4] = deciderReal;
      stepped = resolveGslGroupStep({
        group: { ...stepped, matches: mList },
        forceCloseForfeits: false,
        bestHumanMsToday,
        sittings,
      });
    }

    return stepped;
  });

  // Rebuild playoffs cleanly without forfeiting unplayed human matches
  let rebuiltPlayoffs = createPlayoffScaffold(dayKey, bracketSize);
  for (let pass = 0; pass < 4; pass++) {
    const step = resolvePlayoffBracketStep({
      groups: rebuiltGroups,
      playoffMatches: rebuiltPlayoffs,
      bracketSize,
      nowMs: 0,
      bestHumanMsToday,
      sittings,
      forceCloseForfeits: false,
    });
    rebuiltPlayoffs = step.playoffMatches.map((m) => {
      const real = realHumanMatches.get(m.matchId);
      return real && samePair(real, m) ? real : m;
    });
  }
  const finalStep = resolvePlayoffBracketStep({
    groups: rebuiltGroups,
    playoffMatches: rebuiltPlayoffs,
    bracketSize,
    nowMs: 0,
    bestHumanMsToday,
    sittings,
    forceCloseForfeits: false,
  });
  rebuiltPlayoffs = finalStep.playoffMatches;
  const nextChampion = finalStep.champion;

  return {
    repaired: true,
    groups: rebuiltGroups,
    playoffMatches: rebuiltPlayoffs,
    champion: nextChampion,
  };
}

export function isCupMatchPlayableNow(
  match: CupMatch | null,
  viewerId: string | null
): boolean {
  if (!match || !viewerId || !match.p1 || !match.p2) return false;
  if (match.status === 'finished') return false;
  if (match.playedBy.includes(viewerId)) return false;
  return match.p1.userId === viewerId || match.p2.userId === viewerId;
}

export function computeRealCupPhase(params: {
  joined: boolean;
  champion: CupParticipant | null;
  viewerActiveMatch: CupMatch | null;
  groups: readonly CupGroup[];
  playoffMatches: readonly CupMatch[];
  bracketSize: CupBracketSize;
}): { phase: CupPhase; phaseLabel: string } {
  if (params.champion) {
    return { phase: 'finished', phaseLabel: 'Daily Cup Complete' };
  }
  if (!params.joined) {
    return { phase: 'joining', phaseLabel: 'Open Daily Cup' };
  }
  const activeKind = params.viewerActiveMatch?.roundKind;
  if (activeKind === 'final') return { phase: 'final', phaseLabel: 'Grand Final (Bo5)' };
  if (activeKind === 'semis') return { phase: 'semis', phaseLabel: 'Semifinals (Bo3)' };
  if (activeKind === 'quarters') return { phase: 'quarters', phaseLabel: 'Quarterfinals (Bo3)' };
  if (activeKind === 'r16') return { phase: 'r16', phaseLabel: 'Round of 16 (Bo3)' };
  if (
    activeKind === 'group-open' ||
    activeKind === 'group-winners' ||
    activeKind === 'group-elim' ||
    activeKind === 'group-decider'
  ) {
    return { phase: 'groups', phaseLabel: 'Group Stage (GSL Bo3)' };
  }

  const finalM = params.playoffMatches.find((m) => m.roundKind === 'final' && (m.p1 || m.p2));
  if (finalM) return { phase: 'final', phaseLabel: 'Grand Final (Bo5)' };
  const semiM = params.playoffMatches.find((m) => m.roundKind === 'semis' && (m.p1 || m.p2));
  if (semiM) return { phase: 'semis', phaseLabel: 'Semifinals (Bo3)' };
  const qfM = params.playoffMatches.find((m) => m.roundKind === 'quarters' && (m.p1 || m.p2));
  if (qfM) return { phase: 'quarters', phaseLabel: 'Quarterfinals (Bo3)' };
  const r16M = params.playoffMatches.find((m) => m.roundKind === 'r16' && (m.p1 || m.p2));
  if (r16M) return { phase: 'r16', phaseLabel: 'Round of 16 (Bo3)' };

  if (params.playoffMatches.length > 0) {
    if (params.bracketSize === 4) return { phase: 'semis', phaseLabel: 'Semifinals (Bo3)' };
    if (params.bracketSize === 16) return { phase: 'r16', phaseLabel: 'Round of 16 (Bo3)' };
    return { phase: 'quarters', phaseLabel: 'Quarterfinals (Bo3)' };
  }
  return { phase: 'groups', phaseLabel: 'Group Stage (GSL Bo3)' };
}

export function buildCupMatchRoundsData(params: {
  dayKey: string;
  match: CupMatch;
  opponent: CupParticipant;
  bestHumanMsToday: number | null;
  opponentSitting?: CupSittingRecord | null | undefined;
}): {
  seriesFormat: 3 | 5;
  opponentSource: 'human-ghost' | 'bot-ghost';
  opponentTargetMs?: number | undefined;
  roundsData: CupStartMatchResponse['roundsData'];
} {
  const seriesFormat: 3 | 5 = params.match.seriesFormat;
  const totalRounds = seriesFormat === 5 ? 5 : 3;
  const seq = [...ALPHABET];
  const hasRealSitting = Boolean(
    params.opponentSitting && params.opponentSitting.rounds.length > 0 && !params.opponent.isBot
  );
  const botSitting = hasRealSitting
    ? null
    : buildBotCupSitting({
        botUserId: params.opponent.userId,
        matchId: `${params.dayKey}:${params.match.matchId}`,
        roundKind: params.match.roundKind,
        seriesFormat,
        bestHumanMsToday: params.bestHumanMsToday,
        limitMs: params.match.limitMs || CUP_ROUND_LIMIT_MS,
      });

  const roundsData: CupStartMatchResponse['roundsData'] = [];
  let sumCompletedMs = 0;
  let completedCount = 0;
  const limitMs = params.match.limitMs || CUP_ROUND_LIMIT_MS;
  for (let r = 1; r <= totalRounds; r++) {
    const sourceRound = hasRealSitting
      ? getReserveRoundForSitting(
          params.opponentSitting!,
          r,
          `${params.dayKey}:${params.match.matchId}:${params.opponent.userId}`
        )
      : botSitting!.rounds[r - 1] ?? botSitting!.rounds[0]!;
    const ghostCompleted = Boolean(sourceRound.completed && sourceRound.timeMs !== null);
    const totalMs = ghostCompleted ? (sourceRound.timeMs as number) : limitMs;
    if (ghostCompleted) {
      sumCompletedMs += totalMs;
      completedCount += 1;
    }
    const ghostCursor = ghostCompleted
      ? seq.length
      : Math.max(0, Math.min(seq.length, sourceRound.cursor));
    const offsetsMs = ghostCompleted
      ? sourceRound.offsetsMs.length === seq.length
        ? [...sourceRound.offsetsMs]
        : buildBotGhostOffsets(totalMs, seq.length)
      : sourceRound.offsetsMs.slice(0, ghostCursor);
    roundsData.push({
      roundNumber: r,
      sequence: [...seq],
      ghost: {
        userId: params.opponent.userId,
        username: params.opponent.username,
        avatarUrl: params.opponent.avatarUrl ?? null,
        totalMs,
        offsetsMs,
        completed: ghostCompleted,
        cursor: ghostCursor,
        mistakes: sourceRound.mistakes,
        accuracyPct: sourceRound.accuracyPct,
        isBot: params.opponent.isBot,
      },
    });
  }

  return {
    seriesFormat,
    opponentSource: hasRealSitting ? 'human-ghost' : 'bot-ghost',
    ...(completedCount > 0 ? { opponentTargetMs: Math.round(sumCompletedMs / completedCount) } : {}),
    roundsData,
  };
}

export function getCupParticipantTournamentStats(
  cup: {
    champion: CupParticipant | null;
    groups: readonly CupGroup[];
    playoffMatches: readonly CupMatch[];
  },
  userId: string
): { stageRank: number; stageLabel: string; wins: number; losses: number; bestSplitMs: number | null } {
  const all = [...cup.groups.flatMap((g) => g.matches), ...cup.playoffMatches];
  let wins = 0;
  let losses = 0;
  let bestSplitMs: number | null = null;
  let maxDepth = 0;
  let stageLabel = 'Entered';

  if (cup.champion?.userId === userId) {
    maxDepth = 6;
    stageLabel = 'Champion';
  }

  for (const m of all) {
    if (m.p1?.userId !== userId && m.p2?.userId !== userId) continue;
    const depth = STAGE_DEPTH[m.roundKind]?.rank ?? 1;
    if (depth > maxDepth && maxDepth < 6) {
      maxDepth = depth;
      stageLabel = STAGE_DEPTH[m.roundKind]?.label ?? m.roundLabel;
    }
    if (m.status === 'finished' && m.winnerUserId) {
      if (m.winnerUserId === userId) wins += 1;
      else losses += 1;
    }
    for (const rr of m.rounds) {
      const log = rr.p1.userId === userId ? rr.p1 : rr.p2.userId === userId ? rr.p2 : null;
      if (log?.completed && typeof log.timeMs === 'number' && log.timeMs > 0) {
        if (bestSplitMs === null || log.timeMs < bestSplitMs) {
          bestSplitMs = log.timeMs;
        }
      }
    }
  }

  return { stageRank: maxDepth, stageLabel, wins, losses, bestSplitMs };
}
