import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCupMatchRoundsData,
  buildInitialCupGroups,
  computeCupBracketSizeForField,
  computeRealCupPhase,
  getCupParticipantTournamentStats,
  isCupMatchPlayableNow,
  MAX_CUP_BRACKET_HUMANS,
} from '../src/shared/cup';
import type { CupSittingRecord, KeyLogEntry } from '../src/shared/types';
import { localStore } from '../src/client/engine/localStore';
import { CupView } from '../src/client/components/CupView';
import { ResultView } from '../src/client/views/ResultView';

const ROOT = resolve(process.cwd());

function makeValidKeyLog(len = 26, stepMs = 135, firstMs = 150): KeyLogEntry[] {
  const log: KeyLogEntry[] = [];
  let t = firstMs;
  for (let i = 0; i < len; i++) {
    log.push([i, t, true]);
    t += stepMs;
  }
  return log;
}

describe('Daily Cup upgrade — phases, realistic bot ghosts, human contender ghosts, and UI integrity', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('allows joining and playing Cup at ANY hour of the day with accurate dynamic phase labels', async () => {
    // 14:30 UTC (past the old broken 12:00 UTC group cutoff!)
    vi.setSystemTime(Date.UTC(2026, 11, 21, 14, 30, 0));
    const dayKey = '2026-12-21';

    const beforeJoin = await localStore.getCupState(dayKey);
    expect(beforeJoin.phase).toBe('joining');
    expect(beforeJoin.canJoin).toBe(true);
    expect(beforeJoin.bracketSize).toBe(4);

    const joined = await localStore.joinCup(dayKey);
    expect(joined.joined).toBe(true);
    expect(joined.bracketSize).toBe(4);
    expect(joined.phase).toBe('groups');
    expect(joined.viewerActiveMatch).not.toBeNull();
    expect(isCupMatchPlayableNow(joined.viewerActiveMatch, (await localStore.getInit()).profile.userId)).toBe(true);

    // Also verify early morning 01:00 UTC (before old 06:00 UTC group open) is immediately playable
    vi.setSystemTime(Date.UTC(2026, 11, 22, 1, 0, 0));
    const morningJoin = await localStore.joinCup('2026-12-22');
    const selfId = (await localStore.getInit()).profile.userId;
    expect(isCupMatchPlayableNow(morningJoin.viewerActiveMatch, selfId)).toBe(true);
  });

  it('tracks accurate semis/final phases, imperfect bot mistakes, and human contender replay ghosts', async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 23, 15, 0, 0));
    const dayKey = '2026-12-23';
    const joined = await localStore.joinCup(dayKey);

    const playMatchWin = async (matchId: string, winsTarget: number) => {
      const session = await localStore.startCupMatch(matchId, dayKey);
      expect(session.opponentSource).toBe('bot-ghost');
      // Realistic calibrated bot has natural variance / mistakes in at least one round or accuracy <= 100
      expect(session.roundsData.every((r) => typeof r.ghost.mistakes === 'number')).toBe(true);
      expect(session.roundsData.some((r) => (r.ghost.mistakes ?? 0) >= 1)).toBe(true);

      let lastRes: Awaited<ReturnType<typeof localStore.finishCupRound>> | null = null;
      for (let round = 1; round <= winsTarget; round++) {
        const started = await localStore.startCupRound(matchId, round, dayKey);
        const kl = makeValidKeyLog(started.session.roundsData[round - 1]!.sequence.length, 100, 110);
        const totalMs = kl[kl.length - 1]![1];
        const waitMs = Math.max(0, (started.session.roundStartAt ?? Date.now()) - Date.now());
        vi.advanceTimersByTime(waitMs + totalMs + 100);
        lastRes = await localStore.finishCupRound({
          dayKey,
          matchId,
          round,
          keyLog: kl,
          falseStarted: false,
          timedOut: false,
        });
      }
      return lastRes!;
    };

    // Win Opening A & Winners' Match -> reach Semifinals (phase MUST be 'semis', not 'quarters'!)
    const openingMatchId = joined.viewerActiveMatch!.matchId;
    const rOpen = await playMatchWin(openingMatchId, 2);
    expect(rOpen.finishResponse?.seriesWon).toBe(true);
    // Re-starting an already finished match must reject; duplicate round finish must be idempotent
    await expect(localStore.startCupMatch(openingMatchId, dayKey)).rejects.toThrow(/already finished/i);
    const dupFin = await localStore.finishCupRound({
      dayKey,
      matchId: openingMatchId,
      round: 2,
      keyLog: makeValidKeyLog(26, 100, 110),
      falseStarted: false,
      timedOut: false,
    });
    expect(dupFin.finished).toBe(true);
    expect(dupFin.session.playerScore).toBe(2);

    const stateAfterOpen = await localStore.getCupState(dayKey);
    const rWin = await playMatchWin(stateAfterOpen.viewerActiveMatch!.matchId, 2);
    expect(rWin.finishResponse?.cup.phase).toBe('semis');

    // Win Semifinals -> reach Grand Final (phase MUST be 'final', not 'quarters'!)
    const rSemi = await playMatchWin(rWin.finishResponse!.cup.viewerActiveMatch!.matchId, 2);
    expect(rSemi.finishResponse?.cup.phase).toBe('final');

    // Win Bo5 Grand Final -> finished & Champion!
    const rFinal = await playMatchWin(rSemi.finishResponse!.cup.viewerActiveMatch!.matchId, 3);
    expect(rFinal.finishResponse?.isChampion).toBe(true);
    expect(rFinal.finishResponse?.cup.phase).toBe('finished');
    expect(rFinal.finishResponse?.cup.dailyStandings?.[0]?.stageLabel).toBe('Champion');
  });

  it('replays a real human sitting directly when buildCupMatchRoundsData receives a human CupSittingRecord', () => {
    const dayKey = '2026-12-12';
    const { groups } = buildInitialCupGroups({
      dayKey,
      humans: [
        { userId: 'u1', username: 'Contender1', avatarUrl: null, countryCode: 'US', rating: 1400, isBot: false },
        { userId: 'u2', username: 'Contender2', avatarUrl: null, countryCode: 'GB', rating: 1380, isBot: false },
      ],
    });
    const match = groups[0]!.matches[0];
    const offsets = Array.from({ length: 26 }, (_, i) => (i + 1) * 165);
    const humanSitting: CupSittingRecord = {
      userId: 'u2',
      submittedAt: Date.now(),
      rounds: [1, 2, 3].map((roundNumber) => ({
        roundNumber,
        timeMs: 4290 + roundNumber * 15,
        completed: true,
        cursor: 26,
        mistakes: 1,
        accuracyPct: 96.3,
        offsetsMs: offsets,
        keyLog: offsets.map((t, idx) => [idx, t, true] as const),
      })),
    };

    const built = buildCupMatchRoundsData({
      dayKey,
      match,
      opponent: {
        userId: 'u2',
        username: 'Contender2',
        avatarUrl: null,
        rating: 1380,
        seed: 2,
        isBot: false,
      },
      bestHumanMsToday: 4290,
      opponentSitting: humanSitting,
    });

    expect(built.opponentSource).toBe('human-ghost');
    expect(built.roundsData).toHaveLength(3);
    expect(built.roundsData[0]!.ghost.isBot).toBe(false);
    expect(built.roundsData[0]!.ghost.totalMs).toBe(4305);
    expect(built.roundsData[0]!.ghost.mistakes).toBe(1);
    expect(built.roundsData[0]!.ghost.offsetsMs).toEqual(offsets);

    const stats = getCupParticipantTournamentStats(
      { champion: null, groups, playoffMatches: [] },
      'u1'
    );
    expect(stats.stageLabel).toBe('Groups');

    const computed = computeRealCupPhase({
      joined: true,
      champion: null,
      viewerActiveMatch: { ...match, roundKind: 'final' },
      groups,
      playoffMatches: [],
      bracketSize: 4,
    });
    expect(computed.phase).toBe('final');
  });

  it('removes duplicate close buttons, legacy copy, and outdated Cup window-lock wording across UIs', () => {
    const cupWatchSrc = readFileSync(resolve(ROOT, 'src/client/components/CupWatchModal.tsx'), 'utf8');
    expect(cupWatchSrc.match(/aria-label="Close/g)?.length ?? 0).toBe(1);

    const ceremonySrc = readFileSync(resolve(ROOT, 'src/client/components/CupCeremonyModal.tsx'), 'utf8');
    expect(ceremonySrc).not.toContain('Pinned Results');
    expect(ceremonySrc).not.toContain('Share Trophy to Comments');
    expect(ceremonySrc).not.toContain('pinned results comment');

    const resultSrc = readFileSync(resolve(ROOT, 'src/client/views/ResultView.tsx'), 'utf8');
    expect(resultSrc).not.toContain('Cup Champ Flair');
    expect(resultSrc.indexOf('response.seriesWon === true')).toBeLessThan(
      resultSrc.indexOf("response.playedFirst")
    );

    const careerSrc = readFileSync(resolve(ROOT, 'src/client/components/CareerView.tsx'), 'utf8');
    expect(careerSrc).not.toContain('!challenge');

    const settingsSrc = readFileSync(resolve(ROOT, 'src/client/components/SettingsModal.tsx'), 'utf8');
    expect(settingsSrc).not.toContain('as flair');

    const homeSrc = readFileSync(resolve(ROOT, 'src/client/views/HomeView.tsx'), 'utf8');
    expect(homeSrc).toContain('isCupMatchPlayableNow');
    expect(homeSrc).toContain('px-2 md:hidden');

    const siteSrc = readFileSync(resolve(ROOT, 'src/client/views/WebsiteLandingView.tsx'), 'utf8');
    expect(siteSrc).toContain('3D Skins Studio');
    expect(siteSrc).toContain('Async Ghost Daily Cup');
  });

  it('preserves authentic DNF human sittings and fixes eliminated CupView stepper + ResultView headline', async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 24, 16, 0, 0));
    const dayKey = '2026-12-24';

    // 1. DNF human contender sitting must stay DNF (never coerced into 12s/30s completed ghost)
    const { groups } = buildInitialCupGroups({
      dayKey,
      humans: [
        { userId: 'u1', username: 'Contender1', avatarUrl: null, countryCode: 'US', rating: 1400, isBot: false },
        { userId: 'u2', username: 'Contender2', avatarUrl: null, countryCode: 'GB', rating: 1380, isBot: false },
      ],
    });
    const match = groups[0]!.matches[0];
    const dnfOffsets = Array.from({ length: 8 }, (_, i) => (i + 1) * 210);
    const dnfSitting: CupSittingRecord = {
      userId: 'u2',
      submittedAt: Date.now(),
      rounds: [
        {
          roundNumber: 1,
          timeMs: null,
          completed: false,
          cursor: 8,
          mistakes: 2,
          accuracyPct: 80,
          offsetsMs: dnfOffsets,
          keyLog: dnfOffsets.map((t, idx) => [idx, t, true] as const),
        },
      ],
    };

    const builtDnf = buildCupMatchRoundsData({
      dayKey,
      match,
      opponent: { userId: 'u2', username: 'Contender2', avatarUrl: null, rating: 1380, seed: 2, isBot: false },
      bestHumanMsToday: 4200,
      opponentSitting: dnfSitting,
    });
    expect(builtDnf.opponentSource).toBe('human-ghost');
    expect(builtDnf.opponentTargetMs).toBeUndefined();
    expect(builtDnf.roundsData[0]!.ghost.completed).toBe(false);
    expect(builtDnf.roundsData[0]!.ghost.cursor).toBe(8);
    expect(builtDnf.roundsData[0]!.ghost.offsetsMs).toEqual(dnfOffsets);
    expect(builtDnf.roundsData[2]!.ghost.completed).toBe(false);
    expect(builtDnf.roundsData[2]!.ghost.cursor).toBe(8);

    // 2. Unjoined CupView hides empty bracket toggle
    const unjoined = await localStore.getCupState(dayKey);
    const profile = (await localStore.getInit()).profile;
    const unjoinedHtml = renderToStaticMarkup(
      React.createElement(CupView, {
        cup: unjoined,
        profile,
        loggedIn: true,
        joining: false,
        startingMatch: false,
        refreshing: false,
        onRequireLogin: () => undefined,
        onJoinCup: () => undefined,
        onRefresh: () => undefined,
        onPlayMatch: () => undefined,
        onOpenWatchModal: () => undefined,
      })
    );
    expect(unjoinedHtml).not.toContain('cup-bracket-toggle');

    // 3. Eliminated player in Groups + bots finish tournament -> stepper must show 'Eliminated' & ResultView keeps 'Eliminated (0–2)'
    const joined = await localStore.joinCup(dayKey);
    const loseMatch = async (matchId: string) => {
      const started = await localStore.startCupMatch(matchId, dayKey);
      let res: Awaited<ReturnType<typeof localStore.finishCupRound>> | null = null;
      for (let r = 1; r <= 2; r++) {
        const sr = await localStore.startCupRound(matchId, r, dayKey);
        const waitMs = Math.max(0, (sr.session.roundStartAt ?? Date.now()) - Date.now());
        vi.advanceTimersByTime(waitMs + started.limitMs + 200);
        res = await localStore.finishCupRound({
          dayKey,
          matchId,
          round: r,
          keyLog: [],
          falseStarted: false,
          timedOut: true,
        });
      }
      return res!;
    };

    const r1 = await loseMatch(joined.viewerActiveMatch!.matchId);
    expect(r1.finishResponse?.seriesWon).toBe(false);
    // Losing GSL Opening drops to Elimination — ResultView must NOT label it 'Eliminated'
    const lowerDropHtml = renderToStaticMarkup(
      React.createElement(ResultView, {
        result: {
          kind: 'cup',
          response: r1.finishResponse!,
          viewer: profile,
          postNumber: 1,
          bestSplitMs: 0,
          avgAccuracyPct: 0,
        },
        theme: 'dark',
        audioProfile: 'classic',
        onPlayAgain: () => undefined,
        onOpenBoards: () => undefined,
        onBackHome: () => undefined,
      })
    );
    expect(lowerDropHtml).toContain('Match Lost (0–2)');
    expect(lowerDropHtml).not.toContain('Eliminated (0–2)');

    const afterElim = await loseMatch(r1.finishResponse!.cup.viewerActiveMatch!.matchId);
    expect(afterElim.finishResponse?.seriesWon).toBe(false);
    expect(afterElim.finishResponse?.cup.viewerEliminated).toBe(true);
    expect(afterElim.finishResponse?.cup.phase).toBe('finished');
    expect(afterElim.finishResponse?.botTookCup).toBe(true);

    const elimCupHtml = renderToStaticMarkup(
      React.createElement(CupView, {
        cup: afterElim.finishResponse!.cup,
        profile,
        loggedIn: true,
        joining: false,
        startingMatch: false,
        refreshing: false,
        onRequireLogin: () => undefined,
        onJoinCup: () => undefined,
        onRefresh: () => undefined,
        onPlayMatch: () => undefined,
        onOpenWatchModal: () => undefined,
      })
    );
    expect(elimCupHtml).toContain('Eliminated');
    expect(elimCupHtml).not.toContain('>Qualified<');

    const elimResultHtml = renderToStaticMarkup(
      React.createElement(ResultView, {
        result: {
          kind: 'cup',
          response: afterElim.finishResponse!,
          viewer: profile,
          postNumber: 1,
          bestSplitMs: 0,
          avgAccuracyPct: 0,
        },
        theme: 'dark',
        audioProfile: 'classic',
        onPlayAgain: () => undefined,
        onOpenBoards: () => undefined,
        onBackHome: () => undefined,
      })
    );
    expect(elimResultHtml).toContain('Eliminated (0–2)');
    expect(elimResultHtml).toContain('The bots took the Cup today');

    // 4. Verify server CupDO & modal structural hardening
    const cupDoSrc = readFileSync(resolve(ROOT, 'server/src/CupDO.ts'), 'utf8');
    expect(cupDoSrc).toContain('This Cup match has already finished.');
    expect(cupDoSrc).toContain("'/match/abandon'");
    expect(cupDoSrc).toContain('CREATE TABLE IF NOT EXISTS cup_entrants');
    expect(cupDoSrc).toContain('CREATE TABLE IF NOT EXISTS cup_brackets');
    expect(cupDoSrc).toContain('CREATE TABLE IF NOT EXISTS cup_sittings');
    expect(cupDoSrc).toContain('MAX_CUP_BRACKET_HUMANS');
    const ceremonySrc = readFileSync(resolve(ROOT, 'src/client/components/CupCeremonyModal.tsx'), 'utf8');
    expect(ceremonySrc).toContain('createPortal');
    expect(ceremonySrc).toContain('max-h-[92dvh]');
    const arenaSrc = readFileSync(resolve(ROOT, 'src/client/views/ArenaView.tsx'), 'utf8');
    expect(arenaSrc).toContain('data-testid="cup-ready-card"');
  });

  it('scales Cup brackets dynamically 8 -> 16 -> 32 slots and handles 1,000+ contenders without capping entries', () => {
    expect(MAX_CUP_BRACKET_HUMANS).toBe(32);
    expect(computeCupBracketSizeForField(1)).toBe(4);
    expect(computeCupBracketSizeForField(8)).toBe(4);
    expect(computeCupBracketSizeForField(9)).toBe(8);
    expect(computeCupBracketSizeForField(16)).toBe(8);
    expect(computeCupBracketSizeForField(17)).toBe(16);
    expect(computeCupBracketSizeForField(1000)).toBe(16);

    // 12 humans -> 4 groups (16-player GSL bracket, bracketSize = 8 -> QF -> SF -> GF)
    const humans12 = Array.from({ length: 12 }, (_, i) => ({
      userId: `h_${i}`,
      username: `Racer${i}`,
      avatarUrl: null,
      rating: 1100 - i,
      isBot: false,
    }));
    const built16 = buildInitialCupGroups({ dayKey: '2026-12-22', humans: humans12 });
    expect(built16.bracketSize).toBe(8);
    expect(built16.groups).toHaveLength(4);
    expect(built16.groups.every((g) => g.participants.length === 4)).toBe(true);

    // 120 humans -> capped at 8 groups of 4 (32-player R16 -> QF -> SF -> GF), caller pinned
    const humans120 = Array.from({ length: 120 }, (_, i) => ({
      userId: `h120_${i}`,
      username: `Contender${i}`,
      avatarUrl: null,
      rating: 1500 - i,
      isBot: false,
    }));
    const built32 = buildInitialCupGroups({ dayKey: '2026-12-22', humans: humans120 });
    expect(built32.bracketSize).toBe(16);
    expect(built32.groups).toHaveLength(8);
    expect(built32.groups.every((g) => g.participants.length === 4)).toBe(true);
    expect(built32.groups.flatMap((g) => g.participants).some((p) => p.userId === 'h120_0')).toBe(true);

    // CupView SSR renders 32-player R16-SF detail, Show Top 50, and pinned rank beyond Top 10
    const standings = Array.from({ length: 51 }, (_, i) => ({
      rank: i === 50 ? 412 : i + 1,
      userId: i === 50 ? 'self_user' : `u_${i}`,
      username: i === 50 ? 'Viewer412' : `Peer${i}`,
      avatarUrl: null,
      rating: 1200,
      stageLabel: 'Final',
      stageRank: 3,
      wins: 1,
      losses: 0,
      bestSplitMs: 9000 + i * 10,
      isChampion: i === 0,
      isBot: false,
      isCurrentUser: i === 50,
    }));
    const mockCup = {
      dayKey: '2026-12-22',
      serverNow: Date.now(),
      phase: 'joining' as const,
      phaseLabel: 'Open Anytime',
      bracketSize: 16 as const,
      entrants: [],
      groups: [],
      playoffMatches: [],
      windows: [],
      joined: false,
      canJoin: true,
      viewerActiveMatch: null,
      viewerEliminated: false,
      champion: null,
      yesterdayChampion: null,
      grandFinalReadyToWatch: false,
      grandFinalMatchId: null,
      humanEntrantCount: 1000,
      dailyStandings: standings,
    };
    const html32 = renderToStaticMarkup(
      React.createElement(CupView, {
        cup: mockCup,
        profile: {
          userId: 'self_user',
          username: 'Viewer412',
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
          cupWins: 0,
          cupPodiums: 0,
          letterStats: {},
          createdAt: 0,
        },
        loggedIn: true,
        joining: false,
        startingMatch: false,
        refreshing: false,
        onRequireLogin: () => undefined,
        onJoinCup: () => undefined,
        onRefresh: () => undefined,
        onPlayMatch: () => undefined,
        onOpenWatchModal: () => undefined,
      })
    );
    expect(html32).toContain('32-player GSL');
    expect(html32).toContain('R16–SF Bo3');
    expect(html32).toContain('Show Top 50 (1000 total)');
    expect(html32).toContain('#412');
    expect(html32).toContain('Viewer412');
  });
});
