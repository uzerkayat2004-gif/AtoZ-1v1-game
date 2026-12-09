import { describe, expect, it } from 'vitest';
import {
  clampAudioOffsetMs,
  computeCountdownSchedule,
  computeResultAudioSchedule,
  resolveCountdownFrameState,
  resolveOutputLatencySec,
  VOICE_CANCEL_FADE_SEC,
  VOICE_DUCK_GAIN_MULTIPLIER,
} from '../src/shared/audioScheduler';
import { DAILY_BOSSES } from '../src/shared/bosses';
import {
  formatUtcDayKeyFromDate,
  getDuelChallengeForDay,
  getSoloChallengeForDay,
  parseDayKeyToUtcMs,
} from '../src/shared/calendar';
import {
  findBestHumanInCup,
  getCupSimpleStatusChip,
  getViewerCupCeremonyOutcome,
  getViewerCupSummaryLine,
} from '../src/shared/cup';
import { PAR_MS } from '../src/shared/par';
import { getDailyDuelRoundSequence, getDailySoloSequence } from '../src/shared/sequences';
import {
  computeExpectedTrollHitCount,
  computeGremlinBaseParMs,
  computeGremlinTargetMs,
  getDailyTrollPranks,
  getTrollWeekdayDifficulty,
  PRANK_CATALOG,
} from '../src/shared/troll';
import { getTwistForDay, getTwistSequence, TWIST_CATALOG } from '../src/shared/twists';
import type { CupMatch, CupParticipant } from '../src/shared/types';

function addDays(dayKey: string, delta: number): string {
  return formatUtcDayKeyFromDate(new Date(parseDayKeyToUtcMs(dayKey) + delta * 86_400_000));
}

describe('AtoZ v0.0.16 — Frame-accurate audio scheduler math', () => {
  it('schedules 3..2..1..GO in one burst at startAt = ctx + 0.15 with latency + user offset compensation', () => {
    const sched = computeCountdownSchedule({
      ctxCurrentTimeSec: 10.0,
      stepCount: 3,
      leadInSec: 0.15,
      outputLatencySec: 0.035,
      userOffsetMs: -20,
    });

    expect(sched.startAtAudioSec).toBeCloseTo(10.15, 5);
    expect(sched.goAtAudioSec).toBeCloseTo(13.15, 5);
    expect(sched.steps.map((s) => s.label)).toEqual(['3', '2', '1', 'GO']);
    // Compensation = 0.035 - 0.020 = +0.015s
    expect(sched.steps[0]!.visualTimeSec).toBeCloseTo(10.165, 5);
    expect(sched.goAtVisualSec).toBeCloseTo(13.165, 5);
  });

  it('resolves exact visual frame state from AudioContext.currentTime with zero drift at step boundaries', () => {
    const sched = computeCountdownSchedule({
      ctxCurrentTimeSec: 2.0,
      stepCount: 3,
      leadInSec: 0.15,
      outputLatencySec: 0.02,
      userOffsetMs: 0,
    });

    expect(resolveCountdownFrameState(sched, 2.05).started).toBe(false);
    expect(resolveCountdownFrameState(sched, 2.17)).toMatchObject({
      started: true,
      isGo: false,
      stepNum: 3,
      label: '3',
    });
    expect(resolveCountdownFrameState(sched, 3.17)).toMatchObject({
      started: true,
      isGo: false,
      stepNum: 2,
      label: '2',
    });
    expect(resolveCountdownFrameState(sched, 4.17)).toMatchObject({
      started: true,
      isGo: false,
      stepNum: 1,
      label: '1',
    });
    const goFrame = resolveCountdownFrameState(sched, 5.182);
    expect(goFrame.isGo).toBe(true);
    expect(goFrame.label).toBe('GO');
    expect(goFrame.elapsedSinceGoMs).toBeCloseTo(12, 1);
  });

  it('clamps user audio offset to [-300, +300] ms and computes outputLatency fallback', () => {
    expect(clampAudioOffsetMs(-999)).toBe(-300);
    expect(clampAudioOffsetMs(450)).toBe(300);
    expect(clampAudioOffsetMs(Number.NaN)).toBe(0);
    expect(resolveOutputLatencySec({ outputLatency: 0.04, baseLatency: 0.01 })).toBeCloseTo(0.04, 4);
    expect(resolveOutputLatencySec({ outputLatency: 0, baseLatency: 0.012 })).toBeCloseTo(0.012, 4);
    expect(VOICE_DUCK_GAIN_MULTIPLIER).toBe(0.25);
    expect(VOICE_CANCEL_FADE_SEC).toBe(0.03);
  });

  it('schedules result sting followed strictly by 300ms pause then voice on the audio clock', () => {
    const plan = computeResultAudioSchedule({
      ctxCurrentTimeSec: 5.0,
      stingDurationSec: 1.4,
      pauseSec: 0.3,
      leadInSec: 0.02,
    });
    expect(plan.stingAtSec).toBeCloseTo(5.02, 5);
    expect(plan.voiceAtSec).toBeCloseTo(6.72, 5);
  });
});

