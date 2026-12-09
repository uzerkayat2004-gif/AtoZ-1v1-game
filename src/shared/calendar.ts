import { DEV_DAY_KEY_OVERRIDE, SOLO_DAILY_CONFIG } from './config';
import {
  DUEL_RULES,
  SOLO_RULES,
  getRuleById,
  pickDailyRulesForDayNumber,
  resolveDaily1v1SeriesFormat,
  type LockedDailySchedule,
  type RuleDefinition,
} from './rules';
import type {
  DailyMetadata,
  DuelChallengeSpec,
  DuelDailyKind,
  SequenceMode,
  SoloChallengeSpec,
  SoloDailyKind,
} from './types';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function formatUtcDayKeyFromDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getUtcDayKey(
  nowMs: number = Date.now(),
  override: string | null = DEV_DAY_KEY_OVERRIDE
): string {
  if (override && DAY_KEY_RE.test(override)) {
    return override;
  }
  return formatUtcDayKeyFromDate(new Date(nowMs));
}

export function isValidDayKey(dayKey: string): boolean {
  const match = DAY_KEY_RE.exec(dayKey);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() + 1 === month &&
    utc.getUTCDate() === day
  );
}

export function parseDayKeyToUtcMs(dayKey: string): number {
  const match = DAY_KEY_RE.exec(dayKey);
  if (!match) {
    throw new Error(`Invalid UTC dayKey: ${dayKey}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
}

export function getDayNumber(dayKey: string): number {
  return Math.floor(parseDayKeyToUtcMs(dayKey) / 86_400_000);
}

/**
 * Anchor date for AtoZ Day numbering so Day N progresses monotonically with
 * UTC calendar days and never shows "Day 1" alongside multi-day streaks.
 */
export const ATOZ_EPOCH_DAY_KEY = '2026-11-26';

export function getAtoZDayIndex(dayKey: string): number {
  const diff = getDayNumber(dayKey) - getDayNumber(ATOZ_EPOCH_DAY_KEY) + 1;
  return Math.max(1, diff);
}

export function getYesterdayDayKey(dayKey: string): string {
  const prevMs = parseDayKeyToUtcMs(dayKey) - 86_400_000;
  return formatUtcDayKeyFromDate(new Date(prevMs));
}

export function getUtcMonthKey(dayKey: string): string {
  return dayKey.slice(0, 7);
}

export function formatUtcPostDate(dayKey: string): string {
  const utcMs = parseDayKeyToUtcMs(dayKey);
  const d = new Date(utcMs);
  const monthName = MONTHS_SHORT[d.getUTCMonth()] ?? 'Jan';
  return `${monthName} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function formatShortUtcDate(dayKey: string): string {
  const utcMs = parseDayKeyToUtcMs(dayKey);
  const d = new Date(utcMs);
  const monthName = MONTHS_SHORT[d.getUTCMonth()] ?? 'Jan';
  return `${monthName} ${d.getUTCDate()}`;
}

export const SOLO_DAILY_ROTATION_COUNT = SOLO_RULES.length;
export const DUEL_DAILY_ROTATION_COUNT = DUEL_RULES.length;

function toSequenceMode(rule: RuleDefinition): SequenceMode {
  if (rule.sequenceKind === 'reverse') return 'reverse';
  if (rule.sequenceKind === 'shuffled') return 'shuffled';
  return 'classic';
}

export function ruleDefinitionToSoloSpec(
  rule: RuleDefinition,
  dayNumber: number
): SoloChallengeSpec {
  const index = Math.max(0, SOLO_RULES.findIndex((r) => r.ruleId === rule.ruleId));
  let limitMs = rule.limitMs;
  if (rule.legacyKind === 'beat-the-clock') {
    const targets = SOLO_DAILY_CONFIG.beatTheClock.targetsMs;
    const cycleIndex =
      ((Math.floor(dayNumber / SOLO_RULES.length) % targets.length) + targets.length) %
      targets.length;
    limitMs = targets[cycleIndex] ?? rule.limitMs;
  }
  return {
    index,
    ruleId: rule.ruleId,
    explainerClipId: rule.explainerClipId,
    kind: rule.legacyKind as SoloDailyKind,
    name: rule.name,
    description: rule.description,
    sequenceMode: toSequenceMode(rule),
    sequenceKind: rule.sequenceKind,
    changesTyping: rule.changesTyping,
    runs: rule.runs,
    letterCount: rule.letterCount,
    limitMs,
    ...(rule.clickOnly || rule.mirrored ? { clickOnly: true } : {}),
    ...(rule.mirrored ? { mirrored: true } : {}),
    ...(rule.suddenDeath ? { suddenDeath: true } : {}),
    ...(typeof rule.blindAfterIndex === 'number'
      ? { blindAfterIndex: rule.blindAfterIndex }
      : {}),
    ...(rule.requireShift ? { requireShift: true } : {}),
    ...(typeof rule.typoTaxMs === 'number' ? { typoTaxMs: rule.typoTaxMs } : {}),
    ...(typeof rule.memoryFlashMs === 'number' ? { memoryFlashMs: rule.memoryFlashMs } : {}),
    ...(rule.countdownSprint ? { countdownSprint: true } : {}),
  };
}

export function ruleDefinitionToDuelSpec(
  rule: RuleDefinition,
  dayCompanionRules?: readonly (RuleDefinition | undefined | null)[]
): DuelChallengeSpec {
  const index = Math.max(0, DUEL_RULES.findIndex((r) => r.ruleId === rule.ruleId));
  const effectiveSeriesFormat = resolveDaily1v1SeriesFormat(
    [rule, ...(dayCompanionRules ?? [])],
    rule.seriesFormat ?? 3
  );
  return {
    index,
    ruleId: rule.ruleId,
    explainerClipId: rule.explainerClipId,
    kind: rule.legacyKind as DuelDailyKind,
    name: rule.name,
    description: rule.description,
    sequenceMode: toSequenceMode(rule),
    sequenceKind: rule.sequenceKind,
    changesTyping: Boolean(rule.changesTyping || dayCompanionRules?.some((r) => r?.changesTyping)),
    seriesFormat: effectiveSeriesFormat,
    runs: rule.runs,
    letterCount: rule.letterCount,
    roundLimitMs: rule.limitMs,
    ...(rule.clickOnly || rule.mirrored ? { clickOnly: true } : {}),
    ...(rule.mirrored ? { mirrored: true } : {}),
    ...(rule.suddenDeath ? { suddenDeath: true } : {}),
    ...(rule.handicapEnabled ? { handicapEnabled: true } : {}),
    ...(rule.tugOfWar ? { tugOfWar: true } : {}),
    ...(rule.stealOnMistake ? { stealOnMistake: true } : {}),
    ...(rule.pressureShrink ? { pressureShrink: true } : {}),
    ...(rule.mixedBo7 ? { mixedBo7: true } : {}),
  };
}

export function getSoloChallengeByRuleId(ruleId: string, dayKey: string): SoloChallengeSpec {
  const found = getRuleById(ruleId);
  const rule = found && found.mode === 'solo' ? found : SOLO_RULES[0]!;
  return ruleDefinitionToSoloSpec(rule, getDayNumber(dayKey));
}

export function getDuelChallengeByRuleId(
  ruleId: string,
  soloRuleId?: string | undefined
): DuelChallengeSpec {
  const found = getRuleById(ruleId);
  const rule = found && found.mode === '1v1' ? found : DUEL_RULES[0]!;
  const soloRule = soloRuleId ? getRuleById(soloRuleId) : undefined;
  return ruleDefinitionToDuelSpec(rule, soloRule ? [soloRule] : undefined);
}

export function getSoloChallengeForDay(dayKey: string): SoloChallengeSpec {
  const dayNumber = getDayNumber(dayKey);
  const { solo } = pickDailyRulesForDayNumber(dayNumber);
  return ruleDefinitionToSoloSpec(solo, dayNumber);
}

export function getDuelChallengeForDay(dayKey: string): DuelChallengeSpec {
  const dayNumber = getDayNumber(dayKey);
  const { solo, duel } = pickDailyRulesForDayNumber(dayNumber);
  return ruleDefinitionToDuelSpec(duel, [solo]);
}

export const SOLO_TROLL_BANK: Record<SoloDailyKind, readonly [string, string, string]> = {
  'beat-the-clock': [
    "A to Z in {limit} seconds. Your thumbs aren't ready.",
    '{limit} seconds. 26 letters. Zero excuses.',
    'The clock is undefeated. Be the first.',
  ],
  'classic-sprint': [
    'Pure A to Z. No tricks, just raw speed.',
    '26 letters. How fast can your hands really fly?',
    'Classic Sprint day. Time to break your PB.',
  ],
  reverse: [
    "Z to A. Yes, backwards. No, you can't.",
    'Say the alphabet backwards. Now type it faster.',
    'Backwards day. Your brain is not invited.',
  ],
  'every-other': [
    'A, C, E, G... 13 letters. Blink and you lose.',
    'Half the alphabet, double the chaos.',
    'Skip every other letter without tripping once.',
  ],
  'double-vowels': [
    'Hit every vowel twice. A-A, E-E, I-I, O-O, U-U.',
    '31 letters. One missed vowel and your rhythm is toast.',
    'Double vowels day. Your autopilot is officially broken.',
  ],
  'no-mistakes': [
    'One wrong key and your run explodes. Good luck.',
    'Zero mistakes allowed. Breathe before you tap.',
    'Perfection or bust. 26 clean hits straight.',
  ],
  'blind-after-5': [
    'Key labels vanish after E. Trust your muscle memory.',
    'Five letters with training wheels, twenty-one in the dark.',
    'Blind after 5. Hope you actually know QWERTY.',
  ],
  'random-letters': [
    'We shuffled the alphabet. Good luck, keyboard warrior.',
    "Your muscle memory can't save you today.",
    'Random letters. Random tears.',
  ],
  'speed-ladder': [
    'A to M warm-up, then straight into full A to Z.',
    '39 letters. Survive the ladder without gassing out.',
    'Speed Ladder day. Pace the climb, sprint the finish.',
  ],
  'triple-run': [
    '78 letters, 30 seconds. Bet you choke at the second Q.',
    'A to Z three times. Your fingers will file a complaint.',
    'Three runs, zero breaks, one crown.',
  ],
  'alphabet-sandwich': [
    'A, Z, B, Y, C, X... pinch both ends to the middle.',
    'Alphabet Sandwich: your brain is going to zig when it should zag.',
    'Outside-in A to Z. Meet at M and N without crashing.',
  ],
  'skip-two': [
    'A, D, G, J, M, P, S, V, Y. Nine letters, pure reflexes.',
    'Skip Two: every third letter only. Blink and you overshoot.',
    'Nine letters. Zero room for hesitation.',
  ],
  'capitals-only': [
    'HOLD SHIFT OR CAPS LOCK. EVERY LETTER MUST SCREAM.',
    'Capitals Only: lowercase keys will bounce right off.',
    'ALL CAPS SPRINT. YOUR PINKY IS ABOUT TO EARN ITS KEEP.',
  ],
  'typo-tax': [
    'No stun, just a brutal +0.5s tax on every single typo.',
    'Typo Tax day: fast and sloppy loses to clean and lethal.',
    'Every slip costs half a second. Keep it spotless.',
  ],
  'memory-flash': [
    'Three seconds to memorize the shuffle, then the letters vanish.',
    'Memory Flash: photographic brains eat today.',
    'Look fast. After 3 seconds you type in the dark.',
  ],
  'countdown-sprint': [
    '10 seconds on the clock. Mash through as many letters as you can.',
    'Countdown Sprint: pure 10-second keyboard blitz.',
    'Ten seconds. How deep into the alphabet can you get?',
  ],
};

export const DUEL_HOOK_BANK: Record<DuelDailyKind, string> = {
  'random-letters': "Think you're fast? 1v1 me.",
  'mirror-duel': 'Flipped keyboard 1v1. Left is right, chaos is guaranteed.',
  'sudden-death': 'One typo loses the round. Zero mercy.',
  handicap: 'Elo-balanced 1v1. No excuses, pure clutch.',
  relay: '52-letter Relay: A to Z forward, Z to A back.',
  'first-to-3': 'First to 3 rounds wins the crown. Bring stamina.',
  'tug-of-war': 'Every correct key pulls the rope your way. Drag them across.',
  steal: 'Every typo gifts your rival a free letter. Do not blink.',
  pressure: 'Fall behind and your target shrinks. Stay ahead or fold.',
  'bo7-mixed': 'Best of 7 chaos: brand new alphabet rule every single round.',
  'double-atoz': '52 letters. Loser types in silence.',
  reverse: 'Backwards duel. Who folds first?',
  'win-streak': "3 wins in a row or you're bot food.",
};

export function pickSoloTrollLine(solo: SoloChallengeSpec, dayNumber: number): string {
  const bank = SOLO_TROLL_BANK[solo.kind];
  const idx = ((dayNumber % bank.length) + bank.length) % bank.length;
  const raw = bank[idx] ?? bank[0];
  const limitSecs = String(Math.round(solo.limitMs / 1000));
  return raw.replace(/\{limit\}/g, limitSecs);
}

export function buildDailyPostTitle(params: {
  postNumber: number;
  trollLine: string;
  soloName: string;
  duelName: string;
}): string {
  const dayNum = Math.max(1, Math.floor(params.postNumber));
  const full = `AtoZ Day ${dayNum}: ${params.trollLine} • ${params.soloName} + ${params.duelName}`;
  if (full.length <= 300) return full;
  return `${full.slice(0, 297)}...`;
}

export function getDailyMetadataFromLockedSchedule(
  dayKey: string,
  schedule: LockedDailySchedule | null,
  postNumber?: number | undefined
): DailyMetadata {
  const solo = schedule
    ? getSoloChallengeByRuleId(schedule.soloRuleId, dayKey)
    : getSoloChallengeForDay(dayKey);
  const duel = schedule
    ? getDuelChallengeByRuleId(schedule.duelRuleId, schedule.soloRuleId)
    : getDuelChallengeForDay(dayKey);
  const formattedDate = formatUtcPostDate(dayKey);
  const dayNumber = getDayNumber(dayKey);
  const resolvedPostNumber =
    typeof postNumber === 'number' && Number.isFinite(postNumber) && postNumber >= 1
      ? Math.floor(postNumber)
      : Math.max(1, dayNumber + 1);
  const trollLine = pickSoloTrollLine(solo, dayNumber);
  const duelHook = DUEL_HOOK_BANK[duel.kind];
  return {
    dayKey,
    monthKey: getUtcMonthKey(dayKey),
    dayNumber,
    postNumber: resolvedPostNumber,
    formattedDate,
    postTitle: buildDailyPostTitle({
      postNumber: resolvedPostNumber,
      trollLine,
      soloName: solo.name,
      duelName: duel.name,
    }),
    trollLine,
    duelHook,
    solo,
    duel,
  };
}

export function getDailyMetadata(dayKey: string, postNumber?: number | undefined): DailyMetadata {
  return getDailyMetadataFromLockedSchedule(dayKey, null, postNumber);
}

export const DAILY_RESET_UTC_HOUR = 0;

export function getNextUtcResetMs(nowMs: number = Date.now()): number {
  const d = new Date(nowMs);
  return Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() + 1,
    DAILY_RESET_UTC_HOUR,
    0,
    0,
    0
  );
}

export function formatUtcTimeOnly(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} UTC`;
}

type ZoneMapping = { standard: string; dst?: string | undefined; stdOffsetMin: number };

const IANA_ZONE_NAMES: Record<string, ZoneMapping> = {
  'UTC': { standard: 'UTC', stdOffsetMin: 0 },
  'Etc/UTC': { standard: 'UTC', stdOffsetMin: 0 },
  'Etc/GMT': { standard: 'GMT', stdOffsetMin: 0 },
  'Asia/Kolkata': { standard: 'IST', stdOffsetMin: 330 },
  'Asia/Calcutta': { standard: 'IST', stdOffsetMin: 330 },
  'Asia/Colombo': { standard: 'IST', stdOffsetMin: 330 },
  'Asia/Karachi': { standard: 'PKT', stdOffsetMin: 300 },
  'Asia/Dubai': { standard: 'GST', stdOffsetMin: 240 },
  'Asia/Riyadh': { standard: 'AST', stdOffsetMin: 180 },
  'Asia/Tehran': { standard: 'IRST', stdOffsetMin: 210 },
  'Asia/Dhaka': { standard: 'BST', stdOffsetMin: 360 },
  'Asia/Kathmandu': { standard: 'NPT', stdOffsetMin: 345 },
  'Asia/Bangkok': { standard: 'ICT', stdOffsetMin: 420 },
  'Asia/Jakarta': { standard: 'WIB', stdOffsetMin: 420 },
  'Asia/Singapore': { standard: 'SGT', stdOffsetMin: 480 },
  'Asia/Kuala_Lumpur': { standard: 'MYT', stdOffsetMin: 480 },
  'Asia/Manila': { standard: 'PHT', stdOffsetMin: 480 },
  'Asia/Shanghai': { standard: 'CST', stdOffsetMin: 480 },
  'Asia/Hong_Kong': { standard: 'HKT', stdOffsetMin: 480 },
  'Asia/Taipei': { standard: 'CST', stdOffsetMin: 480 },
  'Asia/Tokyo': { standard: 'JST', stdOffsetMin: 540 },
  'Asia/Seoul': { standard: 'KST', stdOffsetMin: 540 },
  'Australia/Perth': { standard: 'AWST', stdOffsetMin: 480 },
  'Australia/Adelaide': { standard: 'ACST', dst: 'ACDT', stdOffsetMin: 570 },
  'Australia/Brisbane': { standard: 'AEST', stdOffsetMin: 600 },
  'Australia/Sydney': { standard: 'AEST', dst: 'AEDT', stdOffsetMin: 600 },
  'Australia/Melbourne': { standard: 'AEST', dst: 'AEDT', stdOffsetMin: 600 },
  'Pacific/Auckland': { standard: 'NZST', dst: 'NZDT', stdOffsetMin: 720 },
  'Europe/London': { standard: 'GMT', dst: 'BST', stdOffsetMin: 0 },
  'Europe/Dublin': { standard: 'GMT', dst: 'IST', stdOffsetMin: 0 },
  'Europe/Lisbon': { standard: 'WET', dst: 'WEST', stdOffsetMin: 0 },
  'Europe/Paris': { standard: 'CET', dst: 'CEST', stdOffsetMin: 60 },
  'Europe/Berlin': { standard: 'CET', dst: 'CEST', stdOffsetMin: 60 },
  'Europe/Madrid': { standard: 'CET', dst: 'CEST', stdOffsetMin: 60 },
  'Europe/Rome': { standard: 'CET', dst: 'CEST', stdOffsetMin: 60 },
  'Europe/Amsterdam': { standard: 'CET', dst: 'CEST', stdOffsetMin: 60 },
  'Europe/Warsaw': { standard: 'CET', dst: 'CEST', stdOffsetMin: 60 },
  'Europe/Stockholm': { standard: 'CET', dst: 'CEST', stdOffsetMin: 60 },
  'Europe/Zurich': { standard: 'CET', dst: 'CEST', stdOffsetMin: 60 },
  'Europe/Athens': { standard: 'EET', dst: 'EEST', stdOffsetMin: 120 },
  'Europe/Helsinki': { standard: 'EET', dst: 'EEST', stdOffsetMin: 120 },
  'Europe/Istanbul': { standard: 'TRT', stdOffsetMin: 180 },
  'Europe/Moscow': { standard: 'MSK', stdOffsetMin: 180 },
  'Africa/Cairo': { standard: 'EET', dst: 'EEST', stdOffsetMin: 120 },
  'Africa/Johannesburg': { standard: 'SAST', stdOffsetMin: 120 },
  'Africa/Lagos': { standard: 'WAT', stdOffsetMin: 60 },
  'America/New_York': { standard: 'EST', dst: 'EDT', stdOffsetMin: -300 },
  'America/Toronto': { standard: 'EST', dst: 'EDT', stdOffsetMin: -300 },
  'America/Detroit': { standard: 'EST', dst: 'EDT', stdOffsetMin: -300 },
  'America/Chicago': { standard: 'CST', dst: 'CDT', stdOffsetMin: -360 },
  'America/Mexico_City': { standard: 'CST', stdOffsetMin: -360 },
  'America/Denver': { standard: 'MST', dst: 'MDT', stdOffsetMin: -420 },
  'America/Phoenix': { standard: 'MST', stdOffsetMin: -420 },
  'America/Los_Angeles': { standard: 'PST', dst: 'PDT', stdOffsetMin: -480 },
  'America/Vancouver': { standard: 'PST', dst: 'PDT', stdOffsetMin: -480 },
  'America/Anchorage': { standard: 'AKST', dst: 'AKDT', stdOffsetMin: -540 },
  'Pacific/Honolulu': { standard: 'HST', stdOffsetMin: -600 },
  'America/Halifax': { standard: 'AST', dst: 'ADT', stdOffsetMin: -240 },
  'America/St_Johns': { standard: 'NST', dst: 'NDT', stdOffsetMin: -210 },
  'America/Sao_Paulo': { standard: 'BRT', stdOffsetMin: -180 },
  'America/Argentina/Buenos_Aires': { standard: 'ART', stdOffsetMin: -180 },
};

const UNIQUE_OFFSET_FALLBACKS: Record<number, string> = {
  330: 'IST',
  345: 'NPT',
  540: 'JST',
  300: 'PKT',
};

function getTimeZoneOffsetMinutesAt(ms: number, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date(ms));
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    if (tzPart === 'GMT' || tzPart === 'UTC') return 0;
    const m = tzPart.match(/^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?$/);
    if (!m) return null;
    const sign = m[1] === '-' ? -1 : 1;
    const h = Number.parseInt(m[2] ?? '0', 10);
    const min = Number.parseInt(m[3] ?? '0', 10);
    return sign * (h * 60 + min);
  } catch {
    return null;
  }
}

function formatUtcOffsetLabel(offsetMin: number): string {
  if (offsetMin === 0) return 'UTC';
  const sign = offsetMin > 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `UTC${sign}${h}` : `UTC${sign}${h}:${String(m).padStart(2, '0')}`;
}

/**
 * Resolves a friendly short time zone name (e.g. "IST", "EST", "EDT", "PST", "PDT", "GMT", "BST", "CET", "JST")
 * instead of raw "GMT+5:30", falling back to UTC offset only for unknown zones.
 */
export function resolveFriendlyTimeZoneName(
  ms: number,
  explicitTimeZone?: string | undefined
): string {
  try {
    const resolvedTz =
      explicitTimeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
    const mapped = IANA_ZONE_NAMES[resolvedTz];
    const offsetMin = getTimeZoneOffsetMinutesAt(ms, resolvedTz);

    if (mapped) {
      if (mapped.dst && offsetMin !== null && offsetMin !== mapped.stdOffsetMin) {
        return mapped.dst;
      }
      return mapped.standard;
    }

    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: resolvedTz,
      timeZoneName: 'short',
    }).formatToParts(new Date(ms));
    const rawShort = parts.find((p) => p.type === 'timeZoneName')?.value?.trim() ?? '';
    if (rawShort && /^[A-Z]{2,5}$/.test(rawShort)) {
      return rawShort;
    }

    if (offsetMin !== null) {
      const unique = UNIQUE_OFFSET_FALLBACKS[offsetMin];
      if (unique) return unique;
      return formatUtcOffsetLabel(offsetMin);
    }
    return rawShort.replace(/^GMT/, 'UTC') || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Formats an instant in the viewer's local clock with friendly zone name, e.g. "5:30 AM IST".
 */
export function formatLocalTimeWithZone(
  ms: number,
  explicitTimeZone?: string | undefined
): string {
  try {
    const tz = explicitTimeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const clock = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      ...(tz ? { timeZone: tz } : {}),
    }).format(new Date(ms));
    const zoneName = resolveFriendlyTimeZoneName(ms, tz);
    return `${clock} ${zoneName}`;
  } catch {
    return formatUtcTimeOnly(ms);
  }
}

/**
 * Formats an instant in the viewer's local time WITH its friendly zone name plus UTC in brackets,
 * e.g. "5:30 AM IST (00:00 UTC)".
 */
export function formatLocalAndUtcTime(
  ms: number,
  explicitTimeZone?: string | undefined
): string {
  const utcStr = formatUtcTimeOnly(ms);
  const localStr = formatLocalTimeWithZone(ms, explicitTimeZone);
  if (localStr.endsWith(' UTC')) {
    return utcStr;
  }
  return `${localStr} (${utcStr})`;
}

/**
 * Compact Today header reset label, e.g. "Resets 5:30 AM IST".
 */
export function formatLocalResetTimeShort(
  nowMs: number = Date.now(),
  explicitTimeZone?: string | undefined
): string {
  const nextResetMs = getNextUtcResetMs(nowMs);
  return `Resets ${formatLocalTimeWithZone(nextResetMs, explicitTimeZone)}`;
}

export function formatUtcResetCountdown(
  nowMs: number,
  includeZone = true,
  explicitTimeZone?: string | undefined
): string {
  const nextResetMs = getNextUtcResetMs(nowMs);
  const diffMs = Math.max(0, nextResetMs - nowMs);
  const totalMinutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!includeZone) {
    return `Resets in ${hours}h ${minutes}m`;
  }
  return `Resets in ${hours}h ${minutes}m · ${formatLocalAndUtcTime(nextResetMs, explicitTimeZone)}`;
}
