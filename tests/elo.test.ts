import { describe, expect, it } from 'vitest';
import {
  calculateEloDelta,
  calculateRankedEloOutcome,
  computeInactivityDecay,
  formatPlacementLabel,
  getBaseKFactor,
  getTierInfo,
  isPlaced,
} from '../src/shared/elo';

describe('Elo tier boundaries, placements, bonuses, bots, and decay', () => {
  it('maps all 7 tier boundaries and Bronze-to-Diamond divisions accurately', () => {
    expect(getTierInfo(0).label).toBe('Bronze III');
    expect(getTierInfo(299).label).toBe('Bronze III');
    expect(getTierInfo(300).label).toBe('Bronze II');
    expect(getTierInfo(600).label).toBe('Bronze I');
    expect(getTierInfo(899).tier.name).toBe('Bronze');
    expect(getTierInfo(900).label).toBe('Silver III');
    expect(getTierInfo(1099).label).toBe('Silver I');
    expect(getTierInfo(1100).tier.name).toBe('Gold');
    expect(getTierInfo(1300).tier.name).toBe('Platinum');
    expect(getTierInfo(1500).label).toBe('Diamond III');
    expect(getTierInfo(1700).label).toBe('Master');
    expect(getTierInfo(1899).label).toBe('Master');
    expect(getTierInfo(1900).label).toBe('Grandmaster');
    expect(getTierInfo(2200).nextTierElo).toBeNull();
  });

  it('tracks 5 placement matches with K=40 and proper post-placement K bands', () => {
    expect(isPlaced(0)).toBe(false);
    expect(isPlaced(4)).toBe(false);
    expect(isPlaced(5)).toBe(true);
    expect(formatPlacementLabel(1)).toBe('Placement 2/5');

    expect(getBaseKFactor(1000, 0)).toBe(40);
    expect(getBaseKFactor(1000, 4)).toBe(40);
    expect(getBaseKFactor(1000, 5)).toBe(32);
    expect(getBaseKFactor(1499, 5)).toBe(32);
    expect(getBaseKFactor(1500, 5)).toBe(24);
    expect(getBaseKFactor(1899, 5)).toBe(24);
    expect(getBaseKFactor(1900, 5)).toBe(16);

    expect(calculateEloDelta(1000, 1000, true, 0)).toBe(20);
    expect(calculateEloDelta(1000, 1000, true, 5)).toBe(16);
  });

  it('enforces minimum +/-5 delta on skewed human matches', () => {
    const upsetWin = calculateEloDelta(1000, 1400, true, 10);
    const heavyFavWin = calculateEloDelta(1800, 900, true, 10);
    const underdogLoss = calculateEloDelta(900, 1800, false, 10);

    expect(upsetWin).toBeGreaterThan(25);
    expect(heavyFavWin).toBe(5);
    expect(underdogLoss).toBe(-5);
  });

  it('awards +3 Bo3 sweep bonus and capped +6 streak bonus starting at 3rd consecutive win', () => {
    const sweepOnly = calculateRankedEloOutcome({
      playerElo: 1000,
      opponentElo: 1000,
      won: true,
      matchesPlayed: 5,
      isSweepWin: true,
      currentWinStreak: 0,
      isBot: false,
    });
    expect(sweepOnly.delta).toBe(16 + 3);
    expect(sweepOnly.newWinStreak).toBe(1);

    const streak3 = calculateRankedEloOutcome({
      playerElo: 1000,
      opponentElo: 1000,
      won: true,
      matchesPlayed: 5,
      isSweepWin: false,
      currentWinStreak: 2,
      isBot: false,
    });
    expect(streak3.delta).toBe(16 + 2);
    expect(streak3.newWinStreak).toBe(3);

    const streak6Capped = calculateRankedEloOutcome({
      playerElo: 1000,
      opponentElo: 1000,
      won: true,
      matchesPlayed: 5,
      isSweepWin: false,
      currentWinStreak: 8,
      isBot: false,
    });
    expect(streak6Capped.delta).toBe(16 + 6);

    const lossResets = calculateRankedEloOutcome({
      playerElo: 1000,
      opponentElo: 1000,
      won: false,
      matchesPlayed: 5,
      isSweepWin: false,
      currentWinStreak: 5,
      isBot: false,
    });
    expect(lossResets.delta).toBe(-16);
    expect(lossResets.newWinStreak).toBe(0);
  });

  it('applies half-K against bots below 1500 and gives 0 Elo at 1500+', () => {
    const botPlacementWin = calculateRankedEloOutcome({
      playerElo: 1000,
      opponentElo: 1000,
      won: true,
      matchesPlayed: 2,
      isSweepWin: false,
      currentWinStreak: 0,
      isBot: true,
    });
    expect(botPlacementWin.botHalfK).toBe(true);
    expect(botPlacementWin.botCutoffZero).toBe(false);
    expect(botPlacementWin.delta).toBe(10);

    const botPlacedWin = calculateRankedEloOutcome({
      playerElo: 1200,
      opponentElo: 1200,
      won: true,
      matchesPlayed: 10,
      isSweepWin: false,
      currentWinStreak: 0,
      isBot: true,
    });
    expect(botPlacedWin.delta).toBe(8);

    const diamondBotWin = calculateRankedEloOutcome({
      playerElo: 1500,
      opponentElo: 1500,
      won: true,
      matchesPlayed: 15,
      isSweepWin: true,
      currentWinStreak: 3,
      isBot: true,
    });
    expect(diamondBotWin.botCutoffZero).toBe(true);
    expect(diamondBotWin.delta).toBe(0);
    expect(diamondBotWin.afterElo).toBe(1500);
  });

  it('applies Master/Grandmaster inactivity decay after 7+ days down to 1700 floor', () => {
    const day = 86_400_000;
    const t0 = Date.UTC(2026, 10, 1);

    // 6 days inactive -> 0 decay
    const sixDays = computeInactivityDecay({
      rating: 1750,
      lastRankedAt: t0,
      lastDecayAt: 0,
      nowMs: t0 + 6 * day,
    });
    expect(sixDays.appliedDecay).toBe(0);
    expect(sixDays.decayedRating).toBe(1750);

    // 7 days inactive -> -10 Elo
    const sevenDays = computeInactivityDecay({
      rating: 1750,
      lastRankedAt: t0,
      lastDecayAt: 0,
      nowMs: t0 + 7 * day,
    });
    expect(sevenDays.appliedDecay).toBe(10);
    expect(sevenDays.decayedRating).toBe(1740);

    // Re-running same day applies 0 additional decay
    const sameDay = computeInactivityDecay({
      rating: sevenDays.decayedRating,
      lastRankedAt: t0,
      lastDecayAt: sevenDays.nextLastDecayAt,
      nowMs: t0 + 7 * day + 3600_000,
    });
    expect(sameDay.appliedDecay).toBe(0);

    // 20 days inactive never drops below 1700
    const clamped = computeInactivityDecay({
      rating: 1750,
      lastRankedAt: t0,
      lastDecayAt: 0,
      nowMs: t0 + 20 * day,
    });
    expect(clamped.decayedRating).toBe(1700);
  });
});
