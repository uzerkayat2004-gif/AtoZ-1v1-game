import { ANTI_CHEAT_CONFIG } from './config';
import type { KeyLogEntry } from './types';

export const MISTAKE_STUN_MS = ANTI_CHEAT_CONFIG.mistakeStunMs;
export const FALSE_START_STUN_MS = ANTI_CHEAT_CONFIG.falseStartStunMs;

export type RoundPhase = 'ready' | 'countdown' | 'racing' | 'finished';

export type TypingState = {
  sequence: string[];
  phase: RoundPhase;
  cursor: number;
  mistakes: number;
  falseStarted: boolean;
  stunnedUntilMs: number;
  startTimeMs: number | null;
  finishTimeMs: number | null;
  keyTimestampsMs: number[];
  keyLog: KeyLogEntry[];
};

export type KeyEventOutcome =
  | { type: 'ignored' }
  | { type: 'false-start'; state: TypingState }
  | { type: 'stunned-locked'; remainingMs: number }
  | { type: 'hit'; state: TypingState; completed: boolean; elapsedMs: number }
  | { type: 'miss'; state: TypingState; pressedKey: string; expectedKey: string };

export function createTypingState(
  sequence: string[],
  phase: RoundPhase = 'countdown'
): TypingState {
  return {
    sequence,
    phase,
    cursor: 0,
    mistakes: 0,
    falseStarted: false,
    stunnedUntilMs: 0,
    startTimeMs: null,
    finishTimeMs: null,
    keyTimestampsMs: [],
    keyLog: [],
  };
}

export function beginRace(state: TypingState, nowMs: number): TypingState {
  return {
    ...state,
    phase: 'racing',
    startTimeMs: nowMs,
    stunnedUntilMs: 0,
  };
}

export function extractLetter(rawKey: string): string | null {
  if (rawKey.length !== 1) return null;
  const upper = rawKey.toUpperCase();
  if (upper >= 'A' && upper <= 'Z') {
    return upper;
  }
  return null;
}

/**
 * Extracts A-Z from a KeyboardEvent, preserving alternate keyboard layouts via `e.key`
 * and falling back to `e.code` only when mobile/IME keyboards report `e.key === 'Unidentified'`.
 */
export function extractKeyboardEventLetter(e: {
  key: string;
  code?: string | undefined;
}): string | null {
  const direct = extractLetter(e.key);
  if (direct) return direct;
  if (e.key === 'Unidentified' && typeof e.code === 'string') {
    const match = /^Key([A-Z])$/.exec(e.code);
    if (match?.[1]) return match[1];
  }
  return null;
}

function nextMonotonicElapsed(
  startTimeMs: number | null,
  nowMs: number,
  keyLog: readonly KeyLogEntry[],
  minFloorMs: number
): number {
  const lastEntry = keyLog[keyLog.length - 1];
  const prevElapsed = lastEntry ? lastEntry[1] : 0;
  const rawElapsed = startTimeMs !== null ? Math.round(nowMs - startTimeMs) : 0;
  return Math.max(prevElapsed + 1, minFloorMs, rawElapsed);
}

export function processTypingKey(
  state: TypingState,
  rawKey: string,
  nowMs: number,
  options?: {
    mistakeStunMs?: number | undefined;
  }
): KeyEventOutcome {
  const letter = extractLetter(rawKey);
  if (!letter) return { type: 'ignored' };

  if (state.phase === 'ready' || state.phase === 'countdown' || state.phase === 'finished') {
    return { type: 'ignored' };
  }

  if (nowMs < state.stunnedUntilMs) {
    return {
      type: 'stunned-locked',
      remainingMs: Math.ceil(state.stunnedUntilMs - nowMs),
    };
  }

  const expectedKey = state.sequence[state.cursor];
  if (!expectedKey) {
    return { type: 'ignored' };
  }

  const mistakeStunMs = options?.mistakeStunMs ?? MISTAKE_STUN_MS;
  const lastEntry = state.keyLog[state.keyLog.length - 1];
  const postStunFloorMs =
    lastEntry && !lastEntry[2] && mistakeStunMs > 0 ? lastEntry[1] + mistakeStunMs : 0;
  const minFloorMs = Math.max(
    state.keyLog.length === 0 && state.falseStarted ? FALSE_START_STUN_MS : 1,
    postStunFloorMs
  );
  const elapsedMs = nextMonotonicElapsed(state.startTimeMs, nowMs, state.keyLog, minFloorMs);

  if (letter === expectedKey) {
    const nextCursor = state.cursor + 1;
    const completed = nextCursor >= state.sequence.length;
    const hitEntry: KeyLogEntry = [state.cursor, elapsedMs, true];

    return {
      type: 'hit',
      completed,
      elapsedMs,
      state: {
        ...state,
        cursor: nextCursor,
        phase: completed ? 'finished' : 'racing',
        finishTimeMs: completed ? nowMs : null,
        stunnedUntilMs: 0,
        keyTimestampsMs: [...state.keyTimestampsMs, elapsedMs],
        keyLog: [...state.keyLog, hitEntry],
      },
    };
  }

  const missEntry: KeyLogEntry = [state.cursor, elapsedMs, false];
  const stunAnchorMs = Math.max(
    nowMs,
    state.startTimeMs !== null ? state.startTimeMs + elapsedMs : nowMs
  );
  return {
    type: 'miss',
    pressedKey: letter,
    expectedKey,
    state: {
      ...state,
      mistakes: state.mistakes + 1,
      stunnedUntilMs: mistakeStunMs > 0 ? stunAnchorMs + mistakeStunMs : 0,
      keyLog: [...state.keyLog, missEntry],
    },
  };
}

export function computeAccuracy(hits: number, mistakes: number): number {
  const total = hits + mistakes;
  if (total <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round((hits / total) * 1000) / 10));
}

export function formatMs(ms: number): string {
  const safe = Math.max(0, ms);
  return `${(safe / 1000).toFixed(3)}s`;
}

export function formatLimitSeconds(ms: number): string {
  const safe = Math.max(0, ms);
  const secs = safe / 1000;
  const rounded = Math.round(secs);
  if (Math.abs(secs - rounded) < 1e-6) {
    return `${rounded}s`;
  }
  return `${Number(secs.toFixed(1))}s`;
}
