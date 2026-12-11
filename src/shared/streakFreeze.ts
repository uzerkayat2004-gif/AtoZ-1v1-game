import type { PlayerProfile } from './types';

export const MAX_STREAK_FREEZES = 2;

export function diffDayKeys(prevDay: string | null | undefined, nextDay: string): number | null {
  if (!prevDay || !/^\d{4}-\d{2}-\d{2}$/.test(prevDay) || !/^\d{4}-\d{2}-\d{2}$/.test(nextDay)) {
    return null;
  }
  const a = Date.parse(`${prevDay}T00:00:00Z`);
  const b = Date.parse(`${nextDay}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

/**
 * Advances daily play streak with Duolingo-style Streak Freeze protection:
 * - Consecutive day (diff === 1): streak += 1
 * - Missed 1 day (diff === 2) with streakFreezes > 0: consumes 1 freeze, preserves streak (+1)
 * - Every 3-day milestone (3, 6, 9...) awards +1 Streak Freeze (up to MAX_STREAK_FREEZES)
 */
export function advanceDailyStreakWithFreeze(
  profile: PlayerProfile,
  dayKey: string
): { freezeConsumed: boolean; freezeAwarded: boolean } {
  if (profile.lastStreakDay === dayKey) {
    return { freezeConsumed: false, freezeAwarded: false };
  }

  const diff = diffDayKeys(profile.lastStreakDay, dayKey);
  const currentFreezes = Math.max(0, Math.min(MAX_STREAK_FREEZES, profile.streakFreezes ?? 0));
  let freezeConsumed = false;
  let nextFreezes = currentFreezes;

  if (diff === 1) {
    profile.streak = Math.max(1, profile.streak + 1);
  } else if (diff === 2 && profile.streak > 0 && currentFreezes > 0) {
    freezeConsumed = true;
    nextFreezes = currentFreezes - 1;
    profile.streak = profile.streak + 1;
    profile.streakFreezeUsedDay = dayKey;
  } else {
    profile.streak = 1;
  }

  profile.bestStreak = Math.max(profile.bestStreak, profile.streak);
  profile.lastStreakDay = dayKey;

  let freezeAwarded = false;
  if (profile.streak >= 3 && profile.streak % 3 === 0 && nextFreezes < MAX_STREAK_FREEZES) {
    nextFreezes += 1;
    freezeAwarded = true;
  }
  profile.streakFreezes = nextFreezes;
  return { freezeConsumed, freezeAwarded };
}

export function awardGrandSlamIfComplete(
  profile: PlayerProfile,
  dayKey: string,
  completedAllFour: boolean
): boolean {
  if (!completedAllFour) return false;
  const days = profile.grandSlamDays ?? [];
  if (days.includes(dayKey)) return false;
  profile.grandSlamDays = [...days.slice(-29), dayKey];
  profile.grandSlamCount = (profile.grandSlamCount ?? 0) + 1;
  const cur = Math.max(0, Math.min(MAX_STREAK_FREEZES, profile.streakFreezes ?? 0));
  profile.streakFreezes = Math.min(MAX_STREAK_FREEZES, cur + 1);
  return true;
}
