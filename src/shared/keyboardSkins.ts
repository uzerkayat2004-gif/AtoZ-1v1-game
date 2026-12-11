import type { PlayerProfile } from './types';

export type KeyboardSkinId =
  | 'classic'
  | 'obsidian-forge'
  | 'nordic-frost'
  | 'midnight'
  | 'sakura'
  | 'matcha-latte'
  | 'cyber-gold'
  | 'synthwave'
  | 'gremlin'
  | 'crimson-katana'
  | 'emerald-circuit'
  | 'prism';

export type KeyboardSkinCategory = 'starter' | 'streak' | 'competitive' | 'mastery';

export type KeyboardCapShape = 'cherry' | 'artisan' | 'mochi';
export type KeyboardFinish = 'satin' | 'frosted' | 'glossy';
export type KeyboardLighting = 'clean' | 'underglow' | 'pulse';

export type KeyboardVariantOption<T extends string> = {
  id: T;
  name: string;
  tagline: string;
};

export const KEYBOARD_CAP_SHAPES: readonly KeyboardVariantOption<KeyboardCapShape>[] = [
  { id: 'cherry', name: 'Sculpted', tagline: 'Beveled 3D tactile profile' },
  { id: 'artisan', name: 'Artisan Cut', tagline: 'Sharp CNC chamfered edges' },
  { id: 'mochi', name: 'Mochi Bubble', tagline: 'Pillow-rounded smooth domes' },
] as const;

export const KEYBOARD_FINISHES: readonly KeyboardVariantOption<KeyboardFinish>[] = [
  { id: 'satin', name: 'Satin PBT', tagline: 'Textured matte-ceramic grain' },
  { id: 'frosted', name: 'Frosted Poly', tagline: 'Translucent diffused crystal' },
  { id: 'glossy', name: 'Piano Gloss', tagline: 'Liquid resin specular coat' },
] as const;

export const KEYBOARD_LIGHTINGS: readonly KeyboardVariantOption<KeyboardLighting>[] = [
  { id: 'clean', name: 'Tactile Focus', tagline: 'Crisp active-target highlight' },
  { id: 'underglow', name: 'Chassis Halo', tagline: 'Ambient neon deck perimeter' },
  { id: 'pulse', name: 'Reactive Pulse', tagline: 'Living aura around deck & key' },
] as const;

export type KeyboardSkinDef = {
  id: KeyboardSkinId;
  name: string;
  edition: string;
  category: KeyboardSkinCategory;
  tagline: string;
  unlockHint: string;
  swatches: [string, string, string]; // [caseBg, keyBg, activeKey]
  deckBadge: string;
};

