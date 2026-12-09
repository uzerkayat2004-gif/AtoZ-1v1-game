import { describe, expect, it } from 'vitest';
import {
  buildWordleEmojiGrid,
  formatWordleResultComment,
} from '../src/shared/communityChallenge';
import { TIERS, formatRankedUserFlair } from '../src/shared/elo';
import { ALPHABET } from '../src/shared/sequences';
import type { KeyLogEntry } from '../src/shared/types';

describe('Wordle Share Grid & Ranked Flair', () => {
  it('builds a 26-square Wordle emoji grid (green fast, yellow slow, red mistake)', () => {
    const keyLog: KeyLogEntry[] = [];
    let ms = 0;
    for (let i = 0; i < 26; i++) {
      if (i === 4) {
        // Mistake on E (index 4)
        keyLog.push([i, ms + 140, false]);
        ms += 410;
      } else if (i === 16) {
        // Very slow on Q (index 16): 950ms vs ~150ms normal
        ms += 950;
      } else {
        ms += 150;
      }
      keyLog.push([i, ms, true]);
    }

    const res = buildWordleEmojiGrid({ sequence: ALPHABET, keyLog });
    expect(res.tiles).toHaveLength(26);
    expect([...res.rows[0]].length).toBe(13);
    expect([...res.rows[1]].length).toBe(13);
    expect(res.tiles[0]).toBe('🟩');
    expect(res.tiles[4]).toBe('🟥');
    expect(res.tiles[16]).toBe('🟨');

    const comment = formatWordleResultComment({
      postNumber: 12,
      challengeName: 'Triple Run',
      timeMs: 27161,
      rank: 3,
      streak: 5,
      gridString: res.gridString,
    });
    expect(comment).toContain('AtoZ Day 12 · Triple Run');
    expect(comment).toContain('⏱ 27.161s · #3 today · 🔥 5');
    expect(comment).toContain(res.rows[0]);
    expect(comment).toContain(res.rows[1]);
  });

  it('formats ranked and cup trophy user flair matching tier ladder colors and 24h cup champ', () => {
    const diamondTier = TIERS.find((t) => t.name === 'Diamond')!;
    const flair = formatRankedUserFlair({
      rating: 1580,
      rankedGamesPlayed: 12,
      cupWins: 3,
      isCupChamp: false,
    });
    expect(flair.text).toBe('💎 Diamond II · 🏆 3');
    expect(flair.backgroundColor).toBe(diamondTier.color);

    const champFlair = formatRankedUserFlair({
      rating: 1580,
      rankedGamesPlayed: 12,
      cupWins: 3,
      isCupChamp: true,
    });
    expect(champFlair.text).toBe('🏆 Cup Champ · 💎 Diamond II · 🏆 3');
    expect(champFlair.text.length).toBeLessThanOrEqual(64);
  });
});
