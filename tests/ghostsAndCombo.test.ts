import { describe, expect, it } from 'vitest';
import { ALPHABET } from '../src/shared/sequences';
import {
  analyzeKeyLogHeatmap,
  buildBotGhostOffsets,
  buildFeedPreviewGhosts,
  computeGhostCursorAtElapsed,
  countBeatenGhosts,
  extractOffsetsFromKeyLog,
  mergeLeaderboardWithStoredGhosts,
} from '../src/shared/ghosts';
import type { KeyLogEntry } from '../src/shared/types';

describe('Ghost replay, beaten count, and letter heatmap helpers', () => {
  it('extracts cumulative offsets, evaluates cursor progress, and counts beaten ghosts', () => {
    const log: KeyLogEntry[] = [
      [0, 120, true],
      [1, 250, true],
      [2, 310, false],
      [2, 600, true],
    ];
    const offsets = extractOffsetsFromKeyLog(log);
    expect(offsets).toEqual([120, 250, 600]);
    expect(computeGhostCursorAtElapsed(offsets, 0)).toBe(0);
    expect(computeGhostCursorAtElapsed(offsets, 250)).toBe(2);
    expect(computeGhostCursorAtElapsed(offsets, 999)).toBe(3);

    const ghosts = [
      { userId: '1', username: 'Fast', avatarUrl: null, totalMs: 4200, offsetsMs: [] },
      { userId: '2', username: 'Mid', avatarUrl: null, totalMs: 5500, offsetsMs: [] },
      { userId: '3', username: 'Slow', avatarUrl: null, totalMs: 7100, offsetsMs: [] },
    ];
    expect(countBeatenGhosts(5000, true, ghosts)).toEqual({ beaten: 2, total: 3 });
    expect(countBeatenGhosts(null, false, ghosts)).toEqual({ beaten: 0, total: 3 });

    expect(buildBotGhostOffsets(5200, 26)).toHaveLength(26);
  });

  it('finds the top 3 slowest letters for result callouts and Career aggregation', () => {
    const log: KeyLogEntry[] = ALPHABET.map((_, i) => {
      const base = (i + 1) * 150;
      const extra = i === 16 ? 700 : i === 23 ? 450 : 0; // Q (+700) and X (+450)
      const prevShift = i > 16 ? 700 : 0;
      const prevShift2 = i > 23 ? 450 : 0;
      return [i, base + extra + prevShift + prevShift2, true] as const;
    });
    const res = analyzeKeyLogHeatmap(ALPHABET, log);
    expect(res.top3Slowest[0]?.letter).toBe('Q');
    expect(res.top3Slowest[0]?.gapMs).toBe(850);
    expect(res.top3Slowest[1]?.letter).toBe('X');
    expect(res.top3Slowest[1]?.gapMs).toBe(600);
    expect(res.aggregatedByLetter['Q']?.totalMs).toBe(850);
  });

  it('places a 27.161s Triple Run human in lane 1 and fills lanes 2-3 with slower bots', () => {
    const botsOnly = buildFeedPreviewGhosts([], 78, 3);
    expect(botsOnly).toHaveLength(3);
    expect(botsOnly.every((g) => g.isBot)).toBe(true);

    const keyLogOffsets = buildBotGhostOffsets(27161, 78);
    const fastHuman = {
      userId: 't2_uzkay',
      username: 'uzkay2525',
      avatarUrl: null,
      totalMs: 27161,
      offsetsMs: keyLogOffsets,
    };
    const mixed = buildFeedPreviewGhosts([fastHuman], 78, 3);
    expect(mixed).toHaveLength(3);
    expect(mixed[0]?.userId).toBe('t2_uzkay');
    expect(mixed[0]?.username).toBe('uzkay2525');
    expect(mixed[0]?.totalMs).toBe(27161);
    expect(mixed[0]?.offsetsMs).toHaveLength(78);
    expect(mixed[0]?.isBot).toBeUndefined();
    expect(mixed[1]?.isBot).toBe(true);
    expect(mixed[2]?.isBot).toBe(true);
    expect(mixed[1]!.totalMs).toBeGreaterThan(27161);
    expect(mixed[2]!.totalMs).toBeGreaterThan(27161);
    expect(mixed[2]!.totalMs).toBeGreaterThan(mixed[1]!.totalMs);
    expect(mixed.some((g) => !g.isBot)).toBe(true);
  });

  it('backfills preview real runs from today-solo leaderboard when stored ghosts are absent', () => {
    const mergedFromBoardOnly = mergeLeaderboardWithStoredGhosts(
      [],
      [
        {
          rank: 1,
          userId: 't2_uzkay',
          username: 'uzkay2525',
          avatarUrl: null,
          countryCode: 'IN',
          score: 27161,
          displayValue: '27.161s',
          rating: 1000,
          isCurrentUser: true,
        },
      ],
      78
    );
    const preview = buildFeedPreviewGhosts(mergedFromBoardOnly, 78, 3);
    expect(preview[0]?.username).toBe('uzkay2525');
    expect(preview[0]?.totalMs).toBe(27161);
    expect(preview[0]?.isBot).toBeUndefined();
    expect(preview[0]?.offsetsMs).toHaveLength(78);
    expect(preview[1]?.isBot).toBe(true);
    expect(preview[2]?.isBot).toBe(true);
    expect(preview[1]!.totalMs).toBeGreaterThan(27161);
    expect(preview[2]!.totalMs).toBeGreaterThan(27161);
  });
});