export const KEYBOARD_SKINS: readonly KeyboardSkinDef[] = [
  {
    id: 'classic',
    name: 'Daylight Classic',
    edition: 'Studio OG · Ceramic White',
    category: 'starter',
    tagline: 'Signature brushed pearl chassis & royal indigo switch',
    unlockHint: 'Unlocked by default',
    swatches: ['#E2E8F0', '#FFFFFF', '#5B4CFF'],
    deckBadge: 'STUDIO OG',
  },
  {
    id: 'obsidian-forge',
    name: 'Obsidian Forge',
    edition: 'Starter Alloy · Ember',
    category: 'starter',
    tagline: 'CNC bead-blasted titanium deck & molten ember glow',
    unlockHint: 'Unlocked by default',
    swatches: ['#18181B', '#27272A', '#FF6B2B'],
    deckBadge: 'FORGED TI',
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost',
    edition: 'Arctic Aluminum · Glacier',
    category: 'starter',
    tagline: 'Anodized ice-silver frame & frosted sapphire legends',
    unlockHint: 'Play 2 runs or hit a 2-day streak',
    swatches: ['#DCE8F5', '#F4F9FF', '#0284C7'],
    deckBadge: 'ARCTIC ALU',
  },
  {
    id: 'midnight',
    name: 'Midnight Carbon',
    edition: 'Stealth Carbon · Peach',
    category: 'streak',
    tagline: 'Matte carbon enclosure & warm toasted-peach keystrokes',
    unlockHint: 'Reach a 3-day streak or 5 runs',
    swatches: ['#141312', '#262522', '#EBA87B'],
    deckBadge: 'CARBON',
  },
  {
    id: 'sakura',
    name: 'Sakura Matcha',
    edition: 'Kyoto Blossom · Rose',
    category: 'streak',
    tagline: 'Porcelain blossom caps with petal-pink reactive switch',
    unlockHint: 'Complete a Daily Grand Slam (4/4) or 8 runs',
    swatches: ['#FCE7F3', '#FFF5F8', '#EC4899'],
    deckBadge: 'SAKURA',
  },
  {
    id: 'matcha-latte',
    name: 'Ceremonial Matcha',
    edition: 'Cream Resin · Forest Jade',
    category: 'streak',
    tagline: 'Warm cream-oatmeal case & hand-glazed sage matcha caps',
    unlockHint: 'Reach a 4-day streak or 12 runs',
    swatches: ['#E8EFE5', '#FAFDF7', '#059669'],
    deckBadge: 'MATCHA',
  },
  {
    id: 'cyber-gold',
    name: 'Cyber Gold',
    edition: 'Champ Brass · 24K',
    category: 'competitive',
    tagline: 'Royal midnight navy deck with brushed 24K liquid gold caps',
    unlockHint: 'Beat any Boss Twist or reach 1100+ Elo',
    swatches: ['#0F172A', '#1E293B', '#F59E0B'],
    deckBadge: '24K BRASS',
  },
  {
    id: 'synthwave',
    name: 'Vaporwave 1984',
    edition: 'Horizon Neon · Laser',
    category: 'competitive',
    tagline: 'Ultraviolet arcade deck with hot magenta & cyan laser trim',
    unlockHint: 'Win any 1v1 match or play 15 runs',
    swatches: ['#1B0F36', '#2D1A54', '#F43F5E'],
    deckBadge: 'OUTRUN 84',
  },
  {
    id: 'gremlin',
    name: 'Gremlin Neon',
    edition: 'Chaos Lab · Acid Lime',
    category: 'competitive',
    tagline: 'Radioactive lime & deep violet mayhem chassis',
    unlockHint: 'Beat any Gremlin Troll or finish under 8.0s',
    swatches: ['#1A102B', '#2A1944', '#22C55E'],
    deckBadge: 'TOXIC LAB',
  },
  {
    id: 'crimson-katana',
    name: 'Crimson Katana',
    edition: 'GMK Lacquer · Vermilion',
    category: 'competitive',
    tagline: 'Dark steel plate & deep vermilion crimson artisan caps',
    unlockHint: 'Win 5 matches or finish a sprint under 7.0s',
    swatches: ['#171316', '#261D22', '#EF4444'],
    deckBadge: 'KATANA',
  },
  {
    id: 'emerald-circuit',
    name: 'Emerald Circuit',
    edition: 'Telemetry Matrix · PCB',
    category: 'mastery',
    tagline: 'Exposed copper-dark weave & overdrive emerald laser trace',
    unlockHint: 'Reach 1250+ Elo or complete 30 runs',
    swatches: ['#071915', '#0D2922', '#10B981'],
    deckBadge: 'OVERDRIVE',
  },
  {
    id: 'prism',
    name: 'Grandmaster Prism',
    edition: 'Iridescent Trophy · Holo',
    category: 'mastery',
    tagline: 'Anodized spectrum alloy & diamond iridescent keycaps',
    unlockHint: 'Win a Daily Cup or reach 20 total runs',
    swatches: ['#1E1B4B', '#312E81', '#38BDF8'],
    deckBadge: 'PRISM GM',
  },
] as const;

export function isValidKeyboardSkinId(raw: unknown): raw is KeyboardSkinId {
  return KEYBOARD_SKINS.some((s) => s.id === raw);
}

export function isValidKeyboardCapShape(raw: unknown): raw is KeyboardCapShape {
  return raw === 'cherry' || raw === 'artisan' || raw === 'mochi';
}

export function isValidKeyboardFinish(raw: unknown): raw is KeyboardFinish {
  return raw === 'satin' || raw === 'frosted' || raw === 'glossy';
}

