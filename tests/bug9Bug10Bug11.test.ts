import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE_MATCH_CONFIG, MATCHMAKING_CONFIG } from '../src/shared/config';
import {
  applyMatchForfeit,
  buildInitialCupGroups,
  countRealHumanMatchesPlayed,
  createPlayoffScaffold,
  getCupGroupStandings,
  getCupWinsNeeded,
  isFakeHumanCupMatch,
  repairFakeHumanCupState,
  resolveGslGroupStep,
  resolvePlayoffBracketStep,
} from '../src/shared/cup';
import {
  advanceReadyAndCountdownState,
  createInitialReadyState,
  markPlayerReadyInState,
} from '../src/shared/readyStateMachine';
import {
  applyRuleGatePlaybackState,
  applyRuleGateSequenceFinished,
  applyRuleGateSkip,
  createRuleGateState,
  resolveReadyScreenKeyAction,
} from '../src/shared/ruleGate';
import { ALPHABET } from '../src/shared/sequences';
import { createTypingState, processTypingKey } from '../src/shared/typingEngine';
import type { CupMatch, CupParticipant, CupSittingRecord, KeyLogEntry } from '../src/shared/types';
import { localStore } from '../src/client/engine/localStore';
import { createInitialMatchState } from '../server/src/matchHelpers';

function makeHuman(id: string, name: string, rating = 1200): Omit<CupParticipant, 'seed' | 'groupIndex'> {
  return {
    userId: id,
    username: name,
    avatarUrl: null,
    rating,
    isBot: false,
  };
}

function makeFastValidKeyLog(sequence: string[], basePerLetterMs = 115): KeyLogEntry[] {
  let t = 80;
  return sequence.map((_ch, idx) => {
    t += basePerLetterMs + (idx % 5) * 14;
    return [idx, t, true];
  });
}

function makeFakePlayedRounds(match: CupMatch, winnerId: string, count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    roundNumber: idx + 1,
    sequence: [...ALPHABET],
    winnerUserId: winnerId,
    p1: {
      userId: match.p1!.userId,
      timeMs: winnerId === match.p1!.userId ? 3800 + idx * 50 : 4500 + idx * 50,
      completed: true,
      cursor: 26,
      mistakes: 0,
      accuracyPct: 100,
      offsetsMs: ALPHABET.map((_, k) => (k + 1) * 140),
    },
    p2: {
      userId: match.p2!.userId,
      timeMs: winnerId === match.p2!.userId ? 3800 + idx * 50 : 4500 + idx * 50,
      completed: true,
      cursor: 26,
      mistakes: 0,
      accuracyPct: 100,
      offsetsMs: ALPHABET.map((_, k) => (k + 1) * 160),
    },
  }));
}

