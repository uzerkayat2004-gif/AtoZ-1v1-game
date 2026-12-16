import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { computeDuelSeriesLeaderboardScore } from '../src/shared/scoring';
import { beginRace, createTypingState, processTypingKey } from '../src/shared/typingEngine';
import { validateKeyLog } from '../src/shared/validation';
import type { MatchRoundSummary, MatchState, RoundSubmission } from '../src/shared/types';
import { localStore } from '../src/client/engine/localStore';

function makeSub(
  userId: string,
  validTimeMs: number | null,
  accuracyPct = 100,
  unverified = false
): RoundSubmission {
  return {
    userId,
    submittedAt: 10_000,
    validTimeMs,
    mistakes: 0,
    accuracyPct,
    cursor: validTimeMs !== null ? 26 : 12,
    completed: validTimeMs !== null,
    falseStarted: false,
    unverified,
    keyLog: [],
  };
}

function makeRound(
  roundNumber: number,
  winnerUserId: string | null,
  p1: RoundSubmission,
  p2: RoundSubmission,
  opts?: { replayed?: boolean; letterCount?: number }
): MatchRoundSummary {
  return {
    roundNumber,
    winnerUserId,
    replayed: Boolean(opts?.replayed),
    sequenceMode: 'classic',
    letterCount: opts?.letterCount ?? 26,
    players: {
      [p1.userId]: p1,
      [p2.userId]: p2,
    },
  };
}

