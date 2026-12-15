import { describe, expect, it } from 'vitest';
import {
  BOT_PRESETS,
  generatePresetBotSchedule,
  generateSmartBotRoundSchedule,
} from '../src/shared/bots';
import {
  DAILY_RESET_UTC_HOUR,
  formatLocalAndUtcTime,
  formatUtcResetCountdown,
  getNextUtcResetMs,
} from '../src/shared/calendar';
import { buildBotRoundScheduleForCup, getCupBotDifficultyForRound } from '../src/shared/cup';
import { buildFeedPreviewGhosts } from '../src/shared/ghosts';
import { PAR_MS, getModeParMs } from '../src/shared/par';
import { TWIST_CATALOG, computeTwistBossTargetMs, getTwistSpecById } from '../src/shared/twists';
import type { SequenceMode } from '../src/shared/types';

describe('Fair mode pars across bots and bosses', () => {
  it('defines exact par targets for all modes and twists', () => {
    expect(PAR_MS.classic).toBe(11_000);
    expect(PAR_MS['first-half']).toBe(8_500);
    expect(PAR_MS.reverse).toBe(15_000);
    expect(PAR_MS.skip).toBe(9_000);
    expect(PAR_MS['skip-two']).toBe(8_500);
    expect(PAR_MS['vowel-free']).toBe(13_000);
    expect(PAR_MS['alphabet-sandwich']).toBe(18_000);
    expect(PAR_MS.mirror).toBe(32_000);

    expect(getTwistSpecById('first-half').defaultBossMs).toBe(8_500);
    expect(getTwistSpecById('reverse').defaultBossMs).toBe(15_000);
    expect(getTwistSpecById('skip').defaultBossMs).toBe(9_000);
    expect(getTwistSpecById('skip-two').defaultBossMs).toBe(8_500);
    expect(getTwistSpecById('vowel-free').defaultBossMs).toBe(13_000);
    expect(getTwistSpecById('alphabet-sandwich').defaultBossMs).toBe(18_000);
    expect(getTwistSpecById('mirror').defaultBossMs).toBe(32_000);
  });

  it('holds Twist boss at par until 5+ humans play, then uses 60th-percentile time clamped >= par', () => {
    const mirror = getTwistSpecById('mirror');
    // Fewer than 5 humans -> always stays at par (32s)
    expect(computeTwistBossTargetMs(mirror, [])).toBe(32_000);
    expect(computeTwistBossTargetMs(mirror, [29_750, 30_100, 33_000, 35_000])).toBe(32_000);

    // 5+ humans slower than par -> adopts 60th-percentile pace (~34s)
    expect(
      computeTwistBossTargetMs(mirror, [30_000, 34_000, 36_000, 38_500, 41_000])
    ).toBe(34_000);

    // Even if 5+ fast humans beat par, boss target is never faster than par
    for (const twist of TWIST_CATALOG) {
      const target = computeTwistBossTargetMs(twist, [4_000, 4_500, 5_000, 5_500, 6_000]);
      expect(target).toBeGreaterThanOrEqual(twist.defaultBossMs);
    }
  });

  it('never generates a bot target or schedule faster than par in Dojo, 1v1, Cup, or Solo preview', () => {
    const modes: SequenceMode[] = ['classic', 'reverse', 'shuffled'];

    for (const bot of BOT_PRESETS) {
      expect(bot.targetMs).toBeGreaterThanOrEqual(PAR_MS.classic);
      for (const mode of modes) {
        const par = getModeParMs({ sequenceMode: mode, letterCount: 26 });
        const sched = generatePresetBotSchedule(bot, mode, 26, `dojo-${bot.id}-${mode}`);
        expect(sched.totalMs).toBeGreaterThanOrEqual(par);
      }
    }

    // Even if Smart Bot is fed unrealistically fast human split averages, schedule stays >= par
    for (const mode of modes) {
      const par = getModeParMs({ sequenceMode: mode, letterCount: 26 });
      const sched = generateSmartBotRoundSchedule({
        roundNumber: 1,
        recentTimesMsPerLetter: [50, 60, 55, 45, 50],
        letterCount: 26,
        sequenceMode: mode,
        seed: `smart-fast-${mode}`,
      });
      expect(sched.totalMs).toBeGreaterThanOrEqual(par);
    }

    // Daily Cup bots across every round never dip below classic par
    const rounds = ['groups', 'r16', 'quarters', 'semis', 'final'] as const;
    for (const roundKind of rounds) {
      const cfg = getCupBotDifficultyForRound(roundKind, 3_600);
      expect(cfg.targetMs).toBeGreaterThanOrEqual(PAR_MS.classic);
      const sched = buildBotRoundScheduleForCup({
        roundKind,
        roundNumber: 1,
        bestHumanMsToday: 3_600,
        seed: `cup-${roundKind}`,
      });
      expect(sched.totalMs).toBeGreaterThanOrEqual(PAR_MS.classic);
    }

    // Feed preview fallback bots stay at/above classic par
    const preview = buildFeedPreviewGhosts([], 26, 3);
    for (const g of preview) {
      expect(g.totalMs).toBeGreaterThanOrEqual(PAR_MS.classic);
    }
  });
});

describe('Timezone formatting and UTC reset', () => {
  it('resets daily at 00:00 UTC and formats both local timezone name and UTC', () => {
    expect(DAILY_RESET_UTC_HOUR).toBe(0);

    const sampleMs = Date.UTC(2026, 10, 30, 15, 0, 0); // 15:00 UTC
    const formatted = formatLocalAndUtcTime(sampleMs, 'Asia/Kolkata');
    expect(formatLocalAndUtcTime(sampleMs, 'UTC')).toBe('15:00 UTC');
    expect(formatted).toContain('(15:00 UTC)');
    // Includes timezone token before the UTC parenthesis
    expect(formatted).toMatch(/\S+\s+\(15:00 UTC\)$/);

    const nextReset = getNextUtcResetMs(sampleMs);
    expect(nextReset).toBe(Date.UTC(2026, 11, 1, 0, 0, 0));

    const countdown = formatUtcResetCountdown(sampleMs, true, 'Asia/Kolkata');
    expect(countdown).toContain('Resets in 9h 0m');
    expect(countdown).toContain('(00:00 UTC)');
  });
});
