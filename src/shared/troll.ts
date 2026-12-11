import { getDayNumber, getYesterdayDayKey } from './calendar';
import { buildBotGhostOffsets } from './ghosts';
import { PAR_MS } from './par';
import { QWERTY_ROWS } from './qwertyLayout';
import { hash32, mulberry32, seededRange } from './rng';
import { ALPHABET } from './sequences';
import type {
  GhostRun,
  KeyLogEntry,
  TrollChaosVariantId,
  TrollChaosVariantSpec,
  TrollPrankKind,
  TrollPrankSpec,
  TrollVoiceCategory,
} from './types';

export const TROLL_LIMIT_MS = 45_000;
export const TROLL_FAKE_GO_PENALTY_MS = 1_000;
export const TROLL_FAKE_GO_HOLD_MS = 1_450;
export const TROLL_FREEZE_MS = 1_000;
export const TROLL_SHUFFLE_MS = 3_000;
export const TROLL_UPSIDE_DOWN_MS = 2_400;
export const TROLL_GHOST_KEY_MS = 2_400;
export const TROLL_MIRROR_MS = 2_600;
export const TROLL_BLACKOUT_BLINK_MS = 650;
export const TROLL_SHAKE_MS = 2_200;
export const TROLL_TINY_TEXT_MS = 2_600;
export const TROLL_COLOR_LIE_MS = 2_600;
export const TROLL_SLOW_MOTION_MS = 2_200;
export const TROLL_DECOY_MS = 2_500;
export const TROLL_FAKE_FINISH_MS = 1_200;
export const TROLL_ABCD_FLIP_MS = 3_400;
export const TROLL_MEME_WORDING_MS = 3_400;
export const TROLL_ROW_FLIP_MS = 3_200;
export const TROLL_DRUNK_TILT_MS = 2_800;

export const GREMLIN_LINES = {
  intro: [
    'Welcome to Gremlin Territory. Mouse/tap only — try not to rage quit!',
    'Hope you brought fast thumbs. No physical keyboard saving you today!',
    'Keyboard? Scrambled. Brain? Fried. Let the meme chaos begin!',
  ],
  win: 'Wait WHAT?! You actually survived the brainrot chaos! Gremlin Slain.',
  lose: 'Skill issue!! The Gremlin farmed clips off your misclicks today!',
} as const;

export const TROLL_CHAOS_VARIANTS: readonly TrollChaosVariantSpec[] = [
  {
    id: 'abcd-soup',
    badge: '🔠 ABCD SOUP',
    name: 'ABCD Flipped Board',
    tagline: 'QWERTY deleted! Keys rearranged A-B-C-D…Z + chaotic pranks.',
    abcdLayout: true,
    clickOnly: true,
  },
  {
    id: 'brainrot-caps',
    badge: '🗣️ BRAINROT KEYS',
    name: 'Meme Word Keycaps',
    tagline: 'Keys scream BRUH / NOPE / OHIO + crooked key angles!',
    memeKeycaps: true,
    upsideDownTilt: true,
    clickOnly: true,
  },
  {
    id: 'upside-down-floor',
    badge: '🙃 CEILING FLOOR',
    name: 'Row-Flipped Upside Down',
    tagline: 'Bottom row on top, top row on bottom, plus sneaky ambushes.',
    flipRowsVertical: true,
    upsideDownTilt: true,
    clickOnly: true,
  },
  {
    id: 'musical-chairs',
    badge: '🔀 SWITCH ON CLICK',
    name: 'Musical Chairs',
    tagline: 'Click ANY letter and the entire keyboard immediately switches spots!',
    scrambleEveryTap: true,
    clickOnly: true,
  },
  {
    id: 'moonwalk-reverse',
    badge: '⏪ MOONWALK Z→A',
    name: 'Backwards Meme Rush',
    tagline: 'Click Z down to A while dodging flips, traps, and decoys.',
    reverseSequence: true,
    clickOnly: true,
  },
  {
    id: 'gremlin-classic',
    badge: '👹 GREMLIN AMBUSH',
    name: 'Classic Chaos Run',
    tagline: 'Mouse/tap A–Z with wild random meme pranks ambushing mid-run.',
    clickOnly: true,
  },
] as const;