describe('Countdown Sprint Anti-Cheat Fix & Daily 1v1 Combined Winning-Rounds Scoring', () => {
  beforeEach(() => {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.clear();
    }
  });

  it('prevents false missing-stun-delay rejections when typing immediately after mistake stun expires', () => {
    let state = beginRace(createTypingState(['A', 'B', 'C', 'D', 'E', 'F'], 'countdown'), 1000.4);
    // Hit A cleanly
    const hitA = processTypingKey(state, 'A', 1200.6);
    expect(hitA.type).toBe('hit');
    if (hitA.type !== 'hit') throw new Error('expected hit');
    state = hitA.state;

    // Make a mistake on B at fractional ms
    const missB = processTypingKey(state, 'X', 1400.7);
    expect(missB.type).toBe('miss');
    if (missB.type !== 'miss') throw new Error('expected miss');
    state = missB.state;

    // Key pressed 1ms before stun expires must stay locked
    const locked = processTypingKey(state, 'B', state.stunnedUntilMs - 1);
    expect(locked.type).toBe('stunned-locked');

    // Key pressed the exact instant stun expires must pass validateKeyLog with zero missing-stun-delay
    let t = state.stunnedUntilMs;
    for (const ch of ['B', 'C', 'D', 'E', 'F']) {
      const res = processTypingKey(state, ch, t);
      expect(res.type).toBe('hit');
      if (res.type !== 'hit') throw new Error(`expected hit on ${ch}`);
      state = res.state;
      t += 160;
    }

    const check = validateKeyLog({
      keyLog: state.keyLog,
      expectedLength: 6,
      startedAtMs: 1000,
      serverNowMs: Math.ceil(t) + 50,
      falseStarted: false,
    });
    expect(check.valid).toBe(true);
  });

  it('clamps audio-clock GO resumeOffsetMs against server targetStartMs in ArenaView and renders accurate Countdown Sprint rejection copy in ResultView', () => {
    const arenaSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'client', 'views', 'ArenaView.tsx'),
      'utf8'
    );
    expect(arenaSrc).toContain('Math.min(elapsedSinceGoMs, serverElapsedMs)');
    expect(arenaSrc).toContain('Math.min(rawElapsed, maxServerElapsed)');

    const resultSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'client', 'views', 'ResultView.tsx'),
      'utf8'
    );
    expect(resultSrc).toContain("? 'Run Not Verified'");
    expect(resultSrc).toContain('!data.accepted && data.reason');
  });

  it('sums the 2 winning rounds for Bo3 Daily 1v1 (e.g. 5.0s + 4.0s = 9.0s) across 2-0 and 2-1 wins', () => {
    // 2-0 sweep: R1 5.000s + R2 4.000s = 9.000s
    const bo3Sweep = computeDuelSeriesLeaderboardScore({
      seriesFormat: 3,
      userId: 'u1',
      winnerUserId: 'u1',
      roundHistory: [
        makeRound(1, 'u1', makeSub('u1', 5000, 96.3), makeSub('u2', 6200, 92.0)),
        makeRound(2, 'u1', makeSub('u1', 4000, 100), makeSub('u2', 5100, 96.3)),
      ],
    });
    expect(bo3Sweep.combinedTimeMs).toBe(9000);
    expect(bo3Sweep.winningRoundTimesMs).toEqual([5000, 4000]);
    expect(bo3Sweep.neededWins).toBe(2);
    expect(bo3Sweep.accuracyPct).toBe(98.2);

    // 2-1 victory: ignores lost R2 (6.5s), sums won R1 (5.0s) + won R3 (4.2s) = 9.2s
    const bo3ThreeRounds = computeDuelSeriesLeaderboardScore({
      seriesFormat: 3,
      userId: 'u1',
      winnerUserId: 'u1',
      roundHistory: [
        makeRound(1, 'u1', makeSub('u1', 5000, 96), makeSub('u2', 5500, 95)),
        makeRound(2, 'u2', makeSub('u1', 6500, 88), makeSub('u2', 4900, 98)),
        makeRound(3, 'u1', makeSub('u1', 4200, 100), makeSub('u2', 4800, 96)),
      ],
    });
    expect(bo3ThreeRounds.combinedTimeMs).toBe(9200);
    expect(bo3ThreeRounds.winningRoundTimesMs).toEqual([5000, 4200]);

    // Loser gets null (never ranks on today-1v1)
    const loserScore = computeDuelSeriesLeaderboardScore({
      seriesFormat: 3,
      userId: 'u2',
      winnerUserId: 'u1',
      roundHistory: [
        makeRound(1, 'u1', makeSub('u1', 5000), makeSub('u2', 5500)),
        makeRound(2, 'u1', makeSub('u1', 4000), makeSub('u2', 5100)),
      ],
    });
    expect(loserScore.combinedTimeMs).toBeNull();

    // Early forfeit after only 1 completed round never posts a 1-round score to a 2-round board
    const earlyForfeit = computeDuelSeriesLeaderboardScore({
      seriesFormat: 3,
      userId: 'u1',
      winnerUserId: 'u1',
      roundHistory: [makeRound(1, 'u1', makeSub('u1', 4100), makeSub('u2', 5200))],
    });
    expect(earlyForfeit.combinedTimeMs).toBeNull();
  });

  it('sums the 3 winning rounds for Bo5 Daily 1v1 and uses single round for 1-round modes', () => {
    const bo5 = computeDuelSeriesLeaderboardScore({
      seriesFormat: 5,
      userId: 'u1',
      winnerUserId: 'u1',
      roundHistory: [
        makeRound(1, 'u1', makeSub('u1', 4500), makeSub('u2', 5100)),
        makeRound(2, 'u2', makeSub('u1', 5300), makeSub('u2', 4700)),
        makeRound(3, 'u1', makeSub('u1', 4200), makeSub('u2', 4900)),
        makeRound(4, 'u1', makeSub('u1', 4300), makeSub('u2', 4800)),
      ],
    });
    expect(bo5.combinedTimeMs).toBe(13_000);
    expect(bo5.neededWins).toBe(3);

    const single = computeDuelSeriesLeaderboardScore({
      seriesFormat: 1,
      userId: 'u1',
      winnerUserId: 'u1',
      roundHistory: [makeRound(1, 'u1', makeSub('u1', 5123), makeSub('u2', 6400))],
    });
    expect(single.combinedTimeMs).toBe(5123);
    expect(single.neededWins).toBe(1);
  });

  it('persists combined Bo3 winning time (9.000s) instead of single fastest round (4.000s) in localStore', async () => {
    const init = await localStore.getInit();
    const selfId = init.profile!.userId;
    const dayKey = init.daily.dayKey;

    const remoteBo3Match: MatchState = {
      matchId: 'remote-bo3-combined-test',
      mode: 'duel-daily',
      dayKey,
      seriesFormat: 3,
      status: 'finished',
      players: [
        {
          userId: selfId,
          username: init.profile!.username,
          avatarUrl: null,
          rating: 1000,
          isBot: false,
          connected: true,
        },
        {
          userId: 'opp-1',
          username: 'RivalBot',
          avatarUrl: null,
          rating: 1000,
          isBot: true,
          connected: true,
        },
      ],
      playerIds: [selfId, 'opp-1'],
      scores: { [selfId]: 2, 'opp-1': 0 },
      currentRound: 2,
      sequenceMode: 'classic',
      sequence: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
      letterCount: 26,
      roundLimitMs: 30_000,
      roundSeed: 'seed-r2',
      roundStartAt: Date.now() - 10_000,
      createdAt: Date.now() - 20_000,
      updatedAt: Date.now(),
      submissions: {},
      roundHistory: [
        makeRound(1, selfId, makeSub(selfId, 5000, 96.3), makeSub('opp-1', 6100, 92.0)),
        makeRound(2, selfId, makeSub(selfId, 4000, 100), makeSub('opp-1', 5400, 94.0)),
      ],
      winnerUserId: selfId,
    };

    localStore.recordRemoteMatchOutcome(remoteBo3Match);
    const after = await localStore.getInit();
    expect(after.duelStatus.officialTimeMs).toBe(9000);
    expect(after.boards['today-1v1'].currentUserRow?.score).toBe(9000);
    expect(after.boards['today-1v1'].currentUserRow?.displayValue).toBe('9.000s');
  });
});
