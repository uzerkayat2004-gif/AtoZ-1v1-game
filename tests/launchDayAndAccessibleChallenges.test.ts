import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getDailyMetadata, getDuelChallengeForDay, getSoloChallengeForDay } from '../src/shared/calendar';
import { CUSTOM_CHALLENGE_RULES } from '../src/shared/customChallenge';
import { DUEL_RULES, RULE_REGISTRY, SOLO_RULES, TWIST_RULES } from '../src/shared/rules';
import { PRANK_CATALOG, TROLL_CHAOS_VARIANTS, getDailyTrollVariant } from '../src/shared/troll';
import { getTwistForDay } from '../src/shared/twists';
import { resolveServerBoardRules } from '../server/src/d1Store';

describe('Launch Day (2026-12-15) & Accessible Challenge Roster Overhaul', () => {
  it('pins Launch Day 2026-12-15 to Classic A->Z Sprint (Solo), Tug of War (1v1), First Half Blitz (Twist), and Classic Chaos Run (Troll)', () => {
    const launchDay = '2026-12-15';
    const meta = getDailyMetadata(launchDay);
    const solo = getSoloChallengeForDay(launchDay);
    const duel = getDuelChallengeForDay(launchDay);
    const twist = getTwistForDay(launchDay);
    const trollVariant = getDailyTrollVariant(launchDay);

    expect(meta.solo.ruleId).toBe('solo:classic-sprint');
    expect(solo.kind).toBe('classic-sprint');
    expect(solo.name).toBe('Classic Sprint');
    expect(solo.letterCount).toBe(26);
    expect(solo.clickOnly).toBeUndefined();
    expect(solo.requireShift).toBeUndefined();

    expect(duel.ruleId).toBe('duel:tug-of-war');
    expect(duel.seriesFormat).toBe(3);
    expect(duel.clickOnly).toBeUndefined();

    expect(twist.ruleId).toBe('twist:first-half');
    expect(twist.letterCount).toBe(13);
    expect(twist.clickOnly).toBe(false);

    expect(trollVariant.id).toBe('gremlin-classic');
    expect(trollVariant.clickOnly).toBe(false);
  });

  it('removes frustrating gimmicks (Capitals Only, Memory Flash, Blind After 5, Blackout, Triple Run, Sudden Death, Bo7 Mixed, Musical Chairs) from all active rosters', () => {
    const removedRuleIds = [
      'solo:capitals-only',
      'solo:memory-flash',
      'solo:blind-after-5',
      'solo:triple-run',
      'solo:no-mistakes',
      'duel:mirror-duel',
      'duel:sudden-death',
      'duel:bo7-mixed',
      'twist:blackout',
      'twist:blind-5',
      'twist:sudden-death',
      'custom:blackout',
      'custom:sudden-death',
    ];
    const activeIds = new Set(RULE_REGISTRY.map((r) => r.ruleId));
    for (const badId of removedRuleIds) {
      expect(activeIds.has(badId), `${badId} should be removed`).toBe(false);
    }

    // All 16 Solo & 10 Daily 1v1 rules are 100% keyboard + touch friendly
    for (const rule of [...SOLO_RULES, ...DUEL_RULES]) {
      expect(rule.clickOnly, `${rule.ruleId} should not force clickOnly`).toBeFalsy();
      expect(rule.mirrored, `${rule.ruleId} should not force mirrored`).toBeFalsy();
      expect(rule.requireShift, `${rule.ruleId} should not require Shift`).toBeFalsy();
      expect(rule.memoryFlashMs, `${rule.ruleId} should not hide sequence`).toBeUndefined();
      expect(rule.blindAfterIndex, `${rule.ruleId} should not blind keys`).toBeUndefined();
      expect(rule.suddenDeath, `${rule.ruleId} should not insta-kill on typo`).toBeFalsy();
    }

    // Only 1 Twist (Mirror), 1 Custom (Mirror), and 2 Troll board variants use on-screen clickOnly
    expect(TWIST_RULES.filter((r) => r.clickOnly || r.mirrored).map((r) => r.ruleId)).toEqual(['twist:mirror']);
    expect(CUSTOM_CHALLENGE_RULES.filter((r) => r.clickOnly || r.mirrored).map((r) => r.id)).toEqual(['mirror']);
    expect(TROLL_CHAOS_VARIANTS.filter((v) => v.clickOnly).map((v) => v.id)).toEqual([
      'abcd-soup',
      'row-flip-board',
    ]);
    expect(TROLL_CHAOS_VARIANTS.some((v) => v.scrambleEveryTap || v.upsideDownTilt)).toBe(false);
    expect(PRANK_CATALOG.some((p) => p.kind === 'tap-scramble' || p.kind === 'tiny-text' || p.kind === 'blackout-blink')).toBe(false);
  });

  it('aligns server resolveServerBoardRules clickOnly with daily Troll variant across keyboard and on-screen board days', () => {
    const launchRules = resolveServerBoardRules('today-troll', '2026-12-15');
    expect(launchRules.clickOnly).toBe(false); // gremlin-classic allows keyboard

    // 2026-12-19 is index 4 (abcd-soup) -> enforces clickOnly on server
    const abcdDayRules = resolveServerBoardRules('today-troll', '2026-12-19');
    expect(getDailyTrollVariant('2026-12-19').id).toBe('abcd-soup');
    expect(abcdDayRules.clickOnly).toBe(true);
  });

  it('ships valid, non-empty normalized ElevenLabs MP3 files for all 13 new rule voiceovers', () => {
    const newFiles = [
      'explain_solo_first_half_sprint.mp3',
      'explain_solo_second_half_sprint.mp3',
      'explain_solo_consonant_cruise.mp3',
      'explain_solo_double_run.mp3',
      'explain_solo_half_reverse.mp3',
      'explain_duel_half_blitz.mp3',
      'explain_duel_every_other.mp3',
      'explain_duel_double_vowels.mp3',
      'explain_twist_first_half.mp3',
      'explain_twist_skip_two.mp3',
      'explain_twist_alphabet_sandwich.mp3',
      'explain_custom_first_half.mp3',
      'explain_custom_double_vowels.mp3',
    ];
    for (const file of newFiles) {
      const abs = path.resolve(process.cwd(), 'public', 'audio', 'voice', file);
      expect(fs.existsSync(abs), `Missing ${file}`).toBe(true);
      expect(fs.statSync(abs).size, `${file} too small`).toBeGreaterThan(20_000);
    }
  });
});
