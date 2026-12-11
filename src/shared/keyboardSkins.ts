import type { PlayerProfile } from './types';

export type KeyboardSkinId =
  | 'classic'
  | 'midnight'
  | 'sakura'
  | 'cyber-gold'
  | 'gremlin'
  | 'prism';

export type KeyboardSkinDef = {
  id: KeyboardSkinId;
  name: string;
  tagline: string;
  unlockHint: string;
  swatches: [string, string, string]; // [caseBg, keyBg, activeKey]
};

export const KEYBOARD_SKINS: readonly KeyboardSkinDef[] = [
  {
    id: 'classic',
    name: 'Daylight Classic',
    tagline: 'Signature tactile pearl & indigo',
    unlockHint: 'Unlocked by default',
    swatches: ['#E2E8F0', '#FFFFFF', '#5B4CFF'],
  },
  {
    id: 'midnight',
    name: 'Midnight Carbon',
    tagline: 'Stealth matte obsidian & warm peach',
    unlockHint: 'Reach a 3-day streak or 5 runs',
    swatches: ['#141312', '#262522', '#EBA87B'],
  },
  {
    id: 'sakura',
    name: 'Sakura Matcha',
    tagline: 'Blossom keycaps & matcha accents',
    unlockHint: 'Complete a Daily Grand Slam (4/4) or 10 runs',
    swatches: ['#FCE7F3', '#FFF5F8', '#EC4899'],
  },
  {
    id: 'cyber-gold',
    name: 'Cyber Gold',
    tagline: 'Royal navy deck & liquid gold caps',
    unlockHint: 'Beat any Boss Twist or reach 1100+ Elo',
    swatches: ['#0F172A', '#1E293B', '#F59E0B'],
  },
  {
    id: 'gremlin',
    name: 'Gremlin Neon',
    tagline: 'Toxic lime chaos & deep violet',
    unlockHint: 'Beat any Gremlin Troll or finish under 8.0s',
    swatches: ['#1A102B', '#2A1944', '#22C55E'],
  },
  {
    id: 'prism',
    name: 'Grandmaster Prism',
    tagline: 'Iridescent championship edition',
    unlockHint: 'Win a Daily Cup or reach 20 total runs',
    swatches: ['#1E1B4B', '#312E81', '#38BDF8'],
  },
] as const;

export function isValidKeyboardSkinId(raw: unknown): raw is KeyboardSkinId {
  return KEYBOARD_SKINS.some((s) => s.id === raw);
}

export function getTotalRunsEstimate(profile: PlayerProfile | null | undefined): number {
  if (!profile) return 0;
  const ranked = (profile.rankedWins ?? 0) + (profile.rankedLosses ?? 0);
  const recent = profile.recentTimes?.length ?? 0;
  const pbs = Object.keys(profile.modePbs ?? {}).length;
  const matches = profile.recentMatches?.length ?? 0;
  return Math.max(ranked + recent, pbs, matches);
}

export function isKeyboardSkinUnlocked(
  skinId: KeyboardSkinId,
  profile: PlayerProfile | null | undefined
): boolean {
  if (skinId === 'classic') return true;
  if (!profile) return false;
  const totalRuns = getTotalRunsEstimate(profile);
  const bestStreak = Math.max(profile.streak ?? 0, profile.bestStreak ?? 0);
  switch (skinId) {
    case 'midnight':
      return bestStreak >= 3 || totalRuns >= 5;
    case 'sakura':
      return (profile.grandSlamCount ?? 0) >= 1 || totalRuns >= 10;
    case 'cyber-gold':
      return (profile.bossBadges?.length ?? 0) >= 1 || (profile.rating ?? 1000) >= 1100;
    case 'gremlin':
      return (
        (profile.gremlinsSlain ?? 0) >= 1 ||
        Boolean(profile.gremlinBadgeUnlocked) ||
        (typeof profile.sprintPbMs === 'number' && profile.sprintPbMs > 0 && profile.sprintPbMs < 8000)
      );
    case 'prism':
      return (profile.cupWins ?? 0) >= 1 || (profile.cupPodiums ?? 0) >= 1 || totalRuns >= 20;
  }
}

export function getKeyboardSkinStatuses(
  profile: PlayerProfile | null | undefined
): Array<KeyboardSkinDef & { unlocked: boolean }> {
  return KEYBOARD_SKINS.map((skin) => ({
    ...skin,
    unlocked: isKeyboardSkinUnlocked(skin.id, profile),
  }));
}

export function resolveActiveKeyboardSkin(
  requested: KeyboardSkinId | undefined,
  profile: PlayerProfile | null | undefined
): KeyboardSkinId {
  if (requested && isValidKeyboardSkinId(requested) && isKeyboardSkinUnlocked(requested, profile)) {
    return requested;
  }
  return 'classic';
}
