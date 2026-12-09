import { describe, expect, it } from 'vitest';
import type { KeyLogEntry } from '../src/shared/types';
import { validateKeyLog } from '../src/shared/validation';

function buildCleanLog(length = 26, stepMs = 150, startMs = 100): KeyLogEntry[] {
  return Array.from({ length }, (_, idx) => [idx, startMs + idx * stepMs, true] as const);
}

describe('Anti-cheat keyLog validation', () => {
  it('accepts a valid 26-letter keyLog and computes server time strictly from log', () => {
    const keyLog = buildCleanLog(26, 160, 120); // final ts = 120 + 25*160 = 4120
    const res = validateKeyLog({
      keyLog,
      expectedLength: 26,
      startedAtMs: 10000,
      serverNowMs: 14120,
      falseStarted: false,
    });

    expect(res.valid).toBe(true);
    if (!res.valid) throw new Error('expected valid');
    expect(res.completed).toBe(true);
    expect(res.timeMs).toBe(4120);
    expect(res.flaggedUnverified).toBe(false);
    expect(res.accuracyPct).toBe(100);
  });

  it('rejects any gap between consecutive correct keys under 25ms', () => {
    const keyLog = buildCleanLog(26, 150, 100);
    keyLog[10] = [10, 100 + 9 * 150 + 20, true]; // 20ms gap
    const res = validateKeyLog({
      keyLog,
      expectedLength: 26,
      startedAtMs: 10000,
      serverNowMs: 20000,
      falseStarted: false,
    });

    expect(res).toEqual({ valid: false, reason: 'impossible-key-gap' });
  });

  it('rejects 26-letter times faster than 1500ms', () => {
    const keyLog = buildCleanLog(26, 40, 50); // final ts = 1050ms, all gaps 40ms >= 25ms
    const res = validateKeyLog({
      keyLog,
      expectedLength: 26,
      startedAtMs: 10000,
      serverNowMs: 15000,
      falseStarted: false,
    });

    expect(res).toEqual({ valid: false, reason: 'too-fast' });
  });

  it('accepts 1500..2599ms equivalent runs but flags them as unverified', () => {
    const keyLog = buildCleanLog(26, 80, 100); // final ts = 2100ms
    const res = validateKeyLog({
      keyLog,
      expectedLength: 26,
      startedAtMs: 10000,
      serverNowMs: 12200,
      falseStarted: false,
    });

    expect(res.valid).toBe(true);
    if (!res.valid) throw new Error('expected valid');
    expect(res.timeMs).toBe(2100);
    expect(res.flaggedUnverified).toBe(true);
  });

  it('rejects out-of-order letters and duplicate hits', () => {
    const keyLog = buildCleanLog(26, 150, 100);
    keyLog[4] = [5, 700, true];
    keyLog[5] = [4, 850, true];
    const res = validateKeyLog({
      keyLog,
      expectedLength: 26,
      startedAtMs: 10000,
      serverNowMs: 15000,
      falseStarted: false,
    });

    expect(res).toEqual({ valid: false, reason: 'wrong-letter-order' });
  });

  it('rejects mistake without 250ms stun delay and accepts valid stun delay', () => {
    const base = buildCleanLog(26, 150, 100);
    const badStunLog: KeyLogEntry[] = [
      base[0]!,
      [1, 200, false],
      [1, 300, true], // only 100ms after miss!
      ...base.slice(2).map(([, , ok], idx) => [idx + 2, 450 + idx * 150, ok] as const),
    ];
    const badRes = validateKeyLog({
      keyLog: badStunLog,
      expectedLength: 26,
      startedAtMs: 10000,
      serverNowMs: 20000,
      falseStarted: false,
    });
    expect(badRes).toEqual({ valid: false, reason: 'missing-stun-delay' });

    const goodStunLog: KeyLogEntry[] = [
      base[0]!,
      [1, 200, false],
      [1, 455, true], // 255ms after miss >= 250ms
      ...base.slice(2).map(([, , ok], idx) => [idx + 2, 600 + idx * 150, ok] as const),
    ];
    const goodRes = validateKeyLog({
      keyLog: goodStunLog,
      expectedLength: 26,
      startedAtMs: 10000,
      serverNowMs: 20000,
      falseStarted: false,
    });
    expect(goodRes.valid).toBe(true);
  });

  it('rejects wall-clock speedup exceeding 300ms tolerance', () => {
    const keyLog = buildCleanLog(26, 200, 100); // 5100ms
    const res = validateKeyLog({
      keyLog,
      expectedLength: 26,
      startedAtMs: 10000,
      serverNowMs: 14500, // only 4500ms real wall time vs 5100ms reported (-300ms tol = 4800ms)
      falseStarted: false,
    });

    expect(res).toEqual({ valid: false, reason: 'wall-clock-mismatch' });
  });
});