export const TROLL_MEME_STUN_ROASTS = [
  '💀 SKILL ISSUE (+0.25s)',
  '🧢 HUGE CAP — WRONG KEY',
  '🤡 CAUGHT IN 4K',
  '📉 L + RATIO + MISCLICK',
  '🦥 GRANDMA TYPING PACE',
  '😭 MY DOG CLICKS BETTER',
  '💔 EMOTIONAL DAMAGE',
] as const;

export const TROLL_MEME_KEYCAP_WORDS = [
  'BRUH',
  'NOPE',
  'BONK',
  'SUS',
  'L',
  'RATIO',
  'OHIO',
  'COPE',
  'WHY?',
  'SLOW',
  'CAP',
  'GG',
  'RIZZ',
  'RIP',
  'MEOW',
  'YEET',
] as const;

export type PrankTemplate = {
  kind: TrollPrankKind;
  label: string;
  voiceCategory: TrollVoiceCategory;
  defaultTaunt: string;
  overheadMs: number;
};

export const PRANK_CATALOG: readonly PrankTemplate[] = [
  {
    kind: 'fake-go',
    label: 'Fake GO!',
    voiceCategory: 'gremlin_fake_go',
    defaultTaunt: 'Psych! lol no, hold your horses!',
    overheadMs: 450,
  },
  {
    kind: 'rewind',
    label: 'Rewind -2',
    voiceCategory: 'gremlin_rewind',
    defaultTaunt: 'Nope! Rewind two steps, butterfingers!',
    overheadMs: 900,
  },
  {
    kind: 'detour',
    label: 'Scenic Detour',
    voiceCategory: 'gremlin_detour',
    defaultTaunt: 'Scenic detour! Hit that surprise key first!',
    overheadMs: 750,
  },
  {
    kind: 'freeze',
    label: 'Ice Freeze',
    voiceCategory: 'gremlin_freeze',
    defaultTaunt: 'Ice age! Freeze right there for one second!',
    overheadMs: 1_100,
  },
  {
    kind: 'shuffle',
    label: 'Chaos Shuffle',
    voiceCategory: 'gremlin_shuffle',
    defaultTaunt: 'Earthquake! Good luck finding your keys now!',
    overheadMs: 950,
  },
  {
    kind: 'upside-down',
    label: 'Upside Down',
    voiceCategory: 'gremlin_upside_down',
    defaultTaunt: 'World flipped! Read upside down, nerd!',
    overheadMs: 900,
  },
  {
    kind: 'ghost-key',
    label: 'Ghost Key',
    voiceCategory: 'gremlin_ghost_key',
    defaultTaunt: 'Boo! Your next key turned invisible—trust muscle memory!',
    overheadMs: 650,
  },
  {
    kind: 'mirror',
    label: 'Mirror Board',
    voiceCategory: 'gremlin_mirror',
    defaultTaunt: 'Mirror dimension! Left is right now, genius!',
    overheadMs: 900,
  },
  {
    kind: 'blackout-blink',
    label: 'Blackout Blink',
    voiceCategory: 'gremlin_blackout_blink',
    defaultTaunt: 'Lights out for 0.6 seconds! Keep typing in the dark!',
    overheadMs: 650,
  },
  {
    kind: 'key-swap',
    label: 'Key Swap (3)',
    voiceCategory: 'gremlin_key_swap',
    defaultTaunt: 'Swapped two keys for three letters—watch your fingers!',
    overheadMs: 850,
  },
  {
    kind: 'double-tap',
    label: 'Double Tap',
    voiceCategory: 'gremlin_double_tap',
    defaultTaunt: 'Double tap! Hit that letter TWICE or it does not count!',
    overheadMs: 550,
  },
  {
    kind: 'invisible-letter',
    label: 'Invisible Letter',
    voiceCategory: 'gremlin_invisible',
    defaultTaunt: 'Target letter vanished! Hope you know your ABCs!',
    overheadMs: 650,
  },
  {
    kind: 'decoy',
    label: 'Decoy Glow',
    voiceCategory: 'gremlin_decoy',
    defaultTaunt: 'Shiny fake key! Do NOT click the glowing decoy!',
    overheadMs: 550,
  },
  {
    kind: 'fake-finish',
    label: 'Fake Finish',
    voiceCategory: 'gremlin_fake_finish',
    defaultTaunt: 'Congrats you won—PSYCH! You still forgot Z!',
    overheadMs: 700,
  },
  {
    kind: 'shake',
    label: 'Board Quake',
    voiceCategory: 'gremlin_shake',
    defaultTaunt: 'Earthquake mode! Hold onto your keyboard!',
    overheadMs: 550,
  },
  {
    kind: 'tiny-text',
    label: 'Micro Letters',
    voiceCategory: 'gremlin_tiny_text',
    defaultTaunt: 'Squint harder! Hope you brought reading glasses!',
    overheadMs: 600,
  },
  {
    kind: 'color-lie',
    label: 'Color Lie',
    voiceCategory: 'gremlin_color_lie',
    defaultTaunt: 'Red means right and green means wrong—wait, or does it?!',
    overheadMs: 500,
  },
  {
    kind: 'slow-motion',
    label: 'Sludge Keys',
    voiceCategory: 'gremlin_slow_motion',
    defaultTaunt: 'Dial-up brain! Every key moves in slow motion now!',
    overheadMs: 600,
  },
  {
    kind: 'tap-scramble',
    label: 'Switch on Click!',
    voiceCategory: 'gremlin_shuffle',
    defaultTaunt: 'Musical chairs! Click one key and EVERY letter jumps seats!',
    overheadMs: 1_150,
  },
  {
    kind: 'abcd-flip',
    label: 'ABCD Alphabet Soup',
    voiceCategory: 'gremlin_mirror',
    defaultTaunt: 'QWERTY revoked! Enjoy hunting A-B-C-D like an iPad kid!',
    overheadMs: 950,
  },
  {
    kind: 'meme-wording',
    label: 'Brainrot Keycaps',
    voiceCategory: 'gremlin_decoy',
    defaultTaunt: 'Keycaps caught brainrot! Ignore BRUH & NOPE and lock in!',
    overheadMs: 900,
  },
  {
    kind: 'row-flip',
    label: 'Top-Bottom Flip',
    voiceCategory: 'gremlin_upside_down',
    defaultTaunt: 'Bottom row moved upstairs! Upside-down floor activated!',
    overheadMs: 950,
  },
  {
    kind: 'drunk-tilt',
    label: 'Ohio Spin',
    voiceCategory: 'gremlin_shake',
    defaultTaunt: 'Keyboard caught the Ohio spin! Steady that cursor, champ!',
    overheadMs: 800,
  },
  {
    kind: 'meme-roast',
    label: 'Emotional Damage',
    voiceCategory: 'gremlin_color_lie',
    defaultTaunt: 'eMoTiOnAl DaMaGe! My toaster clicks faster + keys swapped!',
    overheadMs: 850,
  },
] as const;