describe('Bug 9: Rule card stays with Start button (no auto-start, Enter starts, Space ignored)', () => {
  it('never auto-starts after rule voice ends, after Skip, or after Captions only fallback', () => {
    const initial = createRuleGateState(['solo:reverse'], { voiceOff: false, source: 'entry' });
    expect(initial.phase).toBe('loading');

    const playing = applyRuleGatePlaybackState(initial, 'playing');
    expect(playing?.phase).toBe('playing');

    const afterVoice = applyRuleGateSequenceFinished(playing, [{ ok: true }]);
    expect(afterVoice).not.toBeNull();
    expect(afterVoice?.phase).toBe('ready');

    const afterSkip = applyRuleGateSkip(playing);
    expect(afterSkip).not.toBeNull();
    expect(afterSkip?.phase).toBe('ready');

    const muted = createRuleGateState(['solo:reverse'], { voiceOff: true, source: 'entry' });
    expect(muted.phase).toBe('fallback');

    const failedAudio = applyRuleGateSequenceFinished(initial, [{ ok: false }]);
    expect(failedAudio?.phase).toBe('fallback');
  });

  it('starts on Enter or Space (unless another control is focused), and never counts letter keypresses before Start as errors or false starts', () => {
    const ctx = {
      hasRoundOverlay: false,
      hasRuleCard: true,
      isLiveReadyCheck: false,
      isRoundBreak: false,
      selfReady: false,
    };

    expect(resolveReadyScreenKeyAction('Enter', ctx)).toBe('start-from-rule-card');
    expect(resolveReadyScreenKeyAction('Enter', { ...ctx, hasRuleCard: false })).toBe('start');
    expect(resolveReadyScreenKeyAction(' ', ctx)).toBe('start-from-rule-card');
    expect(resolveReadyScreenKeyAction(' ', { ...ctx, hasRuleCard: false })).toBe('start');
    expect(resolveReadyScreenKeyAction(' ', { ...ctx, hasRoundOverlay: true })).toBe('dismiss-round-overlay');
    expect(resolveReadyScreenKeyAction(' ', { ...ctx, focusedOtherControl: true })).toBe('ignore');
    expect(resolveReadyScreenKeyAction('Enter', { ...ctx, focusedOtherControl: true })).toBe('ignore');
    expect(resolveReadyScreenKeyAction('a', ctx)).toBe('ignore');

    const readyTyping = createTypingState([...ALPHABET]);
    const res = processTypingKey(readyTyping, 'A', 100);
    expect(res.type).toBe('ignored');
    expect(readyTyping.mistakes).toBe(0);
    expect(readyTyping.falseStarted).toBe(false);
    expect(readyTyping.cursor).toBe(0);
  });

  it('holds 1v1 matches in ready-check waiting for Start (both humans, or human vs ready bot) with 30s timeout', () => {
    expect(LIVE_MATCH_CONFIG.readyTimeoutMs).toBe(30_000);

    // Server helper creates bot match in ready-check (bot ready, human must press Start)
    const botMatch = createInitialMatchState({
      matchId: 'qb_test_ready',
      mode: 'duel-daily',
      queueOrigin: 'duel-daily',
      unrankedBotFallback: false,
      startImmediately: false,
      players: [
        { userId: 'u-human', username: 'Player1', avatarUrl: null, rating: 1200, isBot: false },
        { userId: 'bot:1', username: 'Rival [BOT]', avatarUrl: null, rating: 1200, isBot: true },
      ],
    });
    expect(botMatch.status).toBe('ready-check');
    expect(botMatch.roundStartAt).toBe(0);
    expect(botMatch.readyBy['bot:1']).toBe(true);
    expect(Boolean(botMatch.readyBy['u-human'])).toBe(false);

    // Live human-vs-human waits for BOTH players and times out at 30s
    const t0 = 500_000;
    const s0 = createInitialReadyState({ playerIds: ['u1', 'u2'], nowMs: t0 });
    const s1 = markPlayerReadyInState({ state: s0, userId: 'u1', nowMs: t0 + 1000 });
    expect(s1.status).toBe('ready-check');
    const both = markPlayerReadyInState({ state: s1, userId: 'u2', nowMs: t0 + 4000 });
    expect(both.status).toBe('countdown');
    const timedOut = advanceReadyAndCountdownState({ state: s1, nowMs: t0 + 30_000 });
    expect(timedOut.status).toBe('cancelled');
    expect(timedOut.cancelReason).toBe('ready-timeout');

    const arenaSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/client/views/ArenaView.tsx'),
      'utf8'
    );
    expect(arenaSource).not.toContain('finishRuleAutoPlayAndStartCountdown');
    expect(arenaSource).not.toContain("e.key === ' ' || e.key === 'Enter'");
  });
});

