import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DARK_THEME_COLOR, LIGHT_THEME_COLOR } from '../src/client/utils/theme';
import {
  buildBeatChallengeShareText,
  buildBeatChallengeUrl,
  decodeBeatChallenge,
  encodeBeatChallenge,
  extractOffsetsFromKeyLog,
} from '../src/shared/beatChallenge';
import {
  getKeyboardSkinStatuses,
  isKeyboardSkinUnlocked,
  KEYBOARD_CAP_SHAPES,
  KEYBOARD_FINISHES,
  KEYBOARD_LIGHTINGS,
  KEYBOARD_SKINS,
  resolveActiveKeyboardSkin,
  resolveKeyboardHardwareVariants,
} from '../src/shared/keyboardSkins';
import { ALPHABET } from '../src/shared/sequences';
import {
  advanceDailyStreakWithFreeze,
  awardGrandSlamIfComplete,
  diffDayKeys,
  MAX_STREAK_FREEZES,
} from '../src/shared/streakFreeze';
import type { KeyLogEntry, PlayerProfile } from '../src/shared/types';

function makeProfile(overrides: Partial<PlayerProfile> = {}): PlayerProfile {
  return {
    userId: 'u_test',
    username: 'Speedster',
    avatarUrl: null,
    countryCode: 'US',
    countryUpdatedAt: 0,
    countryChosen: true,
    rating: 1000,
    rankedWins: 0,
    rankedLosses: 0,
    rankedWinStreak: 0,
    lastRankedAt: 0,
    sprintPbMs: null,
    pbOffsetsMs: null,
    recentTimes: [],
    streak: 0,
    bestStreak: 0,
    lastStreakDay: null,
    streakFreezes: 0,
    streakFreezeUsedDay: null,
    grandSlamCount: 0,
    grandSlamDays: [],
    letterStats: {},
    createdAt: 0,
    ...overrides,
  };
}