export function getTrollVariantById(id?: TrollChaosVariantId | null): TrollChaosVariantSpec {
  return TROLL_CHAOS_VARIANTS.find((v) => v.id === id) ?? TROLL_CHAOS_VARIANTS[0]!;
}

/**
 * Picks today's deterministic Chaos Variant so Daily Troll changes rules/feel day-to-day
 * (ABCD layout, Switch-on-Click, Brainrot Keycaps, Upside-Down Floor, Moonwalk Z->A, Classic).
 */
export function getDailyTrollVariant(dayKey: string): TrollChaosVariantSpec {
  const dayNum = Math.abs(getDayNumber(dayKey));
  return TROLL_CHAOS_VARIANTS[dayNum % TROLL_CHAOS_VARIANTS.length] ?? TROLL_CHAOS_VARIANTS[0]!;
}

export function getAbcdQwertyRows(): string[][] {
  return [
    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'],
    ['K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S'],
    ['T', 'U', 'V', 'W', 'X', 'Y', 'Z'],
  ];
}

export function flipRowsTopBottom(rows: readonly (readonly string[])[]): string[][] {
  if (rows.length < 3) return rows.map((r) => [...r]);
  return [[...rows[2]!], [...rows[1]!], [...rows[0]!]];
}

export function toMockingCase(text: string): string {
  let upper = false;
  return [...text]
    .map((ch) => {
      if (!/[a-zA-Z]/.test(ch)) return ch;
      upper = !upper;
      return upper ? ch.toUpperCase() : ch.toLowerCase();
    })
    .join('');
}

export type MemeKeyDisplayEntry = {
  label?: string | undefined;
  memeTag?: string | undefined;
  tiltDeg?: number | undefined;
};