describe('Bug 10: Daily Cup never simulates human matches, enforces Bo3/Bo5, saves real replays, repairs fake results', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T14:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('never simulates human matches, requires 2 real wins in Bo3 and 3 in Bo5, and records real Watch replays', async () => {
    const dayKey = '2026-12-06';
    const joined = await localStore.joinCup(dayKey);
    const active = joined.viewerActiveMatch;
    expect(active).not.toBeNull();
    expect(active!.status).toBe('open');
    expect(active!.rounds).toHaveLength(0);
    expect(active!.seriesFormat).toBe(3);

    const init = await localStore.getInit();
    const selfId = init.profile.userId;
    expect(countRealHumanMatchesPlayed(joined, selfId)).toBe(0);

    // Play Opening Match Bo3: 1 win is NOT enough — needs 2 real wins
    const playCupRoundWin = async (matchId: string, round: number, sequence: string[]) => {
      const started = await localStore.startCupRound(matchId, round, dayKey);
      const kl = makeFastValidKeyLog(sequence, 105);
      const totalMs = kl[kl.length - 1]![1];
      const waitUntilRaceStart = Math.max(0, (started.session.roundStartAt ?? Date.now()) - Date.now());
      vi.advanceTimersByTime(waitUntilRaceStart + totalMs + 120);
      return localStore.finishCupRound({
        dayKey,
        matchId,
        round,
        keyLog: kl,
        falseStarted: false,
        timedOut: false,
      });
    };

    const session = await localStore.startCupMatch(active!.matchId, dayKey);
    const r1 = await playCupRoundWin(active!.matchId, 1, session.roundsData[0]!.sequence);
    expect(r1.finished).toBe(false);
    expect(r1.session.playerScore).toBe(1);

    const r2 = await playCupRoundWin(active!.matchId, 2, session.roundsData[1]!.sequence);
    expect(r2.finished).toBe(true);
    expect(r2.finishResponse?.seriesWon).toBe(true);
    // Watch replay exists with real non-empty offsetsMs
    const finishedOpening = r2.finishResponse!.match;
    expect(finishedOpening.canWatch).toBe(true);
    expect(finishedOpening.rounds).toHaveLength(2);
    const selfLogR1 =
      finishedOpening.rounds[0]!.p1.userId === selfId
        ? finishedOpening.rounds[0]!.p1
        : finishedOpening.rounds[0]!.p2;
    expect(selfLogR1.offsetsMs.length).toBe(session.roundsData[0]!.sequence.length);

    // After winning Opening A, user moves to Winners' Match (unplayed, NOT simulated!)
    const afterOpen = await localStore.getCupState(dayKey);
    expect(countRealHumanMatchesPlayed(afterOpen, selfId)).toBe(1);
    expect(afterOpen.champion).toBeNull();
    expect(afterOpen.viewerActiveMatch?.roundKind).toBe('group-winners');
    expect(afterOpen.viewerActiveMatch?.status).toBe('open');

    // Play Winners' Match Bo3 -> advances to Playoff Semifinal, which MUST stay unplayed (no MAX_SAFE_INTEGER forfeit!)
    const winSession = await localStore.startCupMatch(afterOpen.viewerActiveMatch!.matchId, dayKey);
    await playCupRoundWin(winSession.match.matchId, 1, winSession.roundsData[0]!.sequence);
    const winR2 = await playCupRoundWin(winSession.match.matchId, 2, winSession.roundsData[1]!.sequence);
    expect(winR2.finished).toBe(true);

    const afterGroups = await localStore.getCupState(dayKey);
    expect(afterGroups.champion).toBeNull();
    expect(afterGroups.viewerActiveMatch).not.toBeNull();
    expect(afterGroups.viewerActiveMatch!.roundKind).toBe('semis');
    expect(afterGroups.viewerActiveMatch!.status).toBe('open');
    expect(countRealHumanMatchesPlayed(afterGroups, selfId)).toBe(2);

    // Play Semifinal Bo3 -> advances to Bo5 Grand Final, which requires 3 real wins
    const semiSession = await localStore.startCupMatch(afterGroups.viewerActiveMatch!.matchId, dayKey);
    await playCupRoundWin(semiSession.match.matchId, 1, semiSession.roundsData[0]!.sequence);
    await playCupRoundWin(semiSession.match.matchId, 2, semiSession.roundsData[1]!.sequence);

    const beforeFinal = await localStore.getCupState(dayKey);
    expect(beforeFinal.champion).toBeNull();
    expect(beforeFinal.viewerActiveMatch?.roundKind).toBe('final');
    expect(beforeFinal.viewerActiveMatch?.seriesFormat).toBe(5);
    expect(getCupWinsNeeded(beforeFinal.viewerActiveMatch!.seriesFormat)).toBe(3);

    // Grand Final Bo5: winning 2 rounds is NOT finished yet — needs 3 real wins!
    const finalSession = await localStore.startCupMatch(beforeFinal.viewerActiveMatch!.matchId, dayKey);
    const f1 = await playCupRoundWin(finalSession.match.matchId, 1, finalSession.roundsData[0]!.sequence);
    expect(f1.finished).toBe(false);
    const f2 = await playCupRoundWin(finalSession.match.matchId, 2, finalSession.roundsData[1]!.sequence);
    expect(f2.finished).toBe(false);
    const f3 = await playCupRoundWin(finalSession.match.matchId, 3, finalSession.roundsData[2]!.sequence);
    expect(f3.finished).toBe(true);
    expect(f3.finishResponse?.isChampion).toBe(true);
    expect(f3.finishResponse?.match.canWatch).toBe(true);
    expect(f3.finishResponse?.match.rounds).toHaveLength(3);

    const afterFinal = await localStore.getCupState(dayKey);
    expect(afterFinal.champion?.userId).toBe(selfId);
    expect(countRealHumanMatchesPlayed(afterFinal, selfId)).toBe(4);
  });

  it('marks missed window as a No-show loss and repairs fake Cup results while keeping real opening win', () => {
    const dayKey = '2026-12-07';
    const { groups, bracketSize } = buildInitialCupGroups({
      dayKey,
      humans: [makeHuman('u1', 'DesktopHero', 1300)],
    });
    const sittings: Record<string, CupSittingRecord> = {};
    const openA = groups[0]!.matches[0];

    // No-show is a forfeit loss, never a win
    const noShow = applyMatchForfeit(openA);
    expect(noShow.forfeitReason).toBe('no-show-p1');
    expect(noShow.winnerUserId).toBe(openA.p2!.userId);
    expect(getCupGroupStandings(groups[0]!)['u1']).toEqual({ wins: 0, losses: 0, played: 0 });

    // Build corrupt state with real opening win + fake Winners' & Final auto-wins
    const realOpeningWin: CupMatch = {
      ...openA,
      status: 'finished',
      winnerUserId: 'u1',
      scores: { u1: 2, [openA.p2!.userId]: 0 },
      playedBy: ['u1', openA.p2!.userId],
      rounds: makeFakePlayedRounds(openA, 'u1', 2),
      canWatch: true,
    };
    const stepped = resolveGslGroupStep({
      group: {
        ...groups[0]!,
        matches: [
          realOpeningWin,
          groups[0]!.matches[1],
          groups[0]!.matches[2],
          groups[0]!.matches[3],
          groups[0]!.matches[4],
        ],
      },
      forceCloseForfeits: false,
      bestHumanMsToday: 4000,
      sittings,
    });
    const fakeWinners: CupMatch = {
      ...stepped.matches[2],
      status: 'finished',
      winnerUserId: 'u1',
      scores: { u1: 2, [stepped.matches[2].p2!.userId]: 0 },
      forfeitReason: 'double-no-show-seed',
      playedBy: [],
      rounds: [],
      canWatch: false,
    };
    expect(isFakeHumanCupMatch(fakeWinners)).toBe(true);

    const botGroupB = resolveGslGroupStep({
      group: groups[1]!,
      forceCloseForfeits: false,
      bestHumanMsToday: 4000,
      sittings,
    });
    const playoffs = createPlayoffScaffold(dayKey, bracketSize);
    const fakeFinal: CupMatch = {
      ...playoffs.find((m) => m.roundKind === 'final')!,
      p1: openA.p1,
      p2: botGroupB.participants[0]!,
      status: 'finished',
      winnerUserId: 'u1',
      scores: { u1: 3, [botGroupB.participants[0]!.userId]: 0 },
      forfeitReason: 'double-no-show-seed',
      playedBy: [],
      rounds: [],
      canWatch: false,
    };

    const repaired = repairFakeHumanCupState({
      dayKey,
      bracketSize,
      groups: [
        {
          ...stepped,
          matches: [
            realOpeningWin,
            stepped.matches[1],
            fakeWinners,
            stepped.matches[3],
            stepped.matches[4],
          ],
          firstSeedUserId: 'u1',
        },
        botGroupB,
      ],
      playoffMatches: playoffs.map((m) => (m.roundKind === 'final' ? fakeFinal : m)),
      sittings,
      champion: openA.p1,
      bestHumanMsToday: 4000,
    });

    expect(repaired.repaired).toBe(true);
    expect(repaired.champion).toBeNull();
    expect(repaired.groups[0]!.matches[0].status).toBe('finished');
    expect(repaired.groups[0]!.matches[0].canWatch).toBe(true);
    expect(repaired.groups[0]!.matches[2].status).toBe('open');
    expect(repaired.groups[0]!.matches[2].winnerUserId).toBeNull();
    expect(
      countRealHumanMatchesPlayed(
        { groups: repaired.groups, playoffMatches: repaired.playoffMatches },
        'u1'
      )
    ).toBe(1);

    const pf = resolvePlayoffBracketStep({
      groups: repaired.groups,
      playoffMatches: repaired.playoffMatches,
      bracketSize,
      nowMs: Date.UTC(2026, 11, 8, 0, 0),
      bestHumanMsToday: 4000,
      sittings,
      forceCloseForfeits: false,
    });
    expect(pf.champion).toBeNull();
  });
});

