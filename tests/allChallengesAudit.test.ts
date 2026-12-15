import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDailyMetadata, formatUtcDayKeyFromDate, parseDayKeyToUtcMs } from '../src/shared/calendar';
import { RULE_REGISTRY, SOLO_RULES, DUEL_RULES, TWIST_RULES, CUSTOM_RULES, generateSequenceForRule, getRuleById } from '../src/shared/rules';
import { getTwistForDay } from '../src/shared/twists';
import { computeEloHandicapMsByUser, resolveRoundOutcome } from '../src/shared/scoring';
import { generateSequenceForMatchRound } from '../server/src/matchHelpers';
import { resolveRoundResultVoiceCategory, resolveRuleExplainerClipId } from '../src/shared/voices';
import MANIFEST from '../public/audio/voice/manifest.json';
import { resolveResultVoicePriority } from '../src/client/engine/soundEngine';
import { localStore } from '../src/client/engine/localStore';
import { HomeView } from '../src/client/views/HomeView';
import { DEFAULT_SETTINGS } from '../src/client/hooks/useUiPrefs';
import { ResultView } from '../src/client/views/ResultView';
import type { KeyLogEntry } from '../src/shared/types';

function findDayForRule(mode: 'solo' | 'duel', ruleId: string, startDay = '2026-12-01'): string {
  for (let i = 0; i < 60; i++) {
    const dk = formatUtcDayKeyFromDate(new Date(parseDayKeyToUtcMs(startDay) + i * 86_400_000));
    const meta = getDailyMetadata(dk);
    if (mode === 'solo' && meta.solo.ruleId === ruleId) return dk;
    if (mode === 'duel' && meta.duel.ruleId === ruleId) return dk;
  }
  throw new Error(`No day found for ${mode}:${ruleId}`);
}

function makeTimedKeyLog(length: number, stepMs: number, mistakes = 0, startMs = 150): KeyLogEntry[] {
  const out: KeyLogEntry[] = [];
  let t = startMs;
  for (let i = 0; i < length; i++) {
    if (i > 0 && i <= mistakes) {
      out.push([i, t, false]);
      t += 300;
    }
    out.push([i, t, true]);
    t += stepMs;
  }
  return out;
}

