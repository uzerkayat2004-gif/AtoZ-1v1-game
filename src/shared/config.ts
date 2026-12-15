/**
 * Centralized tunable configuration for AtoZ 1v1 Desktop.
 * Keeping every gameplay threshold here makes tuning trivial without code hunts.
 */

export const APP_VERSION = '1.0.0';

/**
 * Dev-only override for UTC day testing (e.g. '2026-11-30'). Keep null in production.
 */
export const DEV_DAY_KEY_OVERRIDE: string | null = null;

export const GAME_CONFIG = {
  alphabetLength: 26,
  defaultElo: 1000,
  rankedSeriesFormat: 3 as const,
  rankedRoundLimitMs: 30000,
  friendRoomRoundLimitMs: 30000,
} as const;

export const SOLO_DAILY_CONFIG = {
  classicSprint: {
    name: 'Classic Sprint',
    description: 'Pure A to Z speedrun. No gimmicks, just raw speed.',
    limitMs: 25000,
    runs: 1,
  },
  beatTheClock: {
    name: 'Beat the Clock',
    description: 'Type Classic A to Z under today’s target clock.',
    targetsMs: [16000, 14000, 12000] as const,
    runs: 1,
  },
  firstHalfSprint: {
    name: 'First Half Blitz',
    description: 'Sprint A to M only — 13 fast letters of pure opening speed.',
    limitMs: 16000,
    runs: 1,
  },
  secondHalfSprint: {
    name: 'Finish Line Sprint',
    description: 'Start at N and dash straight to Z — 13 letters to the finish line.',
    limitMs: 16000,
    runs: 1,
  },
  reverse: {
    name: 'Reverse',
    description: 'Type Z to A backward under the limit.',
    limitMs: 25000,
    runs: 1,
  },
  everyOther: {
    name: 'Every Other',
    description: 'Skip every second letter (A C E G ... Y) in a 13-letter sprint.',
    limitMs: 18000,
    runs: 1,
  },
  consonantCruise: {
    name: 'No Vowels',
    description: 'Skip A, E, I, O, and U — race through all 21 consonants.',
    limitMs: 25000,
    runs: 1,
  },
  doubleVowels: {
    name: 'Double Vowels',
    description: 'Type A to Z, hitting every vowel (A E I O U) twice.',
    limitMs: 28000,
    runs: 1,
  },
  randomLetters: {
    name: 'Random Letters',
    description: 'Type today’s seeded 26-letter shuffle under the limit.',
    limitMs: 28000,
    runs: 1,
  },
  speedLadder: {
    name: 'Speed Ladder',
    description: 'Sprint A to M, then immediately run full A to Z (39 letters).',
    limitMs: 32000,
    runs: 1,
  },
  doubleRun: {
    name: 'Double Sprint',
    description: 'Type A to Z twice in a row (52 letters) for pure rhythm and flow.',
    limitMs: 40000,
    runs: 2,
  },
  halfReverse: {
    name: 'Boomerang Half',
    description: 'Type A to M forward, then flip around and race Z down to N.',
    limitMs: 28000,
    runs: 1,
  },
} as const;

export const DUEL_DAILY_CONFIG = {
  tugOfWar: {
    name: 'Tug of War',
    description: 'Best of 3 — every correct letter pushes the tug bar toward victory.',
    seriesFormat: 3 as const,
    roundLimitMs: 30000,
    runs: 1,
  },
  handicap: {
    name: 'Handicap Duel',
    description: 'Best of 3 Classic A to Z with Elo-balanced matchup pacing.',
    seriesFormat: 3 as const,
    roundLimitMs: 30000,
    runs: 1,
  },
  firstTo3: {
    name: 'First to 3',
    description: 'Best of 5 Classic A to Z showdown. First to 3 wins takes it.',
    seriesFormat: 5 as const,
    roundLimitMs: 30000,
    runs: 1,
  },
  halfBlitz: {
    name: 'Half Blitz A–M',
    description: 'Best of 3 turbo sprint — first half A to M only (13 letters per round).',
    seriesFormat: 3 as const,
    roundLimitMs: 20000,
    runs: 1,
  },
  randomLetters: {
    name: 'Random Letters',
    description: 'One-round showdown with the same shared seeded letter shuffle.',
    seriesFormat: 1 as const,
    roundLimitMs: 32000,
    runs: 1,
  },
  relay: {
    name: 'Relay 52',
    description: 'One-round 52-letter relay: A to Z forward, then straight back Z to A.',
    seriesFormat: 1 as const,
    roundLimitMs: 60000,
    runs: 2,
  },
  everyOther: {
    name: 'Every Other 1v1',
    description: 'One-round showdown: skip every second letter (A C E G to Y).',
    seriesFormat: 1 as const,
    roundLimitMs: 22000,
    runs: 1,
  },
  doubleVowels: {
    name: 'Double Vowels 1v1',
    description: 'One-round showdown: type A to Z and hit every vowel (A E I O U) twice.',
    seriesFormat: 1 as const,
    roundLimitMs: 35000,
    runs: 1,
  },
  doubleAtoZ: {
    name: 'Double A to Z',
    description: 'Best of 3 marathon: type A to Z twice (52 letters) per round.',
    seriesFormat: 3 as const,
    roundLimitMs: 60000,
    runs: 2,
  },
  reverse: {
    name: 'Reverse',
    description: 'Best of 3 head-to-head typing Z to A.',
    seriesFormat: 3 as const,
    roundLimitMs: 30000,
    runs: 1,
  },
  winStreak: {
    name: 'Win Streak',
    description: 'Win 3 duels in a row. Lose once and start over.',
    seriesFormat: 1 as const,
    roundLimitMs: 30000,
    runs: 1,
    streakTarget: 3,
  },
} as const;