describe('Bug 11 (Desktop): Today 1v1 auto-matches bot at 10s, counts on Top 3, Cancel leaves cleanly', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T10:00:00Z'));
  });

  afterEach(async () => {
    vi.useRealTimers();
    await localStore.leaveQueue();
  });

  it('auto-matches Today 1v1 at 10s with no bot-available offer, enters ready-check, and counts win on Top 3 (no bots in Top 3)', async () => {
    const q0 = await localStore.joinQueue('duel-daily', { away: false });
    expect(q0.status).toBe('queued');

    // At 6s and 9.9s, Today's 1v1 stays queued — NEVER returns 'bot-available' offer screen
    vi.advanceTimersByTime(6000);
    const q6 = await localStore.getQueueStatus({ away: false });
    expect(q6.status).toBe('queued');

    vi.advanceTimersByTime(3900);
    const q99 = await localStore.getQueueStatus({ away: false });
    expect(q99.status).toBe('queued');

    // At 10s, auto-matches a balanced Smart Bot as an official daily 1v1 (unrankedBotFallback = false)
    vi.advanceTimersByTime(100);
    const matched = await localStore.getQueueStatus({ away: false });
    expect(matched.status).toBe('matched');
    expect(matched.match).toBeDefined();
    const match = matched.match!;
    expect(match.mode).toBe('duel-daily');
    expect(match.unrankedBotFallback).toBe(false);
    expect(match.status).toBe('ready-check');
    expect(match.players.some((p) => p.isBot)).toBe(true);

    // Human presses Start -> countdown starts -> play rounds to win the match
    const readyRes = await localStore.readyMatch(match.matchId);
    expect(readyRes.match.status).toBe('countdown');
    vi.advanceTimersByTime(LIVE_MATCH_CONFIG.readyCountdownMs + 100);

    let currentMatch = (await localStore.getMatchState(match.matchId)).match;
    const neededWins = Math.ceil(currentMatch.seriesFormat / 2);
    for (let r = 1; r <= neededWins; r++) {
      const roundKeyLog = makeFastValidKeyLog(currentMatch.sequence, 105);
      const totalMs = roundKeyLog[roundKeyLog.length - 1]![1];
      const waitUntilRaceStart = Math.max(0, currentMatch.roundStartAt - Date.now());
      vi.advanceTimersByTime(waitUntilRaceStart + totalMs + 120);
      const fin = await localStore.finishMatchRound({
        matchId: currentMatch.matchId,
        round: currentMatch.currentRound,
        keyLog: roundKeyLog,
        mistakes: 0,
        falseStarted: false,
        timedOut: false,
        inputMode: 'pointer',
      });
      currentMatch = fin.match;
      if (currentMatch.status === 'round-over') {
        await localStore.readyMatch(currentMatch.matchId);
        vi.advanceTimersByTime(LIVE_MATCH_CONFIG.interRoundBreakMs + LIVE_MATCH_CONFIG.readyCountdownMs + 100);
        currentMatch = (await localStore.getMatchState(currentMatch.matchId)).match;
      }
    }

    expect(currentMatch.status).toBe('finished');
    const init = await localStore.getInit();
    const today1v1Board = init.boards['today-1v1'];
    expect(today1v1Board.rows.length).toBeGreaterThanOrEqual(1);
    expect(today1v1Board.rows[0]?.userId).toBe(init.profile.userId);
    expect(today1v1Board.rows.every((r) => !r.userId.startsWith('bot:'))).toBe(true);
    expect(init.profile.streak).toBeGreaterThanOrEqual(1);
  });

  it('leaves queue cleanly when Cancel is clicked before 10s', async () => {
    const q0 = await localStore.joinQueue('duel-daily', { away: false });
    expect(q0.status).toBe('queued');

    vi.advanceTimersByTime(4000);
    await localStore.leaveQueue();

    vi.advanceTimersByTime(MATCHMAKING_CONFIG.botFallbackWaitMs);
    const afterCancel = await localStore.getQueueStatus({ away: false });
    expect(afterCancel.status).toBe('idle');
    expect(afterCancel.match).toBeUndefined();
  });

  it('has zero practice-bot offer screen for Today 1v1 and pairs humans before 10s in MatchmakerDO', () => {
    const modalSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/client/components/QueueAndFriendModal.tsx'),
      'utf8'
    );
    expect(modalSource).toContain("queue !== 'duel-daily'");
    expect(modalSource).not.toContain("'bot offer'");

    const arenaSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/client/views/ArenaView.tsx'),
      'utf8'
    );
    expect(arenaSource).not.toContain('practice vs bot');

    // Verify MatchmakerDO pairs a second human before 10s and never returns bot-available for duel-daily
    const matchmakerSource = fs.readFileSync(
      path.resolve(process.cwd(), 'server/src/MatchmakerDO.ts'),
      'utf8'
    );
    expect(matchmakerSource).toContain('this.findCompatibleOpponent(seeker, now)');
    expect(matchmakerSource).toContain('this.spawnHumanMatch(opponent, seeker, queue)');
    expect(matchmakerSource).toContain("waiter.queue !== 'duel-daily'");
  });
});