describe('All Challenges & Voiceover Audit Suite (Phase 1 Red-Capable)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('Countdown Sprint completes & scores highest letter count in 10s instead of failing as NOT FINISHED 47/104', async () => {
    const dayKey = findDayForRule('solo', 'solo:countdown-sprint', '2026-12-10');
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${dayKey}T12:00:00Z`));
    const init = await localStore.getInit();
    expect(init.daily.solo.ruleId).toBe('solo:countdown-sprint');

    const started = await localStore.startRace({ mode: 'solo-daily', dayKey });
    await localStore.triggerRaceGo(started.raceId);

    // Must allow typing cleanly past 104 letters (e.g. 120+ cycling A-Z)
    expect(started.sequence.length).toBeGreaterThanOrEqual(130);

    // Realistic player types 47 valid letters (A..Z = 26 + A..U = 21) in 10s
    const keyLog47 = makeTimedKeyLog(47, 195, 2, 200);
    const finishRes = await localStore.finishSoloRace({
      raceId: started.raceId,
      mode: 'solo-daily',
      keyLog: keyLog47,
      mistakes: 2,
      falseStarted: false,
      timedOut: true,
    });

    expect(finishRes.accepted).toBe(true);
    expect(finishRes.completed).toBe(true);
    expect(finishRes.passed).toBe(true);
    expect(finishRes.reachedIndex).toBe(47);
    expect(finishRes.lettersCount).toBe(47);
    expect(finishRes.ghostsTotal).toBe(0);
    expect(finishRes.profile.sprintPbMs).toBeNull();

    // Board & SoloStatus record 47 letters, NOT 47ms and NOT sprintPbMs=47
    const postInit = await localStore.getInit();
    expect(postInit.soloStatus.completed).toBe(true);
    expect(postInit.boards['today-solo'].currentUserRow?.score).toBe(47);
    expect(postInit.boards['today-solo'].currentUserRow?.displayValue).toBe('47 letters');

    // UI SSR: ResultView & HomeView display 47 letters cleanly without "Not Finished" or "104 letters"
    const resultHtml = renderToStaticMarkup(
      React.createElement(ResultView, {
        result: {
          kind: 'solo',
          mode: 'solo-daily',
          challengeName: started.challengeName,
          data: finishRes,
          dayKey,
          postNumber: started.postNumber,
          sequence: started.sequence,
          keyLog: keyLog47,
          viewer: finishRes.profile,
        },
        soundMuted: true,
        musicEnabled: false,
        audioProfile: 'mute',
        theme: 'dark',
        onToggleSound: () => undefined,
        onToggleMusic: () => undefined,
        onToggleTheme: () => undefined,
        onPlayAgain: () => undefined,
        onOpenBoards: () => undefined,
        onBackHome: () => undefined,
      })
    );
    expect(resultHtml).toContain('47 letters');
    expect(resultHtml).not.toContain('Not Finished');
    expect(resultHtml).not.toContain('47 / 104');
    expect(resultHtml).not.toContain('You beat 0 of 1 ghosts');

    // Voiceover must celebrate rather than roast as solo fail!
    const voicePick = resolveResultVoicePriority({
      tookRank1: finishRes.tookRank1Today,
      enteredTop5: finishRes.enteredTop5Today,
      isNewPb: finishRes.isNewPb,
      soloFailed: !finishRes.passed || !finishRes.completed,
      keptStreak: finishRes.streak,
    });
    expect(voicePick?.category).not.toBe('roast_solo_fail');

    const homeHtml = renderToStaticMarkup(
      React.createElement(HomeView, {
        init: postInit,
        cup: postInit.cup,
        cupLoading: false,
        cupJoining: false,
        cupStartingMatch: false,
        activeTab: 'today',
        onSelectTab: () => undefined,
        theme: 'dark',
        onToggleTheme: () => undefined,
        musicEnabled: false,
        onToggleMusic: () => undefined,
        soundMuted: true,
        onToggleSound: () => undefined,
        settings: DEFAULT_SETTINGS,
        audioProfile: 'mute',
        onUpdateSetting: () => undefined,
        onOpenSettings: () => undefined,
        onOpenHowToPlay: () => undefined,
        onUpdatePlayerName: async () => undefined,
        onOpenCountryPicker: () => undefined,
        onRefreshBoards: () => undefined,
        refreshingBoards: false,
        onRefreshCup: () => undefined,
        onJoinCup: () => undefined,
        onPlayCupMatch: () => undefined,
        onStartSoloDaily: () => undefined,
        onStartDuelDaily: () => undefined,
        onStartTwistDaily: () => undefined,
        onStartTrollDaily: () => undefined,
        onStartRanked: () => undefined,
        onOpenFriendDuel: () => undefined,
        onOpenMyChallenges: () => undefined,
        onStartSprint: () => undefined,
        onStartBotDojo: () => undefined,
        onRequireLogin: () => undefined,
        onTriggerFeature: (_f, act) => act(),
        onReplayFeatureExplainer: () => undefined,
      })
    );
    expect(homeHtml).toContain('10s blitz');
    expect(homeHtml).toContain('47 letters');
    expect(homeHtml).not.toContain('104 letters');
    expect(homeHtml).not.toContain('0.047s');
  });

  it('non-26-letter Solo (Skip Two = 9 letters) never corrupts 26-letter sprintPbMs in backfillLocalRecords', async () => {
    const skipDay = findDayForRule('solo', 'solo:skip-two', '2026-12-01');
    const started = await localStore.startRace({ mode: 'solo-daily', dayKey: skipDay });
    await localStore.triggerRaceGo(started.raceId);
    const res = await localStore.finishSoloRace({
      raceId: started.raceId,
      mode: 'solo-daily',
      keyLog: makeTimedKeyLog(9, 155, 0, 180), // ~1420ms raw for 9 letters
      mistakes: 0,
      falseStarted: false,
    });
    expect(res.passed).toBe(true);
    const init = await localStore.getInit();
    // 9 letters in ~1.4s scales to ~4.1s for 26 letters — MUST NOT become 1420ms raw PB!
    expect(init.profile.sprintPbMs).toBeGreaterThan(2500);
  });

  it('Half Blitz A–M 1v1 runs 13-letter Best of 3 rounds cleanly in localStore & matchHelpers without lying on Round 6/7 voice', async () => {
    const blitzDay = findDayForRule('duel', 'duel:half-blitz', '2026-12-01');
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${blitzDay}T12:00:00Z`));
    await localStore.joinQueue('duel-daily');
    const { match: start } = await localStore.acceptBotMatch();
    expect(start.seriesFormat).toBe(3);
    expect(start.sequence).toHaveLength(13);
    expect(start.sequence[0]).toBe('A');
    expect(start.sequence[12]).toBe('M');

    // Win Round 1 fast cleanly -> advance to Round 2
    const r2 = await localStore.finishMatchRound({
      matchId: start.matchId,
      round: 1,
      keyLog: makeTimedKeyLog(start.sequence.length, 140, 0, 120),
      mistakes: 0,
      falseStarted: false,
    });
    expect(r2.match.currentRound).toBe(2);
    expect(r2.match.sequence).toHaveLength(13);

    // Server matchHelpers also builds the exact 13-letter A->M round 2 sequence
    const serverR2 = generateSequenceForMatchRound(start, 2);
    expect(serverR2.sequence).toHaveLength(13);
    expect(serverR2.sequence.slice(0, 4)).toEqual(['A', 'B', 'C', 'D']);

    // Voice category for rounds 6 and 7 must NEVER claim "Round five"
    expect(resolveRoundResultVoiceCategory(6, 'win')).not.toBe('round_5_win');
    expect(resolveRoundResultVoiceCategory(7, 'lose')).not.toBe('round_5_lose');
  });

  it('Steal 1v1 actually gifts opponent free letters per mistake during round resolution', async () => {
    const stealDay = findDayForRule('duel', 'duel:steal', '2026-12-01');
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${stealDay}T12:00:00Z`));
    await localStore.joinQueue('duel-daily');
    const { match: start } = await localStore.acceptBotMatch();
    const botScheduleR1 = start.botSchedules![1]!;
    // Player finishes slightly faster on raw clock BUT makes 6 mistakes -> gifts opponent 6 free letters!
    const targetRawMs = Math.max(4000, botScheduleR1.totalMs - 400);
    const stepMs = Math.max(100, Math.floor((targetRawMs - 1800) / 26));
    const logWith6Mistakes = makeTimedKeyLog(26, stepMs, 6, 150);

    const done = await localStore.finishMatchRound({
      matchId: start.matchId,
      round: 1,
      keyLog: logWith6Mistakes,
      mistakes: 6,
      falseStarted: false,
    });
    const hist = done.match.roundHistory[0]!;
    expect(hist.winnerUserId).not.toBe(start.players[0].userId);
  });

  it('Handicap 1v1 applies Elo-balanced handicap pacing for underdog vs higher-rated rival', async () => {
    const hDay = findDayForRule('duel', 'duel:handicap', '2026-12-01');
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${hDay}T12:00:00Z`));
    await localStore.joinQueue('duel-daily');
    const { match: start } = await localStore.acceptBotMatch();
    expect(start.handicapEnabled).toBe(true);
    expect(start.handicapMsByUser).toBeDefined();
  });

  it('simulates all 46 canonical rules across Solo (16), 1v1 (10), Twist (10), Custom (7), Troll (1), Cup (1), and voiceover manifest', async () => {
    expect(RULE_REGISTRY).toHaveLength(46);
    expect(SOLO_RULES).toHaveLength(16);
    expect(DUEL_RULES).toHaveLength(10);
    expect(TWIST_RULES).toHaveLength(10);
    expect(CUSTOM_RULES).toHaveLength(7);
    expect(getRuleById('solo:countdown-sprint')?.countdownSprint).toBe(true);
    expect(generateSequenceForRule('solo:double-vowels')).toHaveLength(31);

    const manifestIds = new Set(MANIFEST.entries.filter((e) => e.available).map((e) => e.category));
    for (const rule of RULE_REGISTRY) {
      const seq = generateSequenceForRule(rule.ruleId, { seed: '2026-12-13:audit', roundNumber: 1 });
      expect(seq.length, `${rule.ruleId} generated empty sequence`).toBeGreaterThan(0);
      expect(seq.length, `${rule.ruleId} letterCount mismatch`).toBe(rule.letterCount);
      const clipId = resolveRuleExplainerClipId(rule.ruleId);
      expect(clipId, `${rule.ruleId} missing explainerClipId`).toBe(rule.explainerClipId);
      expect(manifestIds.has(clipId!), `${rule.ruleId} clip ${clipId} unavailable in manifest`).toBe(true);
    }

    // Play every Solo rule (all 16) end-to-end through localStore
    for (const rule of SOLO_RULES) {
      localStorage.clear();
      const dk = findDayForRule('solo', rule.ruleId, '2026-11-26');
      vi.useFakeTimers();
      vi.setSystemTime(new Date(`${dk}T12:00:00Z`));
      const started = await localStore.startRace({ mode: 'solo-daily', dayKey: dk });
      await localStore.triggerRaceGo(started.raceId);
      const len = rule.countdownSprint ? 47 : started.sequence.length;
      const keyLog = makeTimedKeyLog(len, 160, 0, 150);
      const res = await localStore.finishSoloRace({
        raceId: started.raceId,
        mode: 'solo-daily',
        keyLog,
        mistakes: 0,
        falseStarted: false,
        timedOut: Boolean(rule.countdownSprint),
        inputMode: rule.clickOnly || rule.mirrored ? 'pointer' : 'keyboard',
      });
      expect(res.accepted, `${rule.ruleId} rejected: ${res.reason}`).toBe(true);
      expect(res.passed, `${rule.ruleId} failed`).toBe(true);
    }

    // Verify Handicap & Steal round resolution mechanics directly
    const handicapMap = computeEloHandicapMsByUser([
      { userId: 'underdog', rating: 1000 },
      { userId: 'pro', rating: 1300 },
    ]);
    expect(handicapMap.underdog).toBe(1200);
    expect(handicapMap.pro).toBe(0);
    const handicapRes = resolveRoundOutcome(
      {
        userId: 'underdog',
        finished: true,
        validTimeMs: 7800,
        cursor: 26,
        mistakes: 0,
        accuracyPct: 100,
        forfeited: false,
        unverified: false,
        submittedAtMs: 8000,
      },
      {
        userId: 'pro',
        finished: true,
        validTimeMs: 7000,
        cursor: 26,
        mistakes: 0,
        accuracyPct: 100,
        forfeited: false,
        unverified: false,
        submittedAtMs: 8000,
      },
      { sequenceLength: 26, handicapMsByUser: handicapMap }
    );
    expect(handicapRes.winnerUserId).toBe('underdog');
    expect(handicapRes.effectiveTimeMsByUser?.underdog).toBe(6600);

    const stealRes = resolveRoundOutcome(
      {
        userId: 'clean',
        finished: true,
        validTimeMs: 8000,
        cursor: 26,
        mistakes: 0,
        accuracyPct: 100,
        forfeited: false,
        unverified: false,
        submittedAtMs: 8000,
      },
      {
        userId: 'sloppy',
        finished: true,
        validTimeMs: 7200,
        cursor: 26,
        mistakes: 6,
        accuracyPct: 81,
        forfeited: false,
        unverified: false,
        submittedAtMs: 8000,
      },
      { sequenceLength: 26, stealOnMistake: true }
    );
    expect(stealRes.winnerUserId).toBe('clean');
    expect(stealRes.stolenLettersByUser?.clean).toBe(6);

    // Play every Daily 1v1 rule (all 10) end-to-end and verify seriesFormat & completion
    for (const rule of DUEL_RULES) {
      localStorage.clear();
      const dk = findDayForRule('duel', rule.ruleId, '2026-11-26');
      vi.useFakeTimers();
      vi.setSystemTime(new Date(`${dk}T12:00:00Z`));
      await localStore.joinQueue('duel-daily');
      const { match: initial } = await localStore.acceptBotMatch();
      expect(initial.seriesFormat, `${rule.ruleId} seriesFormat`).toBe(rule.seriesFormat);
      let m = initial;
      const neededWins = Math.ceil(rule.seriesFormat / 2);
      for (let guard = 0; guard < neededWins && m.status !== 'finished'; guard++) {
        await localStore.readyMatch(m.matchId);
        const rRes = await localStore.finishMatchRound({
          matchId: m.matchId,
          round: m.currentRound,
          keyLog: makeTimedKeyLog(m.sequence.length, 95, 0, 120),
          mistakes: 0,
          falseStarted: false,
          inputMode: rule.clickOnly || rule.mirrored ? 'pointer' : 'keyboard',
        });
        m = rRes.match;
      }
      expect(m.status, `${rule.ruleId} failed to finish`).toBe('finished');
    }

    // Verify all 10 Twist days complete cleanly through localStore
    for (const rule of TWIST_RULES) {
      localStorage.clear();
      const seenDay = (() => {
        for (let d = 0; d < 60; d++) {
          const dk = formatUtcDayKeyFromDate(new Date(parseDayKeyToUtcMs('2026-11-26') + d * 86_400_000));
          if (getTwistForDay(dk).ruleId === rule.ruleId) return dk;
        }
        throw new Error(`No day found for ${rule.ruleId}`);
      })();
      vi.useFakeTimers();
      vi.setSystemTime(new Date(`${seenDay}T12:00:00Z`));
      const twist = await localStore.startTwist(seenDay);
      await localStore.triggerRaceGo(twist.raceId);
      const twistDone = await localStore.finishTwist({
        raceId: twist.raceId,
        keyLog: makeTimedKeyLog(twist.sequence.length, 150, 0, 150),
        mistakes: 0,
        falseStarted: false,
        inputMode: rule.clickOnly || rule.mirrored ? 'pointer' : 'keyboard',
      });
      expect(twistDone.accepted, `${rule.ruleId} rejected`).toBe(true);
      expect(twistDone.completed, `${rule.ruleId} incomplete`).toBe(true);
    }

    // Verify Over-Limit Solo exposes rawTimeMs & "Over Target Limit" instead of bare 26 / 26
    const classicDay = findDayForRule('solo', 'solo:beat-the-clock', '2026-11-26');
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${classicDay}T12:00:00Z`));
    const slowStart = await localStore.startRace({ mode: 'solo-daily', dayKey: classicDay });
    await localStore.triggerRaceGo(slowStart.raceId);
    const slowMsStep = Math.ceil(((slowStart.limitMs ?? 20_000) + 1500) / slowStart.sequence.length);
    const overLimitLog = makeTimedKeyLog(slowStart.sequence.length, slowMsStep, 0, 200);
    const overRes = await localStore.finishSoloRace({
      raceId: slowStart.raceId,
      mode: 'solo-daily',
      keyLog: overLimitLog,
      mistakes: 0,
      falseStarted: false,
    });
    expect(overRes.overLimit).toBe(true);
    expect(overRes.rawTimeMs).toBeGreaterThan(slowStart.limitMs ?? 0);
    const overHtml = renderToStaticMarkup(
      React.createElement(ResultView, {
        result: {
          kind: 'solo',
          mode: 'solo-daily',
          challengeName: slowStart.challengeName,
          data: overRes,
          dayKey: classicDay,
          postNumber: slowStart.postNumber,
          sequence: slowStart.sequence,
          keyLog: overLimitLog,
          viewer: overRes.profile,
        },
        soundMuted: true,
        musicEnabled: false,
        audioProfile: 'mute',
        theme: 'dark',
        onToggleSound: () => undefined,
        onToggleMusic: () => undefined,
        onToggleTheme: () => undefined,
        onPlayAgain: () => undefined,
        onOpenBoards: () => undefined,
        onBackHome: () => undefined,
      })
    );
    expect(overHtml).toContain('Over Target Limit');
  });
});
