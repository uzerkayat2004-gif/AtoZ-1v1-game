import { describe, expect, it } from 'vitest';
import {
  formatUtcDayKeyFromDate,
  getDailyMetadata,
  getDuelChallengeForDay,
  getSoloChallengeForDay,
  parseDayKeyToUtcMs,
} from '../src/shared/calendar';
import { getCoreChallengeMechanic, requireRuleById } from '../src/shared/rules';
import { getTwistForDay } from '../src/shared/twists';

function addDays(dayKey: string, delta: number): string {
  return formatUtcDayKeyFromDate(new Date(parseDayKeyToUtcMs(dayKey) + delta * 86_400_000));
}

describe('Bug 5: Cross-mode daily challenge uniqueness across 365 days', () => {
  it('assigns distinct core challenge mechanics to Solo, Daily 1v1, and Daily Twist on every day for 365 consecutive days without 7-day same-mode repeats', () => {
    const soloHist: string[] = [];
    const duelHist: string[] = [];
    const twistHist: string[] = [];

    const seenSolo = new Set<string>();
    const seenDuel = new Set<string>();
    const seenTwist = new Set<string>();

    for (let i = 0; i < 365; i++) {
      const dayKey = addDays('2026-12-05', i);
      const solo = getSoloChallengeForDay(dayKey);
      const duel = getDuelChallengeForDay(dayKey);
      const twist = getTwistForDay(dayKey);
      const meta = getDailyMetadata(dayKey, i + 1);

      expect(meta.solo.ruleId).toBe(solo.ruleId);
      expect(meta.duel.ruleId).toBe(duel.ruleId);
      expect(meta.postTitle).toContain(solo.name);
      expect(meta.postTitle).toContain(duel.name);

      const soloMech = getCoreChallengeMechanic(requireRuleById(solo.ruleId));
      const duelMech = getCoreChallengeMechanic(requireRuleById(duel.ruleId));
      const twistMech = getCoreChallengeMechanic(requireRuleById(twist.ruleId));

      // No two daily modes may share the same core mechanic/sequence or plain classic A-Z on the same day
      expect(new Set([soloMech, duelMech, twistMech]).size, `Clash on ${dayKey}`).toBe(3);

      // Same-mode 7-day rolling window never repeats
      expect(soloHist.slice(-6), `Solo 7-day repeat on ${dayKey}`).not.toContain(solo.ruleId);
      expect(duelHist.slice(-6), `Duel 7-day repeat on ${dayKey}`).not.toContain(duel.ruleId);
      expect(twistHist.slice(-6), `Twist 7-day repeat on ${dayKey}`).not.toContain(twist.ruleId);

      soloHist.push(solo.ruleId);
      duelHist.push(duel.ruleId);
      twistHist.push(twist.ruleId);

      seenSolo.add(solo.ruleId);
      seenDuel.add(duel.ruleId);
      seenTwist.add(twist.ruleId);
    }

    expect(seenSolo.size).toBe(16);
    expect(seenDuel.size).toBe(10);
    expect(seenTwist.size).toBe(10);
  });

  it('never pairs Solo Reverse with Twist REVERSE or two plain Classic A-Z picks on any day from 2026-12-05 onward', () => {
    for (let i = 0; i < 365; i++) {
      const dayKey = addDays('2026-12-05', i);
      const solo = getSoloChallengeForDay(dayKey);
      const duel = getDuelChallengeForDay(dayKey);
      const twist = getTwistForDay(dayKey);
      const mechs = [
        getCoreChallengeMechanic(requireRuleById(solo.ruleId)),
        getCoreChallengeMechanic(requireRuleById(duel.ruleId)),
        getCoreChallengeMechanic(requireRuleById(twist.ruleId)),
      ];
      expect(new Set(mechs).size, `Mechanic collision on ${dayKey}`).toBe(3);
    }
  });
});
