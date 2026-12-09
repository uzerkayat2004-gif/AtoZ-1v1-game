import { ELO_CONFIG } from './config';
import type { TierName } from './types';

export const TIER_FLAIR_EMOJIS: Record<TierName, string> = {
  Bronze: '🥉',
  Silver: '🥈',
  Gold: '🥇',
  Platinum: '💠',
  Diamond: '💎',
  Master: '🔮',
  Grandmaster: '👑',
};

export function formatRankedUserFlair(params: {
  rating: number;
  rankedGamesPlayed: number;
  cupWins: number;
  isCupChamp: boolean;
}): { text: string; backgroundColor: string; textColor: 'light' | 'dark' } {
  const placed = isPlaced(params.rankedGamesPlayed);
  const info = getTierInfo(params.rating);
  const emoji = TIER_FLAIR_EMOJIS[info.tier.name];
  const cupCount = Math.max(0, Math.floor(params.cupWins));

  const tierPart = placed ? `${emoji} ${info.label}` : '🎯 Unranked';
  const cupPart = `🏆 ${cupCount}`;
  const champPrefix = params.isCupChamp ? '🏆 Cup Champ · ' : '';
  const body = `${champPrefix}${tierPart} · ${cupPart}`;
  const trimmed = body.length <= 64 ? body : body.slice(0, 64);

  const bg = params.isCupChamp ? '#F59E0B' : info.tier.color;
  const darkTextTiers = new Set(['#EAB308', '#2DD4BF', '#A1A8B3', '#F59E0B', '#60A5FA']);
  const textColor: 'light' | 'dark' = darkTextTiers.has(bg) ? 'dark' : 'light';
  return { text: trimmed, backgroundColor: bg, textColor };
}

export type TierDefinition = {
  name: TierName;
  minElo: number;
  maxElo: number | null;
  hasDivisions: boolean;
  color: string;
  bgClass: string;
  borderClass: string;
  textClass: string;
  glowClass: string;
};

export const TIERS: TierDefinition[] = [
  {
    name: 'Bronze',
    minElo: 0,
    maxElo: 899,
    hasDivisions: true,
    color: '#C2855A',
    bgClass: 'bg-[#1A1D24]',
    borderClass: 'border-white/[0.08]',
    textClass: 'text-[#D1D5DB]',
    glowClass: '',
  },
  {
    name: 'Silver',
    minElo: 900,
    maxElo: 1099,
    hasDivisions: true,
    color: '#A1A8B3',
    bgClass: 'bg-[#1A1D24]',
    borderClass: 'border-white/[0.08]',
    textClass: 'text-[#D1D5DB]',
    glowClass: '',
  },
  {
    name: 'Gold',
    minElo: 1100,
    maxElo: 1299,
    hasDivisions: true,
    color: '#EAB308',
    bgClass: 'bg-[#1A1D24]',
    borderClass: 'border-white/[0.08]',
    textClass: 'text-[#D1D5DB]',
    glowClass: '',
  },
  {
    name: 'Platinum',
    minElo: 1300,
    maxElo: 1499,
    hasDivisions: true,
    color: '#2DD4BF',
    bgClass: 'bg-[#1A1D24]',
    borderClass: 'border-white/[0.08]',
    textClass: 'text-[#D1D5DB]',
    glowClass: '',
  },
  {
    name: 'Diamond',
    minElo: 1500,
    maxElo: 1699,
    hasDivisions: true,
    color: '#60A5FA',
    bgClass: 'bg-[#1A1D24]',
    borderClass: 'border-white/[0.08]',
    textClass: 'text-[#D1D5DB]',
    glowClass: '',
  },
  {
    name: 'Master',
    minElo: 1700,
    maxElo: 1899,
    hasDivisions: false,
    color: '#A78BFA',
    bgClass: 'bg-[#1A1D24]',
    borderClass: 'border-white/[0.08]',
    textClass: 'text-[#D1D5DB]',
    glowClass: '',
  },
  {
    name: 'Grandmaster',
    minElo: 1900,
    maxElo: null,
    hasDivisions: false,
    color: '#F472B6',
    bgClass: 'bg-[#1A1D24]',
    borderClass: 'border-white/[0.08]',
    textClass: 'text-[#F3F4F6]',
    glowClass: '',
  },
];

export type TierProgress = {
  tier: TierDefinition;
  division: 'I' | 'II' | 'III' | '';
  label: string;
  nextTierElo: number | null;
  progressPct: number;
};

export function getTierInfo(elo: number): TierProgress {
  const safeElo = Math.max(0, Math.round(elo));
  const fallbackTier = TIERS[0];
  if (!fallbackTier) {
    throw new Error('TIERS list cannot be empty');
  }

  const tier =
    TIERS.find((t) => safeElo >= t.minElo && (t.maxElo === null || safeElo <= t.maxElo)) ??
    fallbackTier;

  if (tier.maxElo === null) {
    return {
      tier,
      division: '',
      label: tier.name,
      nextTierElo: null,
      progressPct: 100,
    };
  }

  const span = tier.maxElo - tier.minElo + 1;
  const rel = safeElo - tier.minElo;
  const pct = Math.min(100, Math.max(0, Math.round((rel / span) * 100)));

  if (!tier.hasDivisions) {
    return {
      tier,
      division: '',
      label: tier.name,
      nextTierElo: tier.maxElo + 1,
      progressPct: pct,
    };
  }

  const bandSize = span / 3;
  let division: 'I' | 'II' | 'III' = 'III';
  if (rel >= bandSize * 2) {
    division = 'I';
  } else if (rel >= bandSize) {
    division = 'II';
  }

  return {
    tier,
    division,
    label: `${tier.name} ${division}`,
    nextTierElo: tier.maxElo + 1,
    progressPct: pct,
  };
}

