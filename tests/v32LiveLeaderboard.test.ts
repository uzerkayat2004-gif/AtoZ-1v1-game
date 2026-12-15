import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getDuelChallengeByRuleId } from '../src/shared/calendar';
import { getRuleById } from '../src/shared/rules';
import { describeValidationRejection, validateKeyLog } from '../src/shared/validation';
import type { KeyLogEntry } from '../src/shared/types';

describe('v0.0.32+ Typo Tax stun validation, Bo7 Mixed, & live board refresh', () => {
  it('allows ~6s Typo Tax runs with fast (<250ms) typo recovery when mistakeStunMs=0 while still enforcing 250ms stun on normal modes', () => {
    const keyLog: KeyLogEntry[] = [];
    let t = 200;
    for (let i = 0; i < 26; i++) {
      if (i === 10) {
        keyLog.push([10, t, false]);
        t += 80;
      }
      keyLog.push([i, t, true]);
      t += 220;
    }
    const totalMs = keyLog[keyLog.length - 1]![1];
    expect(totalMs).toBeGreaterThan(5000);
    expect(totalMs).toBeLessThan(6500);

    const typoTaxRes = validateKeyLog({
      keyLog,
      expectedLength: 26,
      startedAtMs: 1_000_000,
      serverNowMs: 1_000_000 + totalMs + 100,
      falseStarted: false,
      mistakeStunMs: 0,
    });
    expect(typoTaxRes.valid).toBe(true);
    if (typoTaxRes.valid) {
      expect(typoTaxRes.flaggedUnverified).toBe(false);
      expect(typoTaxRes.mistakesInLog).toBe(1);
    }

    const standardRes = validateKeyLog({
      keyLog,
      expectedLength: 26,
      startedAtMs: 1_000_000,
      serverNowMs: 1_000_000 + totalMs + 100,
      falseStarted: false,
    });
    expect(standardRes).toEqual({ valid: false, reason: 'missing-stun-delay' });
    expect(describeValidationRejection('missing-stun-delay')).toContain('stun cooldown');
    expect(describeValidationRejection('too-fast')).toContain('1.5s');
  });

  it('keeps duel:half-blitz as changesTyping=false so it stays Best of 3', () => {
    const halfBlitzRule = getRuleById('duel:half-blitz');
    expect(halfBlitzRule).toBeDefined();
    expect(halfBlitzRule!.changesTyping).toBe(false);
    expect(halfBlitzRule!.seriesFormat).toBe(3);

    const duelSpec = getDuelChallengeByRuleId('duel:half-blitz');
    expect(duelSpec.seriesFormat).toBe(3);
  });

  it('verifies in-game client refreshes live on submit, visibilitychange, focus, and 30s timer', () => {
    const gameSrc = readFileSync(resolve(__dirname, '..', 'src', 'client', 'game.tsx'), 'utf8');
    expect(gameSrc).toContain('data.updatedBoard');
    expect(gameSrc).toContain("document.addEventListener('visibilitychange'");
    expect(gameSrc).toContain("window.addEventListener('focus'");
    expect(gameSrc).toContain('30_000');
  });
});
