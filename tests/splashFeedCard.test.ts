import { describe, expect, it } from 'vitest';
import {
  SPLASH_1V1_EMPTY_TEXT,
  isBotOrFakeLeaderboardRow,
  selectToday1v1Top3,
} from '../src/shared/splashFeed';
import type { BoardTabId, LeaderboardResponse, LeaderboardRow } from '../src/shared/types';

function makeRow(
  rank: number,
  userId: string,
  username: string,
  score: number,
  displayValue: string
): LeaderboardRow {
  return {
    rank,
    userId,
    username,
    avatarUrl: null,
    countryCode: 'US',
    score,
    displayValue,
    rating: 1200,
    isCurrentUser: false,
  };
}

function makeBoard(tab: BoardTabId, rows: LeaderboardRow[]): LeaderboardResponse {
  return {
    tab,
    dayKey: '2026-12-03',
    monthKey: '2026-12',
    rows,
    totalPlayers: rows.length,
    currentUserRow: null,
  };
}

describe('Splash inline feed card — 1v1-only Top 3 & empty state (v0.0.29)', () => {
  it('returns empty array and exact empty copy when no one has played 1v1 today (even if Solo/Twist/Troll have players)', () => {
    const boards: Partial<Record<BoardTabId, LeaderboardResponse>> = {
      'today-solo': makeBoard('today-solo', [
        makeRow(1, 't2_solo1', 'solo_king', 3850, '3.850s'),
        makeRow(2, 't2_solo2', 'solo_runner', 4100, '4.100s'),
      ]),
      'today-twist': makeBoard('today-twist', [
        makeRow(1, 't2_tw1', 'twist_pro', 5120, '5.120s'),
      ]),
      'today-troll': makeBoard('today-troll', [
        makeRow(1, 't2_tr1', 'troll_slayer', 6200, '6.200s'),
      ]),
      sprint: makeBoard('sprint', [makeRow(1, 't2_sp1', 'sprint_ace', 3400, '3.400s')]),
      ranked: makeBoard('ranked', [makeRow(1, 't2_rk1', 'elo_boss', 1600, '1600 Elo')]),
      'today-1v1': makeBoard('today-1v1', []),
      'wins-today': makeBoard('wins-today', []),
    };

    expect(selectToday1v1Top3(boards)).toEqual([]);
    expect(selectToday1v1Top3(null)).toEqual([]);
    expect(selectToday1v1Top3(undefined)).toEqual([]);
    expect(SPLASH_1V1_EMPTY_TEXT).toBe('No 1v1 winners yet. Be the first.');
  });

  it('returns top 3 real human winners from today-1v1 and ignores 4th+ entries', () => {
    const boards: Partial<Record<BoardTabId, LeaderboardResponse>> = {
      'today-solo': makeBoard('today-solo', [
        makeRow(1, 't2_solo_only', 'solo_person', 3100, '3.100s'),
      ]),
      'today-1v1': makeBoard('today-1v1', [
        makeRow(1, 't2_u1', 'swiftkeys_99', 4120, '4.120s'),
        makeRow(2, 't2_u2', 'qwerty_monk', 4450, '4.450s'),
        makeRow(3, 't2_u3', 'mira_types', 4890, '4.890s'),
        makeRow(4, 't2_u4', 'fourth_place', 5200, '5.200s'),
      ]),
    };

    const top3 = selectToday1v1Top3(boards);
    expect(top3).toHaveLength(3);
    expect(top3.map((r) => [r.rank, r.username, r.displayValue])).toEqual([
      [1, 'swiftkeys_99', '4.120s'],
      [2, 'qwerty_monk', '4.450s'],
      [3, 'mira_types', '4.890s'],
    ]);
  });

  it('falls back to wins-today (human 1v1 wins) when today-1v1 has no rows yet', () => {
    const boards: Partial<Record<BoardTabId, LeaderboardResponse>> = {
      'today-1v1': makeBoard('today-1v1', []),
      'wins-today': makeBoard('wins-today', [
        makeRow(1, 't2_w1', 'duel_champ', 5, '5 wins'),
        makeRow(2, 't2_w2', 'bolt_fingers', 3, '3 wins'),
      ]),
    };

    const top3 = selectToday1v1Top3(boards);
    expect(top3).toHaveLength(2);
    expect(top3.map((r) => [r.rank, r.username, r.displayValue])).toEqual([
      [1, 'duel_champ', '5 wins'],
      [2, 'bolt_fingers', '3 wins'],
    ]);
  });

  it('strips bots and fake preview players so they never appear on the feed card', () => {
    expect(isBotOrFakeLeaderboardRow({ userId: 'bot_smart_1', username: 'SmartBot' })).toBe(true);
    expect(isBotOrFakeLeaderboardRow({ userId: 'preview_1', username: 'Vanguard' })).toBe(true);
    expect(isBotOrFakeLeaderboardRow({ userId: 't2_fake', username: 'Pulse' })).toBe(true);
    expect(isBotOrFakeLeaderboardRow({ userId: 't2_fake2', username: 'Rook' })).toBe(true);
    expect(isBotOrFakeLeaderboardRow({ userId: 'cup_bot_1', username: 'Bot Nova' })).toBe(true);
    expect(isBotOrFakeLeaderboardRow({ userId: 'p_real', username: 'real_player' })).toBe(false);

    const boards: Partial<Record<BoardTabId, LeaderboardResponse>> = {
      'today-1v1': makeBoard('today-1v1', [
        makeRow(1, 'bot_smart_1', 'SmartBot', 3800, '3.800s'),
        makeRow(2, 'p_u1', 'real_player_one', 4250, '4.250s'),
        makeRow(3, 'preview_2', 'Vanguard', 4300, '4.300s'),
        makeRow(4, 'p_u2', 'real_player_two', 4600, '4.600s'),
      ]),
    };

    const top3 = selectToday1v1Top3(boards);
    expect(top3).toHaveLength(2);
    expect(top3.map((r) => [r.rank, r.username, r.displayValue])).toEqual([
      [1, 'real_player_one', '4.250s'],
      [2, 'real_player_two', '4.600s'],
    ]);
  });
});