/**
 * Builds visual keycap overrides (meme words like BRUH / NOPE / OHIO + crooked tilts)
 * while keeping the active target & upcoming 1-2 keys identifiable so it stays skill-based.
 */
export function buildTrollKeyDisplayMap(params: {
  seed: string;
  targetLetter: string;
  upcomingLetters: readonly string[];
  memeKeycaps: boolean;
  crookedTilt: boolean;
}): Record<string, MemeKeyDisplayEntry> | undefined {
  if (!params.memeKeycaps && !params.crookedTilt) {
    return undefined;
  }
  const safeSet = new Set([params.targetLetter, ...params.upcomingLetters.slice(0, 2)]);
  const rng = mulberry32(hash32(`troll-keycaps:${params.seed}`));
  const map: Record<string, MemeKeyDisplayEntry> = {};

  for (let i = 0; i < ALPHABET.length; i++) {
    const ch = ALPHABET[i]!;
    const tiltDeg = params.crookedTilt ? Math.round((rng() - 0.5) * 18) : undefined;
    if (params.memeKeycaps) {
      if (safeSet.has(ch)) {
        const safeTags = ['trust?', 'lock in', 'pls', 'here!'] as const;
        map[ch] = {
          label: ch,
          memeTag: safeTags[Math.floor(rng() * safeTags.length)] ?? 'pls',
          ...(tiltDeg !== undefined ? { tiltDeg } : {}),
        };
      } else {
        const word =
          TROLL_MEME_KEYCAP_WORDS[Math.floor(rng() * TROLL_MEME_KEYCAP_WORDS.length)] ?? 'BRUH';
        map[ch] = {
          label: word,
          ...(tiltDeg !== undefined ? { tiltDeg } : {}),
        };
      }
    } else if (tiltDeg !== undefined) {
      map[ch] = { tiltDeg };
    }
  }
  return map;
}

/**
 * Adapts seeded daily pranks to match reversed or custom target sequences (e.g. Z->A Moonwalk)
 * so every trigger letter and taunt matches the player's actual active sequence index.
 */
export function adaptTrollPranksToSequence(
  pranks: readonly TrollPrankSpec[],
  sequence: readonly string[]
): TrollPrankSpec[] {
  const finalLetter = sequence[sequence.length - 1] ?? 'Z';
  return pranks.map((p) => {
    const seqTrigger = sequence[p.triggerIndex] ?? p.triggerLetter;
    const seqNext = sequence[p.triggerIndex + 1] ?? finalLetter;
    let taunt = p.taunt;
    if (p.kind === 'fake-finish') {
      taunt = `Congrats you won—PSYCH! You still forgot ${finalLetter}!`;
    } else if (p.kind === 'detour' && p.detourLetter) {
      taunt = `Detour! Hit ${p.detourLetter} before ${seqNext}!`;
    } else if (p.kind === 'key-swap' && p.swapWithLetter) {
      taunt = `Key Swap! ${seqNext} and ${p.swapWithLetter} traded places for 3 letters!`;
    } else if (p.kind === 'meme-roast' && p.swapWithLetter) {
      taunt = `Emotional Damage! ${seqNext} and ${p.swapWithLetter} swapped seats!`;
    } else if (p.kind === 'decoy' && p.decoyLetter) {
      taunt = `Decoy! Don't tap the glowing ${p.decoyLetter}—stay on ${seqNext}!`;
    } else if (p.kind === 'double-tap') {
      taunt = `Double Tap! Hit ${seqNext} TWICE to unlock it!`;
    }
    return {
      ...p,
      triggerLetter: seqTrigger,
      taunt,
    };
  });
}

export function buildTrollMistakeRoast(mistakeCount: number, seed = ''): string {
  const idx = (Math.abs(mistakeCount) + hash32(seed)) % TROLL_MEME_STUN_ROASTS.length;
  return TROLL_MEME_STUN_ROASTS[idx] ?? TROLL_MEME_STUN_ROASTS[0];
}

export type TrollWeekdayDifficulty = {
  dayOfWeek: number; // 0=Sun..6=Sat
  tier: number; // 1 (Mon Easy) -> 7 (Sun Brutal)
  label: string;
  prankCount: 4 | 5;
  parBufferMs: number;
};

