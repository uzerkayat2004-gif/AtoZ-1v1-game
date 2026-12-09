import { describe, expect, it } from 'vitest';
import {
  advanceReadyAndCountdownState,
  areAllPlayersReady,
  createInitialReadyState,
  getCountdownNumber,
  markPlayerReadyInState,
  resolveForfeitState,
} from '../src/shared/readyStateMachine';
import { calculateRankedEloOutcome } from '../src/shared/elo';

describe('1v1 Ready & Countdown state machine', () => {
  it('auto-readies bots immediately and starts 5s countdown once human is ready', () => {
    const t0 = 100_000;
    const initial = createInitialReadyState({
      playerIds: ['human-1', 'bot-1'],
      botUserIds: ['bot-1'],
      nowMs: t0,
    });

    expect(initial.status).toBe('ready-check');
    expect(initial.readyBy['bot-1']).toBe(true);
    expect(initial.readyBy['human-1']).toBe(false);
    expect(areAllPlayersReady(initial.playerIds, initial.readyBy)).toBe(false);

    const afterHumanReady = markPlayerReadyInState({
      state: initial,
      userId: 'human-1',
      nowMs: t0 + 2500,
    });

    expect(afterHumanReady.status).toBe('countdown');
    expect(afterHumanReady.roundStartAt).toBe(t0 + 2500 + 5000);
    expect(getCountdownNumber(afterHumanReady.roundStartAt, t0 + 2500, 5)).toBe(5);
    expect(getCountdownNumber(afterHumanReady.roundStartAt, t0 + 6600, 5)).toBe(1);
    expect(getCountdownNumber(afterHumanReady.roundStartAt, t0 + 7500, 5)).toBe(0);

    const racing = advanceReadyAndCountdownState({
      state: afterHumanReady,
      nowMs: t0 + 7500,
    });
    expect(racing.status).toBe('racing');
  });

  it('waits for both humans and cancels with ready-timeout after 30s if one never readies', () => {
    const t0 = 500_000;
    const s0 = createInitialReadyState({
      playerIds: ['u-1', 'u-2'],
      nowMs: t0,
    });

    const s1 = markPlayerReadyInState({ state: s0, userId: 'u-1', nowMs: t0 + 4000 });
    expect(s1.status).toBe('ready-check');
    expect(s1.readyBy['u-1']).toBe(true);
    expect(s1.readyBy['u-2']).toBe(false);

    // Still waiting at 29.9s
    const almostTimedOut = advanceReadyAndCountdownState({ state: s1, nowMs: t0 + 29_900 });
    expect(almostTimedOut.status).toBe('ready-check');

    // Timed out at 30s -> cancelled
    const timedOut = advanceReadyAndCountdownState({ state: s1, nowMs: t0 + 30_000 });
    expect(timedOut.status).toBe('cancelled');
    expect(timedOut.cancelReason).toBe('ready-timeout');

    // Late ready tap cannot rescue a cancelled match
    const lateTap = markPlayerReadyInState({ state: timedOut, userId: 'u-2', nowMs: t0 + 31_000 });
    expect(lateTap.status).toBe('cancelled');
  });

  it('transitions Bo3 round-over automatically to 3-2-1 countdown then racing without ready tap', () => {
    const roundStartAt = 200_000 + 3000 + 3000; // 3s result + 3s countdown
    const roundOverState = {
      status: 'round-over' as const,
      playerIds: ['u-1', 'u-2'] as const,
      readyBy: { 'u-1': true, 'u-2': true },
      readyDeadlineAt: 100_000,
      roundStartAt,
    };

    const holding = advanceReadyAndCountdownState({ state: roundOverState, nowMs: 202_000 });
    expect(holding.status).toBe('round-over');

    const countdown = advanceReadyAndCountdownState({ state: roundOverState, nowMs: 203_100 });
    expect(countdown.status).toBe('countdown');
    expect(getCountdownNumber(roundStartAt, 203_100, 3)).toBe(3);

    const racing = advanceReadyAndCountdownState({ state: countdown, nowMs: 206_000 });
    expect(racing.status).toBe('racing');
  });

  it('treats leaving during ready-check as cancel and leaving mid-match as a loss for the leaver', () => {
    const cancelRes = resolveForfeitState({
      status: 'ready-check',
      playerIds: ['u-1', 'u-2'],
      leavingUserId: 'u-1',
    });
    expect(cancelRes.changed).toBe(true);
    expect(cancelRes.status).toBe('cancelled');
    expect(cancelRes.winnerUserId).toBeNull();

    for (const activePhase of ['countdown', 'racing', 'round-over'] as const) {
      const forfeitRes = resolveForfeitState({
        status: activePhase,
        playerIds: ['u-1', 'u-2'],
        leavingUserId: 'u-1',
      });
      expect(forfeitRes.changed).toBe(true);
      expect(forfeitRes.status).toBe('finished');
      expect(forfeitRes.winnerUserId).toBe('u-2');
      expect(forfeitRes.reason).toBe('player-forfeit');
    }

    const leaverElo = calculateRankedEloOutcome({
      playerElo: 1200,
      opponentElo: 1200,
      won: false,
      matchesPlayed: 10,
      isSweepWin: false,
      currentWinStreak: 4,
      isBot: false,
    });
    expect(leaverElo.delta).toBeLessThan(0);
    expect(leaverElo.newWinStreak).toBe(0);
  });
});
