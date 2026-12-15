import { getDayNumber } from './calendar';
import { buildBotGhostOffsets } from './ghosts';
import { hash32, mulberry32, seededRange } from './rng';
import {
  TWIST_RULES,
  getRuleById,
  pickDailyRulesForDayNumber,
  type RuleDefinition,
} from './rules';
import { ALPHABET, generateSequence } from './sequences';
import type { DailyBossSpec, GhostRun, KeyLogEntry, TwistId, TwistSpec } from './types';
import { pickBossForDay } from './bosses';

const VOWEL_SET = new Set(['A', 'E', 'I', 'O', 'U']);

function ruleToTwistSpec(rule: RuleDefinition): TwistSpec {
  return {
    id: rule.legacyKind as TwistId,
    ruleId: rule.ruleId,
    explainerClipId: rule.explainerClipId,
    name: rule.name.toUpperCase(),
    rule: rule.description,
    limitMs: rule.limitMs,
    clickOnly: Boolean(rule.clickOnly || rule.mirrored),
    suddenDeath: Boolean(rule.suddenDeath),
    blackoutAfterMs: typeof rule.blackoutAfterMs === 'number' ? rule.blackoutAfterMs : null,
    ...(typeof rule.blindAfterIndex === 'number' ? { blindAfterIndex: rule.blindAfterIndex } : {}),
    mirrored: Boolean(rule.mirrored),
    defaultBossMs: rule.parMs,
    letterCount: rule.letterCount,
  };
}

export const TWIST_CATALOG: readonly TwistSpec[] = TWIST_RULES.map(ruleToTwistSpec);

export function getTwistSpecById(id: TwistId): TwistSpec {
  return TWIST_CATALOG.find((t) => t.id === id) ?? TWIST_CATALOG[0]!;
}

export function getTwistSpecByRuleId(ruleId: string): TwistSpec {
  const rule = getRuleById(ruleId);
  if (rule && rule.mode === 'twist') {
    return ruleToTwistSpec(rule);
  }
  return TWIST_CATALOG[0]!;
}

/**
 * Returns today's Twist deterministically by dayKey, guaranteeing no twist repeats
 * within any 7-day rolling window.
 */
export function getTwistForDay(dayKey: string): TwistSpec {
  const dayNumber = getDayNumber(dayKey);
  const { twist } = pickDailyRulesForDayNumber(dayNumber);
  return ruleToTwistSpec(twist);
}

export function getTwistSequence(twistId: TwistId, dayKey?: string): string[] {
  if (twistId === 'first-half') {
    return ALPHABET.slice(0, 13);
  }
  if (twistId === 'reverse') {
    return [...ALPHABET].reverse();
  }
  if (twistId === 'skip') {
    return ALPHABET.filter((_, idx) => idx % 2 === 0);
  }
  if (twistId === 'skip-two') {
    return ALPHABET.filter((_, idx) => idx % 3 === 0);
  }
  if (twistId === 'vowel-free') {
    return ALPHABET.filter((ch) => !VOWEL_SET.has(ch));
  }
  if (twistId === 'double-vowels') {
    const out: string[] = [];
    for (const ch of ALPHABET) {
      out.push(ch);
      if (VOWEL_SET.has(ch)) out.push(ch);
    }
    return out;
  }
  if (twistId === 'shuffled-sprint') {
    return generateSequence('shuffled', {
      seed: `${dayKey ?? 'default'}:twist-shuffled-sprint`,
      runs: 1,
    });
  }
  if (twistId === 'half-reverse') {
    const firstHalf = ALPHABET.slice(0, 13); // A..M
    const secondHalf = ALPHABET.slice(13).reverse(); // Z..N
    return [...firstHalf, ...secondHalf];
  }
  if (twistId === 'alphabet-sandwich') {
    const out: string[] = [];
    for (let i = 0; i < 13; i++) {
      out.push(ALPHABET[i]!);
      out.push(ALPHABET[25 - i]!);
    }
    return out;
  }
  return [...ALPHABET];
}

export function isTwistDesktopKeyboardDisabled(twist: Pick<TwistSpec, 'clickOnly'>): boolean {
  return twist.clickOnly;
}

/**
 * Evaluates a Twist keyLog, honoring Sudden Death (first mistake ends the run immediately
 * and records "DEAD at {expectedLetter}").
 */
export function evaluateTwistKeyLog(params: {
  twist: Pick<TwistSpec, 'suddenDeath'>;
  sequence: readonly string[];
  keyLog: readonly KeyLogEntry[];
}): {
  suddenDeathDied: boolean;
  deadAtLetter: string | null;
  reachedIndex: number;
} {
  let reached = 0;
  for (const [idx, , correct] of params.keyLog) {
    if (!correct) {
      if (params.twist.suddenDeath) {
        return {
          suddenDeathDied: true,
          deadAtLetter: params.sequence[idx] ?? null,
          reachedIndex: reached,
        };
      }
    } else {
      reached = Math.max(reached, idx + 1);
    }
  }
  return {
    suddenDeathDied: false,
    deadAtLetter: null,
    reachedIndex: reached,
  };
}

/**
 * Boss target = per-twist par until 5+ humans played today, then the 60th-percentile
 * human time today (better-than-average wins), clamped so it is never faster than par.
 */
export function computeTwistBossTargetMs(
  twist: TwistSpec,
  realTimesMs: readonly number[]
): number {
  const valid = realTimesMs
    .filter((t) => Number.isFinite(t) && t >= 1500 && t <= twist.limitMs)
    .sort((a, b) => a - b);

  if (valid.length < 5) {
    return twist.defaultBossMs;
  }

  const pIdx = Math.max(0, Math.min(valid.length - 1, Math.floor((valid.length - 1) * 0.4)));
  const rawPace = Math.round(valid[pIdx] ?? twist.defaultBossMs);
  return Math.max(twist.defaultBossMs, Math.min(twist.limitMs, rawPace));
}

export function didBeatDailyBoss(params: {
  completed: boolean;
  passed: boolean;
  timeMs: number | null;
  bossTargetMs: number;
}): boolean {
  return (
    params.completed &&
    params.passed &&
    params.timeMs !== null &&
    params.timeMs <= params.bossTargetMs
  );
}

export function buildTwistBossGhost(params: {
  dayKey: string;
  twist: TwistSpec;
  boss?: DailyBossSpec | undefined;
  targetMs: number;
}): GhostRun {
  const boss = params.boss ?? pickBossForDay(params.dayKey);
  const seq = getTwistSequence(params.twist.id, params.dayKey);
  const rng = mulberry32(hash32(`${params.dayKey}:${boss.id}:${params.twist.id}`));
  const baseOffsets = buildBotGhostOffsets(params.targetMs, seq.length);
  const jittered = baseOffsets.map((t, i) => {
    if (i === baseOffsets.length - 1) return params.targetMs;
    const prev = i > 0 ? baseOffsets[i - 1]! : 0;
    const step = t - prev;
    return Math.max(40, Math.round(prev + step * seededRange(rng, 0.85, 1.15)));
  });

  let running = 0;
  const monotonic = jittered.map((val, idx) => {
    if (idx === jittered.length - 1) return Math.max(running + 25, params.targetMs);
    running = Math.min(params.targetMs - (jittered.length - idx) * 20, Math.max(running + 30, val));
    return running;
  });

  return {
    userId: boss.id,
    username: boss.name,
    avatarUrl: null,
    totalMs: monotonic[monotonic.length - 1] ?? params.targetMs,
    offsetsMs: monotonic,
    isBot: true,
  };
}