export const MATCHMAKING_CONFIG = {
  gapSchedule: [
    { elapsedMs: 0, maxEloGap: 100 },
    { elapsedMs: 5000, maxEloGap: 200 },
    { elapsedMs: 10000, maxEloGap: 400 },
    { elapsedMs: 15000, maxEloGap: Number.POSITIVE_INFINITY },
  ] as const,
  pollIntervalMs: 1200,
  botFallbackWaitMs: 10000,
  rankedBotOfferWaitMs: 20000,
  staleQueueEntryMs: 180000,
} as const;

export const ELO_CONFIG = {
  startingElo: 1000,
  placementMatches: 5,
  placementK: 40,
  standardKLow: 32,
  standardKMid: 24,
  standardKHigh: 16,
  midThreshold: 1500,
  highThreshold: 1900,
  minDelta: 5,
  sweepBonus: 3,
  streakThreshold: 3,
  streakStepBonus: 2,
  streakMaxBonus: 6,
  botCutoffElo: 1500,
  decayThresholdElo: 1700,
  decayFloorElo: 1700,
  decayInactiveDays: 7,
  decayPerDay: 10,
} as const;

export const COUNTRY_CONFIG = {
  changeCooldownMs: 30 * 86400 * 1000,
} as const;

export const SMART_BOT_CONFIG = {
  defaultSilverTargetMs: 15_500,
  minRecentRacesForPersonalBasis: 3,
  recentWindowSize: 5,
  paceFactorMin: 0.92,
  paceFactorMax: 1.08,
  jitterRatio: 0.22,
  mistakeChance: 0.04,
  mistakeStunMs: 250,
  reactionDelayMinMs: 180,
  reactionDelayMaxMs: 320,
} as const;

import type { MatchEmote } from './types';

export const MATCH_EMOTES: readonly MatchEmote[] = ['😂', '🔥', '😤', '👋'] as const;

export const LIVE_MATCH_CONFIG = {
  readyTimeoutMs: 30000,
  awayCancelMs: 15000,
  friendReadyTimeoutMs: 60000,
  interRoundBreakMs: 30000,
  readyCountdownMs: 5000,
  countdownMs: 3000,
  nextRoundDelayMs: 3000,
  rematchWindowMs: 10000,
  emoteCooldownMs: 2000,
  progressThrottleMs: 100,
  heartbeatIntervalMs: 2000,
  roundDisconnectLoseMs: 10000,
  matchDisconnectForfeitMs: 20000,
  roundResolutionGraceMs: 5000,
  matchRedisTtlSec: 7200,
} as const;

export const ANTI_CHEAT_CONFIG = {
  wallClockToleranceMs: 300,
  minInterKeyGapMs: 25,
  minValid26Ms: 1500,
  flagBelow26EquivalentMs: 2600,
  maxStartsPerWindow: 30,
  rateWindowSec: 600,
  raceTokenTtlSec: 600,
  mistakeStunMs: 250,
  falseStartStunMs: 300,
} as const;

export const FRIEND_ROOM_CONFIG = {
  codeLength: 5,
  codeAlphabet: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  ttlSec: 900,
} as const;

export const BOARD_CONFIG = {
  topLimit: 100,
  winStreakLateOffset: 1_000_000_000,
  dailyKeyTtlSec: 40 * 86400,
  monthlyKeyTtlSec: 400 * 86400,
  avatarCacheTtlSec: 86400,
  flairMinStreak: 3,
} as const;

export function getUserRealtimeChannel(userId: string): string {
  return `user_${userId.replace(/[^a-zA-Z0-9_]/g, '_')}`;
}

export function getMatchRealtimeChannel(matchId: string): string {
  return `match_${matchId.replace(/[^a-zA-Z0-9_]/g, '_')}`;
}
