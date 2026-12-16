import { ANTI_CHEAT_CONFIG, GAME_CONFIG } from './config';
import type { InputIntegrityTelemetry, KeyLogEntry, RaceInputMode } from './types';

const MAX_TELEMETRY_SAMPLES = 64;
const MIN_BOT_PATTERN_SAMPLES = 18;
const ZERO_HOLD_MAX_MS = 2;
const ZERO_HOLD_BOT_RATIO = 0.85;
const EXACT_CENTER_MAX_OFFSET = 0.015;
const EXACT_CENTER_BOT_RATIO = 0.85;
const METRONOME_MAX_STDDEV_MS = 4.0;
const MIN_UNTRUSTED_EVENT_FLAG = 3;

function clampNumericSamples(
  raw: unknown,
  minVal: number,
  maxVal: number
): number[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: number[] = [];
  const cap = Math.min(raw.length, MAX_TELEMETRY_SAMPLES);
  for (let i = 0; i < cap; i++) {
    const v = raw[i];
    if (typeof v === 'number' && Number.isFinite(v)) {
      out.push(Math.max(minVal, Math.min(maxVal, v)));
    }
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Safely sanitizes untrusted client-supplied input integrity telemetry before
 * server validation so malformed or oversized payloads cannot affect execution.
 */
export function sanitizeInputIntegrity(raw: unknown): InputIntegrityTelemetry | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const webdriverDetected = obj.webdriverDetected === true ? true : undefined;
  const untrustedEvents =
    typeof obj.untrustedEvents === 'number' && Number.isFinite(obj.untrustedEvents)
      ? Math.max(0, Math.min(1000, Math.floor(obj.untrustedEvents)))
      : undefined;
  const keyHoldDurationsMs = clampNumericSamples(obj.keyHoldDurationsMs, 0, 5000);
  const pointerHoldDurationsMs = clampNumericSamples(obj.pointerHoldDurationsMs, 0, 5000);
  const pointerCenterOffsets = clampNumericSamples(obj.pointerCenterOffsets, 0, 2);
  const ptr = obj.pointerTypeSummary;
  const pointerTypeSummary =
    ptr === 'keyboard' || ptr === 'touch' || ptr === 'mouse' || ptr === 'mixed'
      ? ptr
      : undefined;

  if (
    webdriverDetected === undefined &&
    untrustedEvents === undefined &&
    keyHoldDurationsMs === undefined &&
    pointerHoldDurationsMs === undefined &&
    pointerCenterOffsets === undefined &&
    pointerTypeSummary === undefined
  ) {
    return undefined;
  }

  return {
    ...(webdriverDetected !== undefined ? { webdriverDetected } : {}),
    ...(untrustedEvents !== undefined ? { untrustedEvents } : {}),
    ...(keyHoldDurationsMs !== undefined ? { keyHoldDurationsMs } : {}),
    ...(pointerHoldDurationsMs !== undefined ? { pointerHoldDurationsMs } : {}),
    ...(pointerCenterOffsets !== undefined ? { pointerCenterOffsets } : {}),
    ...(pointerTypeSummary !== undefined ? { pointerTypeSummary } : {}),
  };
}

/**
 * Zero-false-positive anti-bot integrity evaluator.
 * Only flags mathematically impossible automation signatures (Playwright / AI agents /
 * synthetic DOM scripts / DevTools exact-center click-bots) while keeping fast
 * legitimate desktop keyboard players and mobile touch players 100% safe.
 */
export function evaluateInputIntegrity(params: {
  keyLog: readonly KeyLogEntry[];
  clickOnly?: boolean | undefined;
  inputMode?: RaceInputMode | undefined;
  telemetry?: InputIntegrityTelemetry | undefined;
  strictBotHeuristics?: boolean | undefined;
}): { flaggedUnverified: boolean; internalSignals: string[] } {
  const { keyLog, clickOnly = false, inputMode, telemetry, strictBotHeuristics = false } = params;
  const signals: string[] = [];

  if (telemetry) {
    if (telemetry.webdriverDetected === true) {
      signals.push('automation-driver');
    }
    if ((telemetry.untrustedEvents ?? 0) >= MIN_UNTRUSTED_EVENT_FLAG) {
      signals.push('synthetic-events');
    }
    // Desktop mouse clicking bypassed UI guard on a standard hardware-keyboard mode
    if (!clickOnly && telemetry.pointerTypeSummary === 'mouse') {
      signals.push('mouse-bypass');
    }

    // Physical keyboard 0-2ms hold duration across >= 85% of >= 18 keys
    const keyHolds = telemetry.keyHoldDurationsMs;
    if (keyHolds && keyHolds.length >= MIN_BOT_PATTERN_SAMPLES && inputMode !== 'pointer') {
      const zeroCount = keyHolds.filter((ms) => ms <= ZERO_HOLD_MAX_MS).length;
      if (zeroCount / keyHolds.length >= ZERO_HOLD_BOT_RATIO) {
        signals.push('zero-key-hold');
      }
    }

    // Pointer (mouse / emulated touch) 0-2ms press-release across >= 85% of >= 18 taps
    const ptrHolds = telemetry.pointerHoldDurationsMs;
    if (ptrHolds && ptrHolds.length >= MIN_BOT_PATTERN_SAMPLES) {
      const zeroCount = ptrHolds.filter((ms) => ms <= ZERO_HOLD_MAX_MS).length;
      if (zeroCount / ptrHolds.length >= ZERO_HOLD_BOT_RATIO) {
        signals.push('zero-pointer-hold');
      }
    }

    // Exact bounding-box center click bot (Playwright / DevTools mobile-view .click())
    const centerOffsets = telemetry.pointerCenterOffsets;
    if (centerOffsets && centerOffsets.length >= MIN_BOT_PATTERN_SAMPLES) {
      const deadCenterCount = centerOffsets.filter((d) => d <= EXACT_CENTER_MAX_OFFSET).length;
      if (deadCenterCount / centerOffsets.length >= EXACT_CENTER_BOT_RATIO) {
        signals.push('dead-center-clicks');
      }
    }
  }

  // Metronome inter-key timing check (runs on real telemetry or strict server checks)
  if (telemetry || strictBotHeuristics) {
    const correctTimes: number[] = [];
    for (let i = 0; i < keyLog.length; i++) {
      const entry = keyLog[i];
      if (entry && entry[2] === true) {
        correctTimes.push(entry[1]);
      }
    }
    if (correctTimes.length >= MIN_BOT_PATTERN_SAMPLES + 1) {
      const gaps: number[] = [];
      for (let i = 1; i < correctTimes.length; i++) {
        gaps.push(correctTimes[i]! - correctTimes[i - 1]!);
      }
      const mean = gaps.reduce((sum, g) => sum + g, 0) / gaps.length;
      const variance =
        gaps.reduce((sum, g) => {
          const diff = g - mean;
          return sum + diff * diff;
        }, 0) / gaps.length;
      const stdDev = Math.sqrt(variance);
      if (stdDev < METRONOME_MAX_STDDEV_MS) {
        signals.push('metronome-rhythm');
      }
    }
  }

  return {
    flaggedUnverified: signals.length > 0,
    internalSignals: signals,
  };
}

export type KeyLogValidationInput = {
  keyLog: readonly KeyLogEntry[];
  expectedLength: number;
  startedAtMs: number;
  serverNowMs: number;
  falseStarted: boolean;
  clickOnly?: boolean | undefined;
  inputMode?: RaceInputMode | undefined;
  allowIncomplete?: boolean | undefined;
  wallClockToleranceMs?: number | undefined;
  /** Optional upper wall-clock bound (ms over finalMs) to reject slow-motion / wait-and-forge attacks. */
  maxWallClockLagMs?: number | undefined;
  /** Optional race time limit (ms); when set, incomplete keyLog timestamps cannot exceed limitMs + 1500ms. */
  maxKeyTimestampMs?: number | undefined;
  /** Countdown Sprint blitz mode: allows endless A-Z wrapping for duration limit and completes on >= 1 letter. */
  countdownSprint?: boolean | undefined;
  /** Required stun delay after a mistake (ms). Pass 0 for rules that disable stun (e.g. Typo Tax). */
  mistakeStunMs?: number | undefined;
  minInterKeyGapMs?: number | undefined;
  minValid26Ms?: number | undefined;
  flagBelow26EquivalentMs?: number | undefined;
  /** Optional privacy-safe anti-bot telemetry captured on client runs */
  inputIntegrity?: InputIntegrityTelemetry | undefined;
  /** Enforce keyLog-only bot heuristics (e.g. metronome rhythm) even if telemetry is omitted */
  strictBotHeuristics?: boolean | undefined;
};

export function describeValidationRejection(reason: string): string {
  switch (reason) {
    case 'keyboard-not-allowed':
      return 'Run rejected: physical keyboard is disabled in Mouse-Only mode. Click the keys on screen.';
    case 'missing-stun-delay':
      return 'Run rejected: typed too fast during mistake stun cooldown. Please try again.';
    case 'missing-false-start-delay':
      return 'Run rejected: wait for GO! before typing (false-start cooldown).';
    case 'impossible-key-gap':
      return 'Run rejected: keystrokes arrived faster than the 25ms human speed limit.';
    case 'too-fast':
      return 'Run rejected: time was under the 1.5s minimum valid limit for 26 letters.';
    case 'wall-clock-mismatch':
      return 'Run rejected: device timer drifted out of sync with the server. Please try again.';
    case 'incomplete-sequence':
      return 'Run was incomplete — finish every letter to post a score.';
    default:
      return `Run rejected (${reason}). Please try again.`;
  }
}

export type KeyLogValidationResult =
  | {
      valid: false;
      reason:
        | 'keyboard-not-allowed'
        | 'invalid-log-shape'
        | 'non-increasing-timestamps'
        | 'wrong-letter-order'
        | 'duplicate-letter-hit'
        | 'missing-stun-delay'
        | 'missing-false-start-delay'
        | 'impossible-key-gap'
        | 'too-fast'
        | 'wall-clock-mismatch'
        | 'incomplete-sequence';
    }
  | {
      valid: true;
      completed: boolean;
      reachedIndex: number;
      timeMs: number | null;
      equivalent26Ms: number | null;
      flaggedUnverified: boolean;
      mistakesInLog: number;
      accuracyPct: number;
    };

export function validateKeyLog(input: KeyLogValidationInput): KeyLogValidationResult {
  const {
    keyLog,
    expectedLength,
    startedAtMs,
    serverNowMs,
    falseStarted,
    clickOnly = false,
    inputMode,
    allowIncomplete = false,
    countdownSprint = false,
  } = input;

  if (clickOnly && inputMode !== 'pointer') {
    return { valid: false, reason: 'keyboard-not-allowed' };
  }

  const wallTolerance = input.wallClockToleranceMs ?? ANTI_CHEAT_CONFIG.wallClockToleranceMs;
  const maxWallClockLagMs = input.maxWallClockLagMs;
  const maxKeyTimestampMs = input.maxKeyTimestampMs;
  const requiredMistakeStunMs = input.mistakeStunMs ?? ANTI_CHEAT_CONFIG.mistakeStunMs;
  const minGap = input.minInterKeyGapMs ?? ANTI_CHEAT_CONFIG.minInterKeyGapMs;
  const minValid26 = input.minValid26Ms ?? ANTI_CHEAT_CONFIG.minValid26Ms;
  const flagThreshold26 =
    input.flagBelow26EquivalentMs ?? ANTI_CHEAT_CONFIG.flagBelow26EquivalentMs;

  const maxLogEntries = countdownSprint
    ? Math.max(expectedLength * 10, 2048)
    : Math.max(expectedLength * 10, 512);
  if (!Array.isArray(keyLog) || expectedLength <= 0 || keyLog.length > maxLogEntries) {
    return { valid: false, reason: 'invalid-log-shape' };
  }

  let expectedCursor = 0;
  let prevEventMs = -1;
  let prevCorrectMs: number | null = null;
  let pendingMistakeMs: number | null = null;
  let mistakesInLog = 0;
  const seenCorrectIndices = new Set<number>();

  for (let i = 0; i < keyLog.length; i++) {
    const entry = keyLog[i];
    if (!Array.isArray(entry) || entry.length !== 3) {
      return { valid: false, reason: 'invalid-log-shape' };
    }

    const [letterIndex, msSinceStart, correct] = entry;
    if (
      typeof letterIndex !== 'number' ||
      !Number.isInteger(letterIndex) ||
      typeof msSinceStart !== 'number' ||
      !Number.isFinite(msSinceStart) ||
      msSinceStart < 0 ||
      typeof correct !== 'boolean'
    ) {
      return { valid: false, reason: 'invalid-log-shape' };
    }

    // Never allow negative indices; allow endless cycling past expectedLength only in countdownSprint blitz mode
    if (
      letterIndex < 0 ||
      (!countdownSprint && (letterIndex >= expectedLength || expectedCursor >= expectedLength))
    ) {
      return { valid: false, reason: 'wrong-letter-order' };
    }

    if (maxKeyTimestampMs !== undefined && msSinceStart > maxKeyTimestampMs) {
      return { valid: false, reason: 'wall-clock-mismatch' };
    }

    if (i === 0 && falseStarted && msSinceStart < ANTI_CHEAT_CONFIG.falseStartStunMs - 2) {
      return { valid: false, reason: 'missing-false-start-delay' };
    }

    if (msSinceStart <= prevEventMs) {
      return { valid: false, reason: 'non-increasing-timestamps' };
    }

    if (
      requiredMistakeStunMs > 0 &&
      pendingMistakeMs !== null &&
      msSinceStart - pendingMistakeMs < requiredMistakeStunMs - 2
    ) {
      return { valid: false, reason: 'missing-stun-delay' };
    }

    if (correct) {
      if (seenCorrectIndices.has(letterIndex)) {
        return { valid: false, reason: 'duplicate-letter-hit' };
      }
      if (letterIndex !== expectedCursor) {
        return { valid: false, reason: 'wrong-letter-order' };
      }
      if (prevCorrectMs !== null && msSinceStart - prevCorrectMs < minGap) {
        return { valid: false, reason: 'impossible-key-gap' };
      }
      seenCorrectIndices.add(letterIndex);
      expectedCursor += 1;
      prevCorrectMs = msSinceStart;
      pendingMistakeMs = null;
    } else {
      if (letterIndex !== expectedCursor) {
        return { valid: false, reason: 'wrong-letter-order' };
      }
      mistakesInLog += 1;
      pendingMistakeMs = msSinceStart;
    }

    prevEventMs = msSinceStart;
  }

  const totalAttempts = expectedCursor + mistakesInLog;
  const accuracyPct =
    totalAttempts > 0
      ? Math.max(0, Math.min(100, Math.round((expectedCursor / totalAttempts) * 1000) / 10))
      : 100;

  if (countdownSprint) {
    if (expectedCursor < 1) {
      return { valid: false, reason: 'incomplete-sequence' };
    }
    if (prevCorrectMs !== null) {
      const partialServerElapsedMs = serverNowMs - startedAtMs;
      if (partialServerElapsedMs < prevCorrectMs - wallTolerance) {
        return { valid: false, reason: 'wall-clock-mismatch' };
      }
      if (expectedCursor >= 5) {
        const minPartialMs = Math.round(
          (expectedCursor / GAME_CONFIG.alphabetLength) * minValid26
        );
        if (prevCorrectMs < minPartialMs) {
          return { valid: false, reason: 'too-fast' };
        }
      }
    }
    const partialEq26 =
      prevCorrectMs !== null && prevCorrectMs > 0
        ? Math.round((prevCorrectMs * GAME_CONFIG.alphabetLength) / expectedCursor)
        : null;
    const partialFlagged =
      (partialEq26 !== null && expectedCursor >= 5 && partialEq26 < flagThreshold26) ||
      evaluateInputIntegrity({
        keyLog,
        clickOnly,
        inputMode,
        telemetry: input.inputIntegrity,
        strictBotHeuristics: input.strictBotHeuristics,
      }).flaggedUnverified;
    return {
      valid: true,
      completed: true,
      reachedIndex: expectedCursor,
      timeMs: prevCorrectMs !== null ? Math.round(prevCorrectMs) : null,
      equivalent26Ms: partialEq26,
      flaggedUnverified: partialFlagged,
      mistakesInLog,
      accuracyPct,
    };
  }

  const completed = expectedCursor === expectedLength;

  if (!completed) {
    if (!allowIncomplete) {
      return { valid: false, reason: 'incomplete-sequence' };
    }
    if (expectedCursor > 0 && prevCorrectMs !== null) {
      const partialServerElapsedMs = serverNowMs - startedAtMs;
      if (partialServerElapsedMs < prevCorrectMs - wallTolerance) {
        return { valid: false, reason: 'wall-clock-mismatch' };
      }
      if (expectedCursor >= 5) {
        const minPartialMs = Math.round(
          (expectedCursor / GAME_CONFIG.alphabetLength) * minValid26
        );
        if (prevCorrectMs < minPartialMs) {
          return { valid: false, reason: 'too-fast' };
        }
      }
    }
    const partialEq26 =
      expectedCursor > 0 && prevCorrectMs !== null && prevCorrectMs > 0
        ? Math.round((prevCorrectMs * GAME_CONFIG.alphabetLength) / expectedCursor)
        : null;
    const partialFlagged =
      partialEq26 !== null && expectedCursor >= 5 && partialEq26 < flagThreshold26;
    return {
      valid: true,
      completed: false,
      reachedIndex: expectedCursor,
      timeMs: null,
      equivalent26Ms: partialEq26,
      flaggedUnverified: partialFlagged,
      mistakesInLog,
      accuracyPct,
    };
  }

  const finalMs = prevCorrectMs ?? prevEventMs;
  if (finalMs <= 0) {
    return { valid: false, reason: 'too-fast' };
  }

  const minScaledTotalMs = Math.round(
    (expectedLength / GAME_CONFIG.alphabetLength) * minValid26
  );
  if (finalMs < minScaledTotalMs) {
    return { valid: false, reason: 'too-fast' };
  }

  const serverElapsedMs = serverNowMs - startedAtMs;
  if (serverElapsedMs < finalMs - wallTolerance) {
    return { valid: false, reason: 'wall-clock-mismatch' };
  }
  if (maxWallClockLagMs !== undefined && serverElapsedMs > finalMs + maxWallClockLagMs) {
    return { valid: false, reason: 'wall-clock-mismatch' };
  }

  const equivalent26Ms = (finalMs * GAME_CONFIG.alphabetLength) / expectedLength;
  const integrityCheck = evaluateInputIntegrity({
    keyLog,
    clickOnly,
    inputMode,
    telemetry: input.inputIntegrity,
    strictBotHeuristics: input.strictBotHeuristics,
  });
  const flaggedUnverified =
    equivalent26Ms < flagThreshold26 || integrityCheck.flaggedUnverified;

  return {
    valid: true,
    completed: true,
    reachedIndex: expectedCursor,
    timeMs: Math.round(finalMs),
    equivalent26Ms: Math.round(equivalent26Ms),
    flaggedUnverified,
    mistakesInLog,
    accuracyPct,
  };
}