const WEEKDAY_CURVE: Record<number, Omit<TrollWeekdayDifficulty, 'dayOfWeek'>> = {
  1: { tier: 1, label: 'Easy · Mon', prankCount: 4, parBufferMs: 2_600 },
  2: { tier: 2, label: 'Warm · Tue', prankCount: 4, parBufferMs: 2_200 },
  3: { tier: 3, label: 'Tricky · Wed', prankCount: 4, parBufferMs: 1_800 },
  4: { tier: 4, label: 'Spicy · Thu', prankCount: 4, parBufferMs: 1_400 },
  5: { tier: 5, label: 'Chaotic · Fri', prankCount: 5, parBufferMs: 1_000 },
  6: { tier: 6, label: 'Unhinged · Sat', prankCount: 5, parBufferMs: 600 },
  0: { tier: 7, label: 'Brutal · Sun', prankCount: 5, parBufferMs: 200 },
};

export function getTrollWeekdayDifficulty(dayKey: string): TrollWeekdayDifficulty {
  const parsed = new Date(`${dayKey}T00:00:00Z`);
  const dow = Number.isNaN(parsed.getTime()) ? 1 : parsed.getUTCDay();
  const cfg = WEEKDAY_CURVE[dow] ?? WEEKDAY_CURVE[1]!;
  return { dayOfWeek: dow, ...cfg };
}

export function isTrollKeyboardDay(dayKey: string): boolean {
  return getDayNumber(dayKey) % 2 === 0;
}

function pickPrankTemplatesForSalt(dayKey: string, prankCount: number, salt: number): PrankTemplate[] {
  const rng = mulberry32(hash32(`daily-troll:${dayKey}:v16:${salt}`));
  const pool = [...PRANK_CATALOG];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = pool[i]!;
    const b = pool[j]!;
    pool[i] = b;
    pool[j] = a;
  }
  return pool.slice(0, prankCount);
}

function prankSignature(list: readonly PrankTemplate[]): string {
  return list
    .map((p) => p.kind)
    .sort()
    .join(',');
}

/**
 * Deterministically picks 4 (Mon–Thu) or 5 (Fri–Sun) distinct pranks for a day,
 * guaranteed never to repeat yesterday's exact prank set, and anchors each to a fixed
 * letter slot so every player hits identical pranks at identical letters today.
 */