describe('Beat-My-Time Viral Ghost Challenge', () => {
  it('round-trips a classic A-Z ghost payload compactly', () => {
    const offsets = ALPHABET.map((_, i) => Math.round(((i + 1) / ALPHABET.length) * 5420));
    const encoded = encodeBeatChallenge({
      v: 1,
      name: 'Alice',
      countryCode: 'US',
      timeMs: 5420,
      modeLabel: 'Sprint',
      sequence: [...ALPHABET],
      offsetsMs: offsets,
    });
    expect(encoded.length).toBeLessThan(260);
    const decoded = decodeBeatChallenge(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('Alice');
    expect(decoded?.countryCode).toBe('US');
    expect(decoded?.timeMs).toBe(5420);
    expect(decoded?.sequence).toEqual([...ALPHABET]);
    expect(decoded?.offsetsMs).toHaveLength(26);
    expect(decoded?.offsetsMs[25]).toBe(5420);
  });

  it('preserves custom sequences such as reverse Z-A', () => {
    const reversed = [...ALPHABET].reverse();
    const encoded = encodeBeatChallenge({
      v: 1,
      name: 'Neo',
      countryCode: 'JP',
      timeMs: 7100,
      modeLabel: 'Reverse Z-A',
      sequence: reversed,
      offsetsMs: reversed.map((_, i) => Math.round(((i + 1) / 26) * 7100)),
    });
    const decoded = decodeBeatChallenge(encoded);
    expect(decoded?.sequence).toEqual(reversed);
    expect(decoded?.modeLabel).toBe('Reverse Z-A');
  });

  it('rejects corrupt or empty beat tokens safely', () => {
    expect(decodeBeatChallenge('')).toBeNull();
    expect(decodeBeatChallenge('not-valid-base64!!!')).toBeNull();
    expect(decodeBeatChallenge(null)).toBeNull();
  });

  it('extracts monotonic offsets from keyLog and builds share URL/text', () => {
    const seq = ['A', 'B', 'C', 'D'];
    const keyLog: KeyLogEntry[] = [
      [0, 320, true],
      [1, 500, false],
      [1, 680, true],
      [2, 990, true],
      [3, 1450, true],
    ];
    const offsets = extractOffsetsFromKeyLog(seq, keyLog, 1450);
    expect(offsets).toEqual([320, 680, 990, 1450]);

    const payload = {
      v: 1 as const,
      name: 'Racer',
      countryCode: 'IN',
      timeMs: 5120,
      modeLabel: 'Daily Solo',
      sequence: [...ALPHABET],
      offsetsMs: extractOffsetsFromKeyLog(ALPHABET, undefined, 5120),
    };
    const url = buildBeatChallengeUrl('https://atoz-1v1.streamlaughs.workers.dev/', payload);
    expect(url.startsWith('https://atoz-1v1.streamlaughs.workers.dev/play?beat=')).toBe(true);
    const shareText = buildBeatChallengeShareText('https://atoz-1v1.streamlaughs.workers.dev', payload);
    expect(shareText).toContain('5.120s');
    expect(shareText).toContain(url);
  });
});

describe('Streak Freeze & Daily Grand Slam', () => {
  it('computes UTC day differences accurately', () => {
    expect(diffDayKeys('2026-12-09', '2026-12-10')).toBe(1);
    expect(diffDayKeys('2026-12-08', '2026-12-10')).toBe(2);
    expect(diffDayKeys(null, '2026-12-10')).toBeNull();
  });

  it('awards a freeze at 3-day milestones and consumes it when missing 1 day', () => {
    const p = makeProfile();
    advanceDailyStreakWithFreeze(p, '2026-12-01');
    expect(p.streak).toBe(1);
    expect(p.streakFreezes).toBe(0);

    advanceDailyStreakWithFreeze(p, '2026-12-02');
    expect(p.streak).toBe(2);
    expect(p.streakFreezes).toBe(0);

    const day3 = advanceDailyStreakWithFreeze(p, '2026-12-03');
    expect(p.streak).toBe(3);
    expect(day3.freezeAwarded).toBe(true);
    expect(p.streakFreezes).toBe(1);

    // Miss 2026-12-04, return on 2026-12-05 -> freeze saves the streak!
    const saved = advanceDailyStreakWithFreeze(p, '2026-12-05');
    expect(saved.freezeConsumed).toBe(true);
    expect(p.streak).toBe(4);
    expect(p.streakFreezes).toBe(0);
    expect(p.streakFreezeUsedDay).toBe('2026-12-05');

    // Miss 2 full days without any freeze -> resets to 1
    advanceDailyStreakWithFreeze(p, '2026-12-08');
    expect(p.streak).toBe(1);
  });

  it('awards Grand Slam once per day and caps freezes at MAX_STREAK_FREEZES', () => {
    const p = makeProfile({ streakFreezes: MAX_STREAK_FREEZES });
    expect(awardGrandSlamIfComplete(p, '2026-12-10', false)).toBe(false);
    expect(awardGrandSlamIfComplete(p, '2026-12-10', true)).toBe(true);
    expect(p.grandSlamCount).toBe(1);
    expect(p.streakFreezes).toBe(MAX_STREAK_FREEZES);
    // Duplicate same-day call does not double-award
    expect(awardGrandSlamIfComplete(p, '2026-12-10', true)).toBe(false);
    expect(p.grandSlamCount).toBe(1);
  });
});

describe('Unlockable Keyboard Skins & Dedicated Studio Tab', () => {
  it('exposes 12 studio skins and 3 hardware variant axes, with starter skins unlocked by default', () => {
    expect(KEYBOARD_SKINS).toHaveLength(12);
    expect(KEYBOARD_CAP_SHAPES).toHaveLength(3);
    expect(KEYBOARD_FINISHES).toHaveLength(3);
    expect(KEYBOARD_LIGHTINGS).toHaveLength(3);
    const fresh = makeProfile();
    const statuses = getKeyboardSkinStatuses(fresh);
    expect(statuses.find((s) => s.id === 'classic')?.unlocked).toBe(true);
    expect(statuses.find((s) => s.id === 'obsidian-forge')?.unlocked).toBe(true);
    expect(statuses.find((s) => s.id === 'midnight')?.unlocked).toBe(false);
    expect(statuses.find((s) => s.id === 'prism')?.unlocked).toBe(false);
    expect(resolveActiveKeyboardSkin('cyber-gold', fresh)).toBe('classic');
    expect(resolveKeyboardHardwareVariants({})).toEqual({
      capShape: 'cherry',
      finish: 'satin',
      lighting: 'underglow',
    });
    expect(
      resolveKeyboardHardwareVariants({
        keyboardCapShape: 'mochi',
        keyboardFinish: 'glossy',
        keyboardLighting: 'pulse',
      })
    ).toEqual({
      capShape: 'mochi',
      finish: 'glossy',
      lighting: 'pulse',
    });
  });

  it('unlocks milestone skins when profile requirements are met', () => {
    const pro = makeProfile({
      bestStreak: 4,
      grandSlamCount: 1,
      rating: 1260,
      rankedWins: 5,
      sprintPbMs: 6500,
      cupWins: 1,
    });
    for (const skin of KEYBOARD_SKINS) {
      expect(isKeyboardSkinUnlocked(skin.id, pro)).toBe(true);
    }
    expect(resolveActiveKeyboardSkin('cyber-gold', pro)).toBe('cyber-gold');
    expect(resolveActiveKeyboardSkin('synthwave', pro)).toBe('synthwave');
    expect(resolveActiveKeyboardSkin('emerald-circuit', pro)).toBe('emerald-circuit');
  });

  it('renders Skins exclusively in its dedicated tab and never inside SettingsModal', () => {
    const settingsSrc = readFileSync(
      resolve(process.cwd(), 'src/client/components/SettingsModal.tsx'),
      'utf8'
    );
    const homeSrc = readFileSync(
      resolve(process.cwd(), 'src/client/views/HomeView.tsx'),
      'utf8'
    );
    expect(settingsSrc).not.toContain('settings-keyboard-skins');
    expect(settingsSrc).not.toContain('kb-skin-');
    expect(homeSrc).toContain("id: 'skins'");
    expect(homeSrc).toContain('<SkinsView');
  });
});

describe('Mobile PWA Theme & Logo Polish + Mid-Run Challenge Leave', () => {
  it('uses dark carbon #141312 for PWA manifest theme_color (never blue bottom bar) and updated icon assets', () => {
    expect(DARK_THEME_COLOR).toBe('#141312');
    expect(LIGHT_THEME_COLOR).toBe('#F5F7FF');

    const manifestRaw = readFileSync(resolve(process.cwd(), 'public/manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw) as {
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; purpose?: string }>;
    };
    expect(manifest.theme_color).toBe('#141312');
    expect(manifest.background_color).toBe('#141312');
    expect(manifest.icons.some((i) => i.src.includes('?v=6'))).toBe(true);
    expect(manifest.icons.some((i) => i.src.includes('icon-512-maskable.png?v=6'))).toBe(true);

    const iconSvg = readFileSync(resolve(process.cwd(), 'public/icon.svg'), 'utf8');
    expect(iconSvg).not.toContain('>AZ</text>');
  });

  it('routes mid-run challenge Leave to ResultView with Play again preserved', () => {
    const arenaSrc = readFileSync(resolve(process.cwd(), 'src/client/views/ArenaView.tsx'), 'utf8');
    const gameSrc = readFileSync(resolve(process.cwd(), 'src/client/game.tsx'), 'utf8');
    expect(arenaSrc).toContain('onLeaveMidRun');
    expect(gameSrc).toContain('leftEarly: true');
  });
});
