import { describe, expect, it } from 'vitest';
import type { KeyLogEntry } from '../src/shared/types';
import { validateKeyLog } from '../src/shared/validation';
import { getDailyTrollPranks, validateTrollKeyLog } from '../src/shared/troll';
import {
  validateCustomChallengeDescription,
  validateCustomChallengeTitle,
} from '../src/shared/customChallenge';
import {
  containsUnsafeLinkOrMarkup,
  isSafeChallengeText,
  sanitizeUserVisibleText,
} from '../src/shared/communityChallenge';

function makeCleanLog(length = 26, stepMs = 150, startMs = 120): KeyLogEntry[] {
  return Array.from({ length }, (_, idx) => [idx, startMs + idx * stepMs, true] as const);
}

describe('AtoZ Pre-Submission Anti-Cheat & Input Safety', () => {
  it('rejects malicious keyLogs: extra letters past expectedLength (countdownSprint 1000ms), slow-mo clock, out-of-order, impossible gaps, and sub-1.5s floor', () => {
    const overflow260: KeyLogEntry[] = Array.from(
      { length: 260 },
      (_, i) => [i, (i + 1) * 25, true] as const
    );
    const resOverflow = validateKeyLog({
      keyLog: overflow260,
      expectedLength: 104,
      startedAtMs: 10_000,
      serverNowMs: 20_000,
      falseStarted: false,
      allowIncomplete: true,
    });
    expect(resOverflow).toEqual({ valid: false, reason: 'wrong-letter-order' });

    const overflow27 = makeCleanLog(27, 150, 120);
    expect(
      validateKeyLog({
        keyLog: overflow27,
        expectedLength: 26,
        startedAtMs: 10_000,
        serverNowMs: 20_000,
        falseStarted: false,
        allowIncomplete: true,
      })
    ).toEqual({ valid: false, reason: 'wrong-letter-order' });

    const slowMoLog = makeCleanLog(26, 135, 120);
    expect(
      validateKeyLog({
        keyLog: slowMoLog,
        expectedLength: 26,
        startedAtMs: 10_000,
        serverNowMs: 28_000,
        falseStarted: false,
        maxWallClockLagMs: 12_000,
      })
    ).toEqual({ valid: false, reason: 'wall-clock-mismatch' });

    const pranks = getDailyTrollPranks('2026-12-02');
    const trollSpam: KeyLogEntry[] = Array.from({ length: 27 }, () => [25, 0, true] as const);
    const trollSpamRes = validateTrollKeyLog({
      pranks,
      keyLog: trollSpam,
      startedAtMs: 10_000,
      serverNowMs: 10_000,
    });
    expect(trollSpamRes.valid).toBe(false);

    const trollFast: KeyLogEntry[] = Array.from(
      { length: 26 },
      (_, i) => [i, 50 + i * 45, true] as const
    );
    const trollFastRes = validateTrollKeyLog({
      pranks: [],
      keyLog: trollFast,
      startedAtMs: 10_000,
      serverNowMs: 15_000,
    });
    expect(trollFastRes.valid).toBe(false);
    expect(trollFastRes.reason).toBe('too-fast');

    const trollUnverified: KeyLogEntry[] = Array.from(
      { length: 26 },
      (_, i) => [i, 100 + i * 80, true] as const
    );
    const trollUnvRes = validateTrollKeyLog({
      pranks: [],
      keyLog: trollUnverified,
      startedAtMs: 10_000,
      serverNowMs: 12_500,
    });
    expect(trollUnvRes.valid).toBe(true);
    expect(trollUnvRes.flaggedUnverified).toBe(true);
  });

  it('blocks Markdown, URLs, HTML tags, and zero-width characters in titles & descriptions', () => {
    expect(containsUnsafeLinkOrMarkup('[click](https://evil.test)')).toBe(true);
    expect(containsUnsafeLinkOrMarkup('<script>alert(1)</script>')).toBe(true);
    expect(sanitizeUserVisibleText('hi\u200Bthere')).toBe('hithere');
    expect(isSafeChallengeText('Speedy Sprint')).toBe(true);
    expect(validateCustomChallengeTitle('https://evil.com').ok).toBe(false);
    expect(validateCustomChallengeDescription('<img src=x>').ok).toBe(false);
  });
});