export function getDailyTrollPranks(dayKey: string): TrollPrankSpec[] {
  const diff = getTrollWeekdayDifficulty(dayKey);
  const yesterdayKey = getYesterdayDayKey(dayKey);
  const yesterdayDiff = getTrollWeekdayDifficulty(yesterdayKey);
  const yesterdaySig = prankSignature(
    pickPrankTemplatesForSalt(yesterdayKey, yesterdayDiff.prankCount, 0)
  );

  let salt = 0;
  let picked = pickPrankTemplatesForSalt(dayKey, diff.prankCount, salt);
  while (prankSignature(picked) === yesterdaySig && salt < 12) {
    salt += 1;
    picked = pickPrankTemplatesForSalt(dayKey, diff.prankCount, salt);
  }

  const rng = mulberry32(hash32(`daily-troll-slots:${dayKey}:v16:${salt}`));
  const fakeGo = picked.find((p) => p.kind === 'fake-go');
  const fakeFinish = picked.find((p) => p.kind === 'fake-finish');
  const middle = picked.filter((p) => p.kind !== 'fake-go' && p.kind !== 'fake-finish');

  // Evenly space middle pranks across letter indices 3..22 (D..W)
  const midCount = middle.length;
  const startMin = fakeGo ? 4 : 3;
  const endMax = fakeFinish ? 21 : 22;
  const span = Math.max(midCount * 2, endMax - startMin);
  const step = span / Math.max(1, midCount);

  const midSlots: number[] = [];
  for (let i = 0; i < midCount; i++) {
    const bandStart = Math.round(startMin + i * step);
    const bandEnd = Math.min(endMax, Math.round(startMin + (i + 1) * step) - 1);
    const prev = midSlots[i - 1] ?? startMin - 2;
    const lo = Math.max(prev + 2, bandStart);
    const hi = Math.max(lo, bandEnd);
    const slot = lo + Math.floor(rng() * (hi - lo + 1));
    midSlots.push(Math.min(endMax, slot));
  }

  const orderedEntries: Array<{ tmpl: PrankTemplate; triggerIndex: number }> = [];
  if (fakeGo) {
    orderedEntries.push({ tmpl: fakeGo, triggerIndex: 0 });
  }
  middle.forEach((tmpl, idx) => {
    orderedEntries.push({ tmpl, triggerIndex: midSlots[idx] ?? Math.min(22, 4 + idx * 4) });
  });
  if (fakeFinish) {
    orderedEntries.push({ tmpl: fakeFinish, triggerIndex: 24 }); // Y -> fake finish before Z
  }

  return orderedEntries.map(({ tmpl, triggerIndex }) => {
    const triggerLetter = ALPHABET[triggerIndex] ?? 'M';
    const nextLetter = ALPHABET[triggerIndex + 1] ?? 'Z';

    let detourLetter: string | undefined;
    let swapWithLetter: string | undefined;
    let decoyLetter: string | undefined;
    let taunt = tmpl.defaultTaunt;

    if (tmpl.kind === 'detour') {
      const candidates = ALPHABET.filter((ch) => ch !== triggerLetter && ch !== nextLetter);
      detourLetter = candidates[Math.floor(rng() * candidates.length)] ?? 'Q';
      taunt = `Detour! Hit ${detourLetter} before ${nextLetter}!`;
    } else if (tmpl.kind === 'key-swap' || tmpl.kind === 'meme-roast') {
      const candidates = ALPHABET.filter((ch) => ch !== triggerLetter && ch !== nextLetter);
      swapWithLetter = candidates[Math.floor(rng() * candidates.length)] ?? 'X';
      taunt =
        tmpl.kind === 'meme-roast'
          ? `Emotional Damage! ${nextLetter} and ${swapWithLetter} swapped seats!`
          : `Key Swap! ${nextLetter} and ${swapWithLetter} traded places for 3 letters!`;
    } else if (tmpl.kind === 'decoy') {
      const candidates = ALPHABET.filter((ch) => ch !== triggerLetter && ch !== nextLetter);
      decoyLetter = candidates[Math.floor(rng() * candidates.length)] ?? 'K';
      taunt = `Decoy! Don't tap the glowing ${decoyLetter}—stay on ${nextLetter}!`;
    } else if (tmpl.kind === 'double-tap') {
      taunt = `Double Tap! Hit ${nextLetter} TWICE to unlock it!`;
    }

    return {
      kind: tmpl.kind,
      triggerIndex,
      triggerLetter,
      ...(detourLetter !== undefined ? { detourLetter } : {}),
      ...(swapWithLetter !== undefined ? { swapWithLetter } : {}),
      ...(decoyLetter !== undefined ? { decoyLetter } : {}),
      label: tmpl.label,
      taunt,
      voiceCategory: tmpl.voiceCategory,
    };
  });
}

/**
 * Computes minimum par time for The Gremlin accounting for mouse/tap-only chaos speed,
 * mandatory prank overhead, and weekday difficulty curve (Monday gentler -> Sunday brutal).
 */
export function computeGremlinBaseParMs(
  pranks: readonly TrollPrankSpec[],
  dayKey?: string
): number {
  const overheadByKind = new Map(PRANK_CATALOG.map((p) => [p.kind, p.overheadMs]));
  let overheadMs = dayKey ? getTrollWeekdayDifficulty(dayKey).parBufferMs : 1_600;
  for (const prank of pranks) {
    overheadMs += overheadByKind.get(prank.kind) ?? 600;
  }
  const mouseTapBaselineMs = PAR_MS.classic + 7_000;
  return Math.max(PAR_MS.classic + 1_500, mouseTapBaselineMs + overheadMs);
}

/**
 * Boss/Gremlin target = par until 5+ humans finish today, then 60th-percentile pace,
 * never faster than base par.
 */
export function computeGremlinTargetMs(
  pranks: readonly TrollPrankSpec[],
  realTimesMs: readonly number[],
  dayKey?: string
): number {
  const basePar = computeGremlinBaseParMs(pranks, dayKey);
  const valid = realTimesMs
    .filter((t) => Number.isFinite(t) && t >= PAR_MS.classic && t <= TROLL_LIMIT_MS)
    .sort((a, b) => a - b);

  if (valid.length < 5) {
    return basePar;
  }

  const pIdx = Math.max(0, Math.min(valid.length - 1, Math.floor((valid.length - 1) * 0.4)));
  const rawPace = Math.round(valid[pIdx] ?? basePar);
  return Math.max(basePar, Math.min(TROLL_LIMIT_MS - 1_000, rawPace));
}

