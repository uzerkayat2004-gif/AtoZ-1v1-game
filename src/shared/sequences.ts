import { hash32, mulberry32 } from './rng';
import type { DuelDailyKind, SequenceMode, SoloDailyKind } from './types';

export const ALPHABET: string[] = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export type GenerateSequenceOptions = {
  seed?: string | undefined;
  runs?: number | undefined;
};

function generateSingleRun(mode: SequenceMode, seed?: string): string[] {
  if (mode === 'classic') {
    return [...ALPHABET];
  }
  if (mode === 'reverse') {
    return [...ALPHABET].reverse();
  }

  const copy = [...ALPHABET];
  const nextRand = seed !== undefined ? mulberry32(hash32(seed)) : Math.random;
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const current = copy[i];
    const swap = copy[j];
    if (current !== undefined && swap !== undefined) {
      copy[i] = swap;
      copy[j] = current;
    }
  }
  return copy;
}

export function generateSequence(
  mode: SequenceMode,
  options?: GenerateSequenceOptions
): string[] {
  const runs = Math.max(1, options?.runs ?? 1);
  if (runs === 1) {
    return generateSingleRun(mode, options?.seed);
  }

  const out: string[] = [];
  for (let r = 0; r < runs; r++) {
    const runSeed = options?.seed !== undefined ? `${options.seed}:r${r}` : undefined;
    out.push(...generateSingleRun(mode, runSeed));
  }
  return out;
}

const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);

export const BO7_ROUND_MODES = [
  'classic',
  'reverse',
  'shuffled',
  'every-other',
  'double-vowels',
  'alphabet-sandwich',
  'half-reverse',
] as const;

export type Bo7RoundRuleMode = (typeof BO7_ROUND_MODES)[number];

const BO7_ROUND_LABELS: Record<Bo7RoundRuleMode, string> = {
  classic: 'Classic A→Z',
  reverse: 'Reverse Z→A',
  shuffled: 'Random Shuffle',
  'every-other': 'Every Other (A C E…)',
  'double-vowels': 'Double Vowels',
  'alphabet-sandwich': 'Alphabet Sandwich',
  'half-reverse': 'Half Reverse (A–M, Z–N)',
};

function generateBo7ModeSequence(
  mode: Bo7RoundRuleMode,
  dayKey: string,
  matchId: string,
  roundNumber: number
): string[] {
  if (mode === 'classic') return [...ALPHABET];
  if (mode === 'reverse') return [...ALPHABET].reverse();
  if (mode === 'shuffled') {
    return generateSequence('shuffled', {
      seed: `${dayKey}:${matchId}:bo7r${roundNumber}`,
      runs: 1,
    });
  }
  if (mode === 'every-other') return ALPHABET.filter((_, i) => i % 2 === 0);
  if (mode === 'double-vowels') {
    const out: string[] = [];
    for (const ch of ALPHABET) {
      out.push(ch);
      if (VOWELS.has(ch)) out.push(ch);
    }
    return out;
  }
  if (mode === 'alphabet-sandwich') {
    const out: string[] = [];
    for (let i = 0; i < 13; i++) {
      out.push(ALPHABET[i]!);
      out.push(ALPHABET[25 - i]!);
    }
    return out;
  }
  return [...ALPHABET.slice(0, 13), ...ALPHABET.slice(13).reverse()];
}

export function getDailyDuelRoundInfo(
  dayKey: string,
  kind: DuelDailyKind,
  matchId: string,
  roundNumber: number
): { sequence: string[]; sequenceMode: SequenceMode; ruleLabel: string } {
  if (kind === 'bo7-mixed') {
    const idx = Math.max(0, roundNumber - 1) % BO7_ROUND_MODES.length;
    const mode = BO7_ROUND_MODES[idx] ?? 'classic';
    const seqMode: SequenceMode =
      mode === 'reverse' ? 'reverse' : mode === 'shuffled' ? 'shuffled' : 'classic';
    return {
      sequence: generateBo7ModeSequence(mode, dayKey, matchId, roundNumber),
      sequenceMode: seqMode,
      ruleLabel: BO7_ROUND_LABELS[mode],
    };
  }
  if (kind === 'random-letters') {
    return {
      sequence: generateSequence('shuffled', {
        seed: `${dayKey}:${matchId}:${roundNumber}`,
        runs: 1,
      }),
      sequenceMode: 'shuffled',
      ruleLabel: 'Random Shuffle',
    };
  }
  if (kind === 'relay') {
    return {
      sequence: [...ALPHABET, ...[...ALPHABET].reverse()],
      sequenceMode: 'classic',
      ruleLabel: 'Relay 52',
    };
  }
  if (kind === 'double-atoz') {
    return {
      sequence: generateSequence('classic', { runs: 2 }),
      sequenceMode: 'classic',
      ruleLabel: 'Double A→Z',
    };
  }
  if (kind === 'reverse') {
    return {
      sequence: generateSequence('reverse', { runs: 1 }),
      sequenceMode: 'reverse',
      ruleLabel: 'Reverse Z→A',
    };
  }
  return {
    sequence: generateSequence('classic', { runs: 1 }),
    sequenceMode: 'classic',
    ruleLabel: 'Classic A→Z',
  };
}

export function getDailySoloSequence(dayKey: string, kind: SoloDailyKind): string[] {
  if (kind === 'random-letters' || kind === 'memory-flash') {
    return generateSequence('shuffled', { seed: `${dayKey}:solo-${kind}`, runs: 1 });
  }
  if (kind === 'reverse') {
    return generateSequence('reverse', { runs: 1 });
  }
  if (kind === 'every-other') {
    return ALPHABET.filter((_, idx) => idx % 2 === 0);
  }
  if (kind === 'skip-two') {
    return ALPHABET.filter((_, idx) => idx % 3 === 0);
  }
  if (kind === 'alphabet-sandwich') {
    const out: string[] = [];
    for (let i = 0; i < 13; i++) {
      out.push(ALPHABET[i]!);
      out.push(ALPHABET[25 - i]!);
    }
    return out;
  }
  if (kind === 'double-vowels') {
    const out: string[] = [];
    for (const ch of ALPHABET) {
      out.push(ch);
      if (VOWELS.has(ch)) out.push(ch);
    }
    return out;
  }
  if (kind === 'speed-ladder') {
    return [...ALPHABET.slice(0, 13), ...ALPHABET];
  }
  if (kind === 'triple-run') {
    return generateSequence('classic', { runs: 3 });
  }
  if (kind === 'countdown-sprint') {
    return generateSequence('classic', { runs: 10 });
  }
  return generateSequence('classic', { runs: 1 });
}

export function getDailyDuelRoundSequence(
  dayKey: string,
  kind: DuelDailyKind,
  matchId: string,
  roundNumber: number
): string[] {
  return getDailyDuelRoundInfo(dayKey, kind, matchId, roundNumber).sequence;
}

export const SEQUENCE_LABELS: Record<SequenceMode, string> = {
  classic: 'Classic A→Z',
  reverse: 'Reverse Z→A',
  shuffled: 'Random Shuffle',
};
