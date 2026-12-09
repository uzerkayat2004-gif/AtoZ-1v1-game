import { describe, expect, it } from 'vitest';
import {
  applyMatchForfeit,
  buildBotRoundScheduleForCup,
  buildInitialCupGroups,
  canReceiveCupChampionRewards,
  createPlayoffScaffold,
  determineCupBracketSize,
  determineCupGroupCount,
  getCupBotDifficultyForRound,
  getCupWindowSchedule,
  resolveCupSeriesMatch,
  resolveGslGroupStep,
  resolvePlayoffBracketStep,
} from '../src/shared/cup';
import { buildBotGhostOffsets } from '../src/shared/ghosts';
import type { CupMatch, CupSittingRecord } from '../src/shared/types';

function makeHuman(id: string, name: string, rating = 1100) {
  return {
    userId: id,
    username: name,
    avatarUrl: null,
    countryCode: 'US',
    rating,
    isBot: false as const,
  };
}

function makeSitting(userId: string, timesMs: number[]): CupSittingRecord {
  return {
    userId,
    submittedAt: Date.now(),
    rounds: timesMs.map((t, idx) => {
      const offsetsMs = buildBotGhostOffsets(t, 26);
      return {
        roundNumber: idx + 1,
        timeMs: t,
        completed: true,
        cursor: 26,
        mistakes: 0,
        accuracyPct: 100,
        offsetsMs,
        keyLog: offsetsMs.map((ms, i) => [i, ms, true] as const),
      };
    }),
  };
}