export function getTierOrderIndex(tierName: TierName): number {
  return TIERS.findIndex((t) => t.name === tierName);
}

export function formatPlacementLabel(matchesPlayed: number): string {
  const shown = Math.min(ELO_CONFIG.placementMatches, Math.max(1, matchesPlayed + 1));
  return `Placement ${shown}/${ELO_CONFIG.placementMatches}`;
}

export function isPlaced(matchesPlayed: number): boolean {
  return matchesPlayed >= ELO_CONFIG.placementMatches;
}

export function getBaseKFactor(playerElo: number, matchesPlayed: number): number {
  if (matchesPlayed < ELO_CONFIG.placementMatches) {
    return ELO_CONFIG.placementK;
  }
  if (playerElo < ELO_CONFIG.midThreshold) {
    return ELO_CONFIG.standardKLow;
  }
  if (playerElo < ELO_CONFIG.highThreshold) {
    return ELO_CONFIG.standardKMid;
  }
  return ELO_CONFIG.standardKHigh;
}

export type RankedEloCalculation = {
  delta: number;
  afterElo: number;
  newWinStreak: number;
  botHalfK: boolean;
  botCutoffZero: boolean;
};

export function calculateRankedEloOutcome(params: {
  playerElo: number;
  opponentElo: number;
  won: boolean;
  matchesPlayed: number;
  isSweepWin: boolean;
  currentWinStreak: number;
  isBot: boolean;
}): RankedEloCalculation {
  const newWinStreak = params.won ? params.currentWinStreak + 1 : 0;

  if (params.isBot && params.playerElo >= ELO_CONFIG.botCutoffElo) {
    return {
      delta: 0,
      afterElo: params.playerElo,
      newWinStreak,
      botHalfK: false,
      botCutoffZero: true,
    };
  }

  const baseK = getBaseKFactor(params.playerElo, params.matchesPlayed);
  const effectiveK = params.isBot ? baseK / 2 : baseK;
  const expectedScore = 1 / (1 + Math.pow(10, (params.opponentElo - params.playerElo) / 400));

  let delta: number;
  if (params.won) {
    const rawWin = Math.round(effectiveK * (1 - expectedScore));
    const baseGain = Math.max(ELO_CONFIG.minDelta, rawWin);
    const sweepBonus = params.isSweepWin ? ELO_CONFIG.sweepBonus : 0;
    const streakBonus =
      newWinStreak >= ELO_CONFIG.streakThreshold
        ? Math.min(
            ELO_CONFIG.streakMaxBonus,
            (newWinStreak - (ELO_CONFIG.streakThreshold - 1)) * ELO_CONFIG.streakStepBonus
          )
        : 0;
    delta = baseGain + sweepBonus + streakBonus;
  } else {
    const rawLoss = -Math.round(effectiveK * expectedScore);
    delta = Math.min(-ELO_CONFIG.minDelta, rawLoss);
  }

  const afterElo = Math.max(0, Math.round(params.playerElo + delta));
  return {
    delta: afterElo - params.playerElo,
    afterElo,
    newWinStreak,
    botHalfK: params.isBot,
    botCutoffZero: false,
  };
}

/**
 * Legacy simple helper kept compatible with updated K/min rules for callers without sweep/streak info.
 */
export function calculateEloDelta(
  playerElo: number,
  opponentElo: number,
  won: boolean,
  matchesPlayed: number
): number {
  return calculateRankedEloOutcome({
    playerElo,
    opponentElo,
    won,
    matchesPlayed,
    isSweepWin: false,
    currentWinStreak: 0,
    isBot: false,
  }).delta;
}

/**
 * Master/Grandmaster inactivity decay:
 * At >= 1700 Elo and >= 7 full inactive days, -10 Elo per day above threshold?
 * Per spec: "Master and Grandmaster players who are inactive for 7+ days lose 10 Elo per day,
 * but never below 1700."
 * Tracks `lastDecayDayCount` so daily decay is idempotent across repeated reads on the same day.
 */
export function computeInactivityDecay(params: {
  rating: number;
  lastRankedAt: number;
  lastDecayAt: number;
  nowMs: number;
}): { decayedRating: number; appliedDecay: number; nextLastDecayAt: number } {
  if (params.rating <= ELO_CONFIG.decayThresholdElo || params.lastRankedAt <= 0) {
    return {
      decayedRating: params.rating,
      appliedDecay: 0,
      nextLastDecayAt: params.lastDecayAt,
    };
  }

  const dayMs = 86_400_000;
  const inactiveSinceMs = params.nowMs - params.lastRankedAt;
  const fullInactiveDays = Math.floor(inactiveSinceMs / dayMs);
  if (fullInactiveDays < ELO_CONFIG.decayInactiveDays) {
    return {
      decayedRating: params.rating,
      appliedDecay: 0,
      nextLastDecayAt: params.lastDecayAt,
    };
  }

  const anchorMs = Math.max(
    params.lastDecayAt,
    params.lastRankedAt + (ELO_CONFIG.decayInactiveDays - 1) * dayMs
  );
  const daysToApply = Math.floor((params.nowMs - anchorMs) / dayMs);
  if (daysToApply <= 0) {
    return {
      decayedRating: params.rating,
      appliedDecay: 0,
      nextLastDecayAt: params.lastDecayAt,
    };
  }

  const penalty = daysToApply * ELO_CONFIG.decayPerDay;
  const decayedRating = Math.max(ELO_CONFIG.decayFloorElo, params.rating - penalty);
  return {
    decayedRating,
    appliedDecay: params.rating - decayedRating,
    nextLastDecayAt: anchorMs + daysToApply * dayMs,
  };
}