export function buildGremlinGhost(params: {
  dayKey: string;
  targetMs: number;
  letterCount?: number;
}): GhostRun {
  const letterCount = params.letterCount ?? ALPHABET.length;
  const totalMs = Math.max(PAR_MS.classic, Math.round(params.targetMs));
  return {
    userId: 'gremlin:daily',
    username: 'TheGremlin',
    avatarUrl: null,
    totalMs,
    offsetsMs: buildBotGhostOffsets(totalMs, letterCount),
    isBot: true,
  };
}

export function scrambleQwertyRows(seed: string): string[][] {
  const flat = QWERTY_ROWS.flat();
  const rng = mulberry32(hash32(seed));
  for (let i = flat.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = flat[i]!;
    const b = flat[j]!;
    flat[i] = b;
    flat[j] = a;
  }
  return [flat.slice(0, 10), flat.slice(10, 19), flat.slice(19, 26)];
}

export function computeExpectedTrollHitCount(pranks: readonly TrollPrankSpec[]): {
  expectedSequenceLength: number;
  expectedCorrectHits: number;
} {
  const hasDetour = pranks.some((p) => p.kind === 'detour');
  const hasRewind = pranks.some((p) => p.kind === 'rewind');
  const hasDoubleTap = pranks.some((p) => p.kind === 'double-tap');
  const expectedSequenceLength = ALPHABET.length + (hasDetour ? 1 : 0);
  const expectedCorrectHits =
    expectedSequenceLength + (hasRewind ? 2 : 0) + (hasDoubleTap ? 1 : 0);
  return { expectedSequenceLength, expectedCorrectHits };
}