describe('AtoZ v0.0.16 — Troll Mode (18 pranks, weekday curve, no repeat of yesterday)', () => {
  it('has at least 16 distinct pranks in the catalog (18 implemented)', () => {
    expect(PRANK_CATALOG.length).toBeGreaterThanOrEqual(16);
    expect(new Set(PRANK_CATALOG.map((p) => p.kind)).size).toBe(PRANK_CATALOG.length);
  });

  it('seeds 4 pranks Mon–Thu and 5 pranks Fri–Sun with tighter weekday par buffer', () => {
    // 2026-11-30 is Monday, 2026-12-06 is Sunday
    const mon = '2026-11-30';
    const thu = '2026-12-03';
    const fri = '2026-12-04';
    const sun = '2026-12-06';

    expect(getTrollWeekdayDifficulty(mon).prankCount).toBe(4);
    expect(getTrollWeekdayDifficulty(thu).prankCount).toBe(4);
    expect(getTrollWeekdayDifficulty(fri).prankCount).toBe(5);
    expect(getTrollWeekdayDifficulty(sun).prankCount).toBe(5);
    expect(getTrollWeekdayDifficulty(mon).parBufferMs).toBeGreaterThan(
      getTrollWeekdayDifficulty(sun).parBufferMs
    );

    expect(getDailyTrollPranks(mon)).toHaveLength(4);
    expect(getDailyTrollPranks(sun)).toHaveLength(5);
  });

  it('never repeats the exact same prank set on consecutive days across 30 days', () => {
    for (let i = 0; i < 30; i++) {
      const d1 = addDays('2026-11-26', i);
      const d2 = addDays('2026-11-26', i + 1);
      const s1 = getDailyTrollPranks(d1)
        .map((p) => p.kind)
        .sort()
        .join(',');
      const s2 = getDailyTrollPranks(d2)
        .map((p) => p.kind)
        .sort()
        .join(',');
      expect(s1).not.toBe(s2);
    }
  });

  it('uses 60th-percentile human finish pace after 5+ finishes and never goes faster than base par', () => {
    const pranks = getDailyTrollPranks('2026-12-01');
    const basePar = computeGremlinBaseParMs(pranks, '2026-12-01');
    expect(computeGremlinTargetMs(pranks, [15000, 16000, 17000, 18000], '2026-12-01')).toBe(
      basePar
    );
    const adaptive = computeGremlinTargetMs(
      pranks,
      [21000, 23000, 25000, 27000, 29000, 31000],
      '2026-12-01'
    );
    expect(adaptive).toBeGreaterThanOrEqual(basePar);
    expect(computeExpectedTrollHitCount(pranks).expectedSequenceLength).toBeGreaterThanOrEqual(26);
  });
});

