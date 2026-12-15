import { describe, expect, it } from 'vitest';
import { DAILY_BOSSES, pickBossForDay } from '../src/shared/bosses';
import { getQwertyRowsForDisplay } from '../src/shared/qwertyLayout';
import {
  TWIST_CATALOG,
  buildTwistBossGhost,
  computeTwistBossTargetMs,
  didBeatDailyBoss,
  evaluateTwistKeyLog,
  getTwistForDay,
  getTwistSequence,
  getTwistSpecById,
  isTwistDesktopKeyboardDisabled,
} from '../src/shared/twists';
import type { KeyLogEntry } from '../src/shared/types';

function addDays(baseIso: string, deltaDays: number): string {
  const dt = new Date(`${baseIso}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

describe('Daily Twist & Boss mechanics', () => {
  it('generates exact sequences for Reverse, Skip, and Vowel-free', () => {
    const rev = getTwistSequence('reverse');
    expect(rev).toHaveLength(26);
    expect(rev[0]).toBe('Z');
    expect(rev[25]).toBe('A');

    const skip = getTwistSequence('skip');
    expect(skip).toEqual(['A', 'C', 'E', 'G', 'I', 'K', 'M', 'O', 'Q', 'S', 'U', 'W', 'Y']);

    const noVowels = getTwistSequence('vowel-free');
    expect(noVowels).toHaveLength(21);
    for (const vowel of ['A', 'E', 'I', 'O', 'U']) {
      expect(noVowels).not.toContain(vowel);
    }
    expect(noVowels[0]).toBe('B');
    expect(noVowels[20]).toBe('Z');
  });

  it('evaluates Twist keyLogs cleanly for suddenDeath flag and standard forgiving Twist modes', () => {
    const seq = getTwistSequence('reverse');
    const keyLog: KeyLogEntry[] = [];
    for (let i = 0; i < 12; i++) {
      keyLog.push([i, (i + 1) * 140, true]);
    }
    // Wrong key while expecting index 12 ('N' in reverse Z->A)
    keyLog.push([12, 1850, false]);

    const res = evaluateTwistKeyLog({ twist: { suddenDeath: true }, sequence: seq, keyLog });
    expect(res.suddenDeathDied).toBe(true);
    expect(res.deadAtLetter).toBe(seq[12]);
    expect(res.reachedIndex).toBe(12);

    // Standard Twist mode continues cleanly after a miss
    const reverseTwist = getTwistSpecById('reverse');
    const resNonSd = evaluateTwistKeyLog({
      twist: reverseTwist,
      sequence: getTwistSequence('reverse'),
      keyLog: [
        [0, 140, true],
        [1, 300, false],
        [1, 600, true],
      ],
    });
    expect(resNonSd.suddenDeathDied).toBe(false);
    expect(resNonSd.deadAtLetter).toBeNull();
    expect(resNonSd.reachedIndex).toBe(2);
  });

  it('disables desktop physical keyboard strictly on Mirror Twist while keeping the other 9 Twists keyboard-friendly', () => {
    expect(isTwistDesktopKeyboardDisabled(getTwistSpecById('mirror'))).toBe(true);
    expect(isTwistDesktopKeyboardDisabled(getTwistSpecById('first-half'))).toBe(false);
    expect(isTwistDesktopKeyboardDisabled(getTwistSpecById('reverse'))).toBe(false);
    expect(isTwistDesktopKeyboardDisabled(getTwistSpecById('skip'))).toBe(false);
    expect(isTwistDesktopKeyboardDisabled(getTwistSpecById('skip-two'))).toBe(false);
    expect(isTwistDesktopKeyboardDisabled(getTwistSpecById('vowel-free'))).toBe(false);
    expect(isTwistDesktopKeyboardDisabled(getTwistSpecById('alphabet-sandwich'))).toBe(false);
  });

  it('reverses each QWERTY row horizontally when mirrored is enabled', () => {
    const normal = getQwertyRowsForDisplay(false);
    const mirrored = getQwertyRowsForDisplay(true);

    expect(normal[0]).toEqual(['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P']);
    expect(mirrored[0]).toEqual(['P', 'O', 'I', 'U', 'Y', 'T', 'R', 'E', 'W', 'Q']);
    expect(mirrored[1]).toEqual(['L', 'K', 'J', 'H', 'G', 'F', 'D', 'S', 'A']);
    expect(mirrored[2]).toEqual(['M', 'N', 'B', 'V', 'C', 'X', 'Z']);
  });

  it('never repeats the same Twist on consecutive UTC days across 400 days', () => {
    const seenIds = new Set<string>();
    let prevId: string | null = null;
    for (let d = 0; d < 400; d++) {
      const dayKey = addDays('2026-01-01', d);
      const twist = getTwistForDay(dayKey);
      seenIds.add(twist.id);
      if (prevId !== null) {
        expect(twist.id).not.toBe(prevId);
      }
      prevId = twist.id;
    }
    expect(seenIds.size).toBe(TWIST_CATALOG.length);
  });

  it('tunes Boss difficulty from real runs once >= 3 runs exist and checks beatBoss logic cleanly', () => {
    const twist = getTwistSpecById('reverse');
    expect(computeTwistBossTargetMs(twist, [])).toBe(twist.defaultBossMs);
    expect(computeTwistBossTargetMs(twist, [5500, 6200])).toBe(twist.defaultBossMs);

    const tuned = computeTwistBossTargetMs(twist, [5200, 5600, 6000, 7400, 8100]);
    expect(tuned).toBeGreaterThanOrEqual(Math.round(twist.defaultBossMs * 0.55));
    expect(tuned).toBeLessThanOrEqual(Math.round(twist.defaultBossMs * 1.15));

    expect(
      didBeatDailyBoss({ completed: true, passed: true, timeMs: 6500, bossTargetMs: 6900 })
    ).toBe(true);
    expect(
      didBeatDailyBoss({ completed: true, passed: true, timeMs: 7100, bossTargetMs: 6900 })
    ).toBe(false);
    expect(
      didBeatDailyBoss({ completed: false, passed: false, timeMs: null, bossTargetMs: 6900 })
    ).toBe(false);

    expect(DAILY_BOSSES.length).toBeGreaterThanOrEqual(5);
    const boss = pickBossForDay('2026-11-30');
    const ghost = buildTwistBossGhost({
      dayKey: '2026-11-30',
      twist,
      boss,
      targetMs: 6900,
    });
    expect(ghost.offsetsMs).toHaveLength(26);
    expect(ghost.totalMs).toBe(6900);
    for (let i = 1; i < ghost.offsetsMs.length; i++) {
      expect(ghost.offsetsMs[i]!).toBeGreaterThan(ghost.offsetsMs[i - 1]!);
    }
  });
});