export function isValidKeyboardLighting(raw: unknown): raw is KeyboardLighting {
  return raw === 'clean' || raw === 'underglow' || raw === 'pulse';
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
  if (skinId === 'classic' || skinId === 'obsidian-forge') return true;
  if (!profile) return false;
  const totalRuns = getTotalRunsEstimate(profile);
  const bestStreak = Math.max(profile.streak ?? 0, profile.bestStreak ?? 0);
  const totalWins = (profile.rankedWins ?? 0) + (profile.cupWins ?? 0);
  const pbMs = profile.sprintPbMs;

  switch (skinId) {
    case 'nordic-frost':
      return bestStreak >= 2 || totalRuns >= 2;
    case 'midnight':
      return bestStreak >= 3 || totalRuns >= 5;
    case 'sakura':
      return (profile.grandSlamCount ?? 0) >= 1 || totalRuns >= 8;
    case 'matcha-latte':
      return bestStreak >= 4 || totalRuns >= 12;
    case 'cyber-gold':
      return (profile.bossBadges?.length ?? 0) >= 1 || (profile.rating ?? 1000) >= 1100;
    case 'synthwave':
      return totalWins >= 1 || totalRuns >= 15;
    case 'gremlin':
      return (
        (profile.gremlinsSlain ?? 0) >= 1 ||
        Boolean(profile.gremlinBadgeUnlocked) ||
        (typeof pbMs === 'number' && pbMs > 0 && pbMs < 8000)
      );
    case 'crimson-katana':
      return totalWins >= 5 || (typeof pbMs === 'number' && pbMs > 0 && pbMs < 7000);
    case 'emerald-circuit':
      return (profile.rating ?? 1000) >= 1250 || totalRuns >= 30;
    case 'prism':
      return (profile.cupWins ?? 0) >= 1 || (profile.cupPodiums ?? 0) >= 1 || totalRuns >= 20;
  }
}

export function getSkinUnlockProgressLabel(
  skinId: KeyboardSkinId,
  profile: PlayerProfile | null | undefined
): string {
  if (isKeyboardSkinUnlocked(skinId, profile)) return 'Unlocked';
  const totalRuns = getTotalRunsEstimate(profile);
  const bestStreak = Math.max(profile?.streak ?? 0, profile?.bestStreak ?? 0);
  const totalWins = (profile?.rankedWins ?? 0) + (profile?.cupWins ?? 0);

  switch (skinId) {
    case 'nordic-frost':
      return `${Math.min(2, totalRuns)}/2 runs`;
    case 'midnight':
      return `${Math.min(5, totalRuns)}/5 runs or ${Math.min(3, bestStreak)}/3d streak`;
    case 'sakura':
      return `${Math.min(8, totalRuns)}/8 runs or 1 Grand Slam`;
    case 'matcha-latte':
      return `${Math.min(12, totalRuns)}/12 runs or ${Math.min(4, bestStreak)}/4d streak`;
    case 'cyber-gold':
      return `${profile?.rating ?? 1000}/1100 Elo or Boss win`;
    case 'synthwave':
      return `${Math.min(15, totalRuns)}/15 runs or 1 win`;
    case 'gremlin':
      return 'Slay Gremlin or < 8.0s';
    case 'crimson-katana':
      return `${Math.min(5, totalWins)}/5 wins or < 7.0s`;
    case 'emerald-circuit':
      return `${Math.min(30, totalRuns)}/30 runs or ${profile?.rating ?? 1000}/1250 Elo`;
    case 'prism':
      return `${Math.min(20, totalRuns)}/20 runs or 1 Cup win`;
    default:
      return 'Unlocked';
  }
}

export function getKeyboardSkinStatuses(
  profile: PlayerProfile | null | undefined
): Array<KeyboardSkinDef & { unlocked: boolean; progressLabel: string }> {
  return KEYBOARD_SKINS.map((skin) => ({
    ...skin,
    unlocked: isKeyboardSkinUnlocked(skin.id, profile),
    progressLabel: getSkinUnlockProgressLabel(skin.id, profile),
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

export function resolveKeyboardHardwareVariants(settings: {
  keyboardCapShape?: KeyboardCapShape | undefined;
  keyboardFinish?: KeyboardFinish | undefined;
  keyboardLighting?: KeyboardLighting | undefined;
}): {
  capShape: KeyboardCapShape;
  finish: KeyboardFinish;
  lighting: KeyboardLighting;
} {
  return {
    capShape: isValidKeyboardCapShape(settings.keyboardCapShape)
      ? settings.keyboardCapShape
      : 'cherry',
    finish: isValidKeyboardFinish(settings.keyboardFinish)
      ? settings.keyboardFinish
      : 'satin',
    lighting: isValidKeyboardLighting(settings.keyboardLighting)
      ? settings.keyboardLighting
      : 'underglow',
  };
}