describe('AtoZ v0.0.16 / v0.0.17 — Solo, 1v1, and Twist daily rotations with 7-day no-repeat', () => {
  it('rotates through all 16 Solo daily rules with valid sequences and no 7-day repeats', () => {
    const seen = new Set<string>();
    const history: string[] = [];
    for (let i = 0; i < 60; i++) {
      const dayKey = addDays('2026-11-26', i);
      const solo = getSoloChallengeForDay(dayKey);
      expect(history.slice(-6)).not.toContain(solo.kind);
      history.push(solo.kind);
      seen.add(solo.kind);
      const seq = getDailySoloSequence(dayKey, solo.kind);
      expect(seq).toHaveLength(solo.letterCount);
    }
    expect(seen.size).toBe(16);
  });

  it('rotates through all 10 1v1 daily formats with valid sequences and no 7-day repeats', () => {
    const seen = new Set<string>();
    const history: string[] = [];
    for (let i = 0; i < 60; i++) {
      const dayKey = addDays('2026-11-26', i);
      const duel = getDuelChallengeForDay(dayKey);
      expect(history.slice(-6)).not.toContain(duel.kind);
      history.push(duel.kind);
      seen.add(duel.kind);
      const seq = getDailyDuelRoundSequence(dayKey, duel.kind, 'match_1', 1);
      expect(seq).toHaveLength(duel.letterCount);
    }
    expect(seen.size).toBe(10);
  });

  it('provides 10 Twists, 10 Bosses, per-twist pars, and guarantees NO twist repeats within 7 days', () => {
    expect(TWIST_CATALOG).toHaveLength(10);
    expect(DAILY_BOSSES).toHaveLength(10);
    for (const twist of TWIST_CATALOG) {
      expect(PAR_MS[twist.id]).toBeGreaterThanOrEqual(8_000);
      expect(twist.defaultBossMs).toBeGreaterThanOrEqual(PAR_MS[twist.id]);
      const seq = getTwistSequence(twist.id, '2026-12-01');
      expect(seq).toHaveLength(twist.letterCount);
    }

    const windowHistory: string[] = [];
    for (let i = 0; i < 60; i++) {
      const dayKey = addDays('2026-11-26', i);
      const twist = getTwistForDay(dayKey);
      const prev6 = windowHistory.slice(-6);
      expect(prev6).not.toContain(twist.id);
      windowHistory.push(twist.id);
    }
  });
});

describe('AtoZ v0.0.16 — Daily Cup 3-state chip, Best Human, and Ceremonies', () => {
  const humanA: CupParticipant = {
    userId: 'u_a',
    username: 'Alice',
    avatarUrl: null,
    rating: 1200,
    seed: 1,
    isBot: false,
  };
  const botB: CupParticipant = {
    userId: 'cupbot-1',
    username: 'Bot Apex',
    avatarUrl: null,
    rating: 1100,
    seed: 2,
    isBot: true,
  };

  it('exposes ONLY 3 status chip states: SIGN-UPS OPEN, LIVE NOW, FINISHED', () => {
    expect(getCupSimpleStatusChip({ phase: 'joining', champion: null })).toBe('SIGN-UPS OPEN');
    expect(getCupSimpleStatusChip({ phase: 'groups', champion: null })).toBe('LIVE NOW');
    expect(getCupSimpleStatusChip({ phase: 'quarters', champion: null })).toBe('LIVE NOW');
    expect(getCupSimpleStatusChip({ phase: 'final', champion: null })).toBe('LIVE NOW');
    expect(getCupSimpleStatusChip({ phase: 'finished', champion: botB })).toBe('FINISHED');
  });

  it('reports best human stage when bots win, viewer summary line, and ceremony outcome', () => {
    const semiMatch: CupMatch = {
      matchId: 'm_sf1',
      roundKind: 'semis',
      roundLabel: 'Semifinal 1',
      bracketSlot: 0,
      seriesFormat: 3,
      limitMs: 30_000,
      windowStartAt: 0,
      windowEndAt: 1000,
      p1: humanA,
      p2: botB,
      status: 'finished',
      scores: { u_a: 1, 'cupbot-1': 2 },
      winnerUserId: 'cupbot-1',
      playedBy: ['u_a', 'cupbot-1'],
      rounds: [],
      canWatch: true,
    };

    const best = findBestHumanInCup({
      groups: [],
      playoffMatches: [semiMatch],
      champion: botB,
    });
    expect(best).toEqual({ username: 'Alice', userId: 'u_a', stage: 'Semifinals' });

    expect(
      getViewerCupSummaryLine(
        {
          joined: true,
          phase: 'finished',
          champion: botB,
          groups: [],
          playoffMatches: [semiMatch],
          viewerActiveMatch: null,
          viewerEliminated: true,
        },
        'u_a'
      )
    ).toBe('You: out in Semifinals vs Bot Apex');

    expect(
      getViewerCupCeremonyOutcome(
        {
          phase: 'finished',
          joined: true,
          champion: botB,
          groups: [],
          playoffMatches: [semiMatch],
        },
        'u_a'
      )?.kind
    ).toBe('third');

    expect(
      getViewerCupCeremonyOutcome(
        {
          phase: 'finished',
          joined: true,
          champion: humanA,
          groups: [],
          playoffMatches: [semiMatch],
        },
        'u_a'
      )?.kind
    ).toBe('winner');
  });
});