describe('Daily Cup tournament engine', () => {
  it('adapts group count and playoff bracket sizes to 4, 8, and 16 players', () => {
    expect(determineCupGroupCount(1)).toBe(2);
    expect(determineCupGroupCount(8)).toBe(2);
    expect(determineCupBracketSize(2)).toBe(4);

    expect(determineCupGroupCount(9)).toBe(4);
    expect(determineCupGroupCount(16)).toBe(4);
    expect(determineCupBracketSize(4)).toBe(8);

    expect(determineCupGroupCount(17)).toBe(8);
    expect(determineCupGroupCount(32)).toBe(8);
    expect(determineCupBracketSize(8)).toBe(16);

    const b4 = createPlayoffScaffold('2026-11-30', 4);
    const b8 = createPlayoffScaffold('2026-11-30', 8);
    const b16 = createPlayoffScaffold('2026-11-30', 16);

    expect(b4.filter((m) => m.roundKind === 'semis')).toHaveLength(2);
    expect(b4.find((m) => m.roundKind === 'final')?.seriesFormat).toBe(5);

    expect(b8.filter((m) => m.roundKind === 'quarters')).toHaveLength(4);
    expect(b8.filter((m) => m.roundKind === 'semis')).toHaveLength(2);
    expect(b8.filter((m) => m.roundKind === 'final')).toHaveLength(1);

    expect(b16.filter((m) => m.roundKind === 'r16')).toHaveLength(8);
    expect(b16.filter((m) => m.roundKind === 'quarters')).toHaveLength(4);
    expect(b16.filter((m) => m.roundKind === 'semis')).toHaveLength(2);
    expect(b16.filter((m) => m.roundKind === 'final')).toHaveLength(1);
  });

  it('computes UTC round windows relative to reset (+6h/+12h/+16h/+20h/+24h)', () => {
    const win8 = getCupWindowSchedule('2026-11-30', 8);
    const join = win8.find((w) => w.phase === 'joining')!;
    const groups = win8.find((w) => w.phase === 'groups')!;
    const qf = win8.find((w) => w.phase === 'quarters')!;
    const sf = win8.find((w) => w.phase === 'semis')!;
    const fn = win8.find((w) => w.phase === 'final')!;

    expect((join.endAt - join.startAt) / 3_600_000).toBe(6);
    expect((groups.endAt - groups.startAt) / 3_600_000).toBe(6);
    expect((qf.endAt - qf.startAt) / 3_600_000).toBe(4);
    expect((sf.endAt - sf.startAt) / 3_600_000).toBe(4);
    expect((fn.endAt - fn.startAt) / 3_600_000).toBe(4);
  });

  it('resolves Bo3 group & Bo5 Grand Final series scoring properly', () => {
    const p1 = { ...makeHuman('u1', 'Alice'), seed: 1 };
    const p2 = { ...makeHuman('u2', 'Bob'), seed: 2 };

    const bo3Match: CupMatch = {
      matchId: 'test-bo3',
      roundKind: 'quarters',
      roundLabel: 'Quarterfinal 1',
      bracketSlot: 0,
      seriesFormat: 3,
      limitMs: 30000,
      windowStartAt: 0,
      windowEndAt: 100000,
      p1,
      p2,
      status: 'open',
      scores: { u1: 0, u2: 0 },
      winnerUserId: null,
      playedBy: ['u1', 'u2'],
      rounds: [],
      canWatch: false,
    };

    const resBo3 = resolveCupSeriesMatch({
      match: bo3Match,
      p1Sitting: makeSitting('u1', [4500, 5200, 4400]),
      p2Sitting: makeSitting('u2', [4800, 4900, 5100]),
    });
    expect(resBo3.scores).toEqual({ u1: 2, u2: 1 });
    expect(resBo3.winnerUserId).toBe('u1');
    expect(resBo3.rounds).toHaveLength(3);

    const bo5Match: CupMatch = {
      ...bo3Match,
      matchId: 'test-bo5',
      roundKind: 'final',
      seriesFormat: 5,
    };
    const resBo5 = resolveCupSeriesMatch({
      match: bo5Match,
      p1Sitting: makeSitting('u1', [4200, 5100, 5300, 4100, 4900]),
      p2Sitting: makeSitting('u2', [4600, 4500, 4700, 4300, 4050]),
    });
    expect(resBo5.scores).toEqual({ u1: 2, u2: 3 });
    expect(resBo5.winnerUserId).toBe('u2');
    expect(resBo5.rounds).toHaveLength(5);
  });

  it('resolves GSL groups (Winners 1st seed, Elimination out, Decider 2nd seed) and forfeit rules', () => {
    const humans = [
      makeHuman('h1', 'One'),
      makeHuman('h2', 'Two'),
      makeHuman('h3', 'Three'),
      makeHuman('h4', 'Four'),
    ];
    const { groups } = buildInitialCupGroups({ dayKey: '2026-11-30', humans });
    const group0 = groups[0]!;
    expect(group0.participants).toHaveLength(4);

    // Forfeit rule 1: one played advances over no-show
    const openA = group0.matches[0];
    const halfPlayed: CupMatch = {
      ...openA,
      playedBy: [openA.p1!.userId],
    };
    const resOnePlayed = applyMatchForfeit(halfPlayed);
    expect(resOnePlayed.status).toBe('finished');
    expect(resOnePlayed.winnerUserId).toBe(openA.p1!.userId);
    expect(resOnePlayed.forfeitReason).toBe('no-show-p2');

    // Forfeit rule 2: human vs human double no-show awards NO human a free win
    const doubleNoShow = applyMatchForfeit({ ...openA, playedBy: [] });
    expect(doubleNoShow.status).toBe('finished');
    expect(doubleNoShow.winnerUserId).toBeNull();
    expect(doubleNoShow.forfeitReason).toBe('double-no-show-seed');

    // Forfeit rule 3: human vs bot no-show is a forfeit loss for the human, NEVER a win
    const singleHumanCup = buildInitialCupGroups({ dayKey: '2026-11-30', humans: [humans[0]!] });
    const groupWithBot = singleHumanCup.groups[0]!;
    const humanVsBot = groupWithBot.matches[0];
    expect(humanVsBot.p1?.isBot).toBe(false);
    expect(humanVsBot.p2?.isBot).toBe(true);
    const humanNoShowVsBot = applyMatchForfeit({ ...humanVsBot, playedBy: [] });
    expect(humanNoShowVsBot.status).toBe('finished');
    expect(humanNoShowVsBot.winnerUserId).toBe(humanVsBot.p2!.userId);
    expect(humanNoShowVsBot.forfeitReason).toBe('no-show-p1');

    // Full GSL closure when window ends resolves cleanly without awarding any human a free no-show win
    const resolved = resolveGslGroupStep({
      group: groupWithBot,
      forceCloseForfeits: true,
      bestHumanMsToday: 4200,
      sittings: {},
    });
    expect(resolved.firstSeedUserId).toBeTruthy();
    expect(resolved.firstSeedUserId).not.toBe(humanVsBot.p1!.userId);
    expect(resolved.eliminatedUserIds).not.toContain(resolved.firstSeedUserId);
  });

  it('scales bot difficulty by round and guarantees Grand Final bots are imperfect', () => {
    const g = getCupBotDifficultyForRound('group-open', 3600);
    const q = getCupBotDifficultyForRound('quarters', 3600);
    const s = getCupBotDifficultyForRound('semis', 3600);
    const f = getCupBotDifficultyForRound('final', 3600);

    expect(g.difficulty).toBe('easy');
    expect(q.difficulty).toBe('medium');
    expect(s.difficulty).toBe('hard');
    expect(f.difficulty).toBe('very-hard');
    expect(g.targetMs).toBeGreaterThan(q.targetMs);
    expect(q.targetMs).toBeGreaterThan(s.targetMs);
    expect(s.targetMs).toBeGreaterThan(f.targetMs);
    expect(f.targetMs).toBeGreaterThan(3600);

    const botSchedule = buildBotRoundScheduleForCup({
      roundKind: 'final',
      roundNumber: 1,
      bestHumanMsToday: 3600,
      seed: '2026-11-30:final:bot',
    });
    expect(botSchedule.mistakes).toBeGreaterThanOrEqual(1);
    expect(botSchedule.accuracyPct).toBeLessThan(100);
  });

  it('allows bots to win a tournament bracket while blocking Champion rewards/flair for bots', () => {
    const { groups, bracketSize } = buildInitialCupGroups({
      dayKey: '2026-12-01',
      humans: [],
    });
    expect(bracketSize).toBe(4);
    const sittings: Record<string, CupSittingRecord> = {};
    const doneGroups = groups.map((g) =>
      resolveGslGroupStep({
        group: g,
        forceCloseForfeits: true,
        bestHumanMsToday: 4000,
        sittings,
      })
    );
    const scaffold = createPlayoffScaffold('2026-12-01', bracketSize);
    const playoffRes = resolvePlayoffBracketStep({
      groups: doneGroups,
      playoffMatches: scaffold,
      bracketSize,
      nowMs: Date.UTC(2026, 11, 2, 1, 0),
      bestHumanMsToday: 4000,
      sittings,
    });

    expect(playoffRes.champion).not.toBeNull();
    expect(playoffRes.champion?.isBot).toBe(true);
    expect(canReceiveCupChampionRewards(playoffRes.champion)).toBe(false);
    expect(canReceiveCupChampionRewards(makeHuman('u1', 'ChampHuman'))).toBe(true);
  });
});
