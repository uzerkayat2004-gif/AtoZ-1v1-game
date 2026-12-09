import { describe, expect, it } from 'vitest';
import {
  BOT_PRESETS,
  computeSmartBotMsPerLetter,
  generateSmartBotRoundSchedule,
} from '../src/shared/bots';

describe('Bot presets and Smart Bot pace calibration', () => {
  it('has no country codes on presets', () => {
    for (const bot of BOT_PRESETS) {
      expect('countryCode' in bot).toBe(false);
    }
    expect(BOT_PRESETS).toHaveLength(7);
  });

  it('uses Silver preset pace when fewer than 3 valid recent races exist', () => {
    expect(computeSmartBotMsPerLetter([])).toBeCloseTo(15500 / 26, 4);
    expect(computeSmartBotMsPerLetter([150, 180])).toBeCloseTo(15500 / 26, 4);
  });

  it('uses average of the last 5 normalized race times when 3+ exist', () => {
    // Last 5 = [100, 500, 200, 300, 400] -> mean 300
    expect(computeSmartBotMsPerLetter([999, 100, 500, 200, 300, 400])).toBe(300);
    // 4 elements [100, 200, 300, 400] -> mean 250
    expect(computeSmartBotMsPerLetter([100, 200, 300, 400])).toBe(250);
  });

  it('generates deterministic round schedules with valid key sequence and reaction delay', () => {
    const s1 = generateSmartBotRoundSchedule({
      roundNumber: 1,
      recentTimesMsPerLetter: [200, 210, 205],
      letterCount: 26,
      sequenceMode: 'classic',
      seed: 'match-1:round-1',
    });
    const s2 = generateSmartBotRoundSchedule({
      roundNumber: 1,
      recentTimesMsPerLetter: [200, 210, 205],
      letterCount: 26,
      sequenceMode: 'classic',
      seed: 'match-1:round-1',
    });

    expect(s1).toEqual(s2);
    const keyEvents = s1.events.filter((e) => e.type === 'key');
    expect(keyEvents).toHaveLength(26);
    expect(s1.events[0]!.atMs).toBeGreaterThanOrEqual(180);
    expect(s1.totalMs).toBeGreaterThan(2000);
  });
});