export function validateTrollKeyLog(params: {
  pranks: readonly TrollPrankSpec[];
  keyLog: KeyLogEntry[];
  startedAtMs: number;
  serverNowMs: number;
  fakeGoPenaltyMs?: number | undefined;
  allowIncomplete?: boolean | undefined;
  maxWallClockLagMs?: number | undefined;
}): {
  valid: boolean;
  reason?: string | undefined;
  completed: boolean;
  rawTypingMs: number | null;
  penaltyMs: number;
  totalTimeMs: number | null;
  reachedIndex: number;
  accuracyPct: number;
  flaggedUnverified: boolean;
} {
  const { pranks, keyLog, startedAtMs, serverNowMs, allowIncomplete = false, maxWallClockLagMs } =
    params;
  const { expectedSequenceLength, expectedCorrectHits } = computeExpectedTrollHitCount(pranks);
  const hasFakeGo = pranks.some((p) => p.kind === 'fake-go');
  const penaltyMs =
    hasFakeGo && params.fakeGoPenaltyMs && params.fakeGoPenaltyMs > 0
      ? TROLL_FAKE_GO_PENALTY_MS
      : 0;

  const fail = (reason: string, reachedIndex = 0, accuracyPct = 100) => ({
    valid: false,
    reason,
    completed: false,
    rawTypingMs: null,
    penaltyMs,
    totalTimeMs: null,
    reachedIndex,
    accuracyPct,
    flaggedUnverified: false,
  });

  const maxLogEntries = Math.max(expectedSequenceLength * 10, 512);
  if (!Array.isArray(keyLog) || keyLog.length > maxLogEntries) {
    return fail('malformed-keylog');
  }

  const detourTrigger = pranks.find((p) => p.kind === 'detour')?.triggerIndex;
  const shiftForDetour = (trig: number) =>
    detourTrigger !== undefined && trig > detourTrigger ? trig + 1 : trig;

  const rewindTriggers = pranks.filter((p) => p.kind === 'rewind').map((p) => p.triggerIndex);
  const doubleTapIndices = new Set(
    pranks.filter((p) => p.kind === 'double-tap').map((p) => shiftForDetour(p.triggerIndex) + 1)
  );
  const usedRewinds = new Set<number>();
  const usedDoubleTaps = new Set<number>();

  let prevEventMs = -1;
  let prevCorrectMs: number | null = null;
  let lastIndex = -1;
  let correctHits = 0;
  let mistakes = 0;
  let maxIndex = -1;

  for (const entry of keyLog) {
    if (!Array.isArray(entry) || entry.length < 3) {
      return fail('malformed-keylog');
    }
    const [idx, ms, correct] = entry;
    if (
      typeof idx !== 'number' ||
      !Number.isInteger(idx) ||
      typeof ms !== 'number' ||
      !Number.isFinite(ms) ||
      typeof correct !== 'boolean' ||
      idx < 0 ||
      idx >= expectedSequenceLength ||
      ms < 0
    ) {
      return fail('out-of-range-entry');
    }
    if (ms <= prevEventMs) {
      return fail('non-monotonic-timestamp');
    }
    prevEventMs = ms;

    if (correct) {
      if (prevCorrectMs !== null && ms - prevCorrectMs < 25) {
        return fail('impossible-key-gap');
      }
      if (lastIndex === -1) {
        if (idx !== 0) {
          return fail('wrong-letter-order');
        }
      } else if (idx === lastIndex + 1) {
        // Normal forward step
      } else if (idx === lastIndex && doubleTapIndices.has(idx) && !usedDoubleTaps.has(idx)) {
        usedDoubleTaps.add(idx);
      } else if (idx <= lastIndex && lastIndex - idx <= 3 && rewindTriggers.length > 0) {
        // Allow rewind rollback once per rewind prank trigger (accounting for detour index shift)
        const matchingRewind = rewindTriggers.find(
          (trig) =>
            !usedRewinds.has(trig) &&
            (lastIndex === trig || lastIndex === shiftForDetour(trig))
        );
        if (matchingRewind === undefined) {
          return fail('wrong-letter-order');
        }
        usedRewinds.add(matchingRewind);
      } else {
        return fail('wrong-letter-order');
      }

      prevCorrectMs = ms;
      correctHits++;
      lastIndex = idx;
      if (idx > maxIndex) maxIndex = idx;
    } else {
      mistakes++;
    }
  }

  const reachedFinalLetter = lastIndex === expectedSequenceLength - 1;
  const completed = reachedFinalLetter && correctHits >= expectedSequenceLength;
  const accuracyPct =
    correctHits + mistakes > 0
      ? Math.max(0, Math.min(100, Math.round((correctHits / (correctHits + mistakes)) * 100)))
      : 100;

  if (!completed && !allowIncomplete) {
    return fail('incomplete-troll-run', Math.max(0, maxIndex + 1), accuracyPct);
  }

  if (!completed) {
    return {
      valid: true,
      completed: false,
      rawTypingMs: null,
      penaltyMs,
      totalTimeMs: null,
      reachedIndex: Math.max(0, maxIndex + 1),
      accuracyPct,
      flaggedUnverified: false,
    };
  }

  const rawTypingMs = Math.round(prevCorrectMs ?? prevEventMs);
  const minFloorMs = Math.max(1_500, Math.round((expectedSequenceLength / 26) * 1_500));
  if (rawTypingMs < minFloorMs) {
    return fail('too-fast', expectedSequenceLength, accuracyPct);
  }

  const serverElapsedMs = serverNowMs - startedAtMs;
  if (serverElapsedMs < rawTypingMs - 300) {
    return fail('clock-mismatch', expectedSequenceLength, accuracyPct);
  }
  if (maxWallClockLagMs !== undefined && serverElapsedMs > rawTypingMs + maxWallClockLagMs) {
    return fail('clock-mismatch', expectedSequenceLength, accuracyPct);
  }

  const equivalent26Ms = (rawTypingMs * 26) / expectedSequenceLength;
  const flaggedUnverified = equivalent26Ms < 2_600;

  void expectedCorrectHits;
  const totalTimeMs = rawTypingMs + penaltyMs;
  return {
    valid: true,
    completed: true,
    rawTypingMs,
    penaltyMs,
    totalTimeMs,
    reachedIndex: expectedSequenceLength,
    accuracyPct,
    flaggedUnverified,
  };
}

export function pickGremlinIntroLine(dayKey: string): string {
  const idx = Math.floor(
    seededRange(mulberry32(hash32(`gremlin-intro:${dayKey}`)), 0, GREMLIN_LINES.intro.length)
  );
  return GREMLIN_LINES.intro[idx] ?? GREMLIN_LINES.intro[0];
}
