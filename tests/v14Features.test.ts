import { describe, expect, it } from 'vitest';
import { LIVE_MATCH_CONFIG } from '../src/shared/config';
import {
  CUSTOM_CHALLENGE_DAILY_LIMIT,
  CUSTOM_CHALLENGE_DURATION_OPTIONS,
  CUSTOM_CHALLENGE_LIMIT_OPTIONS,
  CUSTOM_CHALLENGE_RULES,
  buildCustomChallengeView,
  formatCustomChallengeTitle,
  getCustomChallengeRule,
  getCustomChallengeSequence,
} from '../src/shared/customChallenge';
import { PAR_MS } from '../src/shared/par';
import { advanceReadyAndCountdownState, createInitialReadyState } from '../src/shared/readyStateMachine';
import { ALPHABET } from '../src/shared/sequences';
import {
  TROLL_FAKE_GO_PENALTY_MS,
  TROLL_LIMIT_MS,
  computeExpectedTrollHitCount,
  computeGremlinBaseParMs,
  computeGremlinTargetMs,
  getDailyTrollPranks,
  scrambleQwertyRows,
  validateTrollKeyLog,
} from '../src/shared/troll';
import type { CustomChallenge, KeyLogEntry } from '../src/shared/types';

describe('Daily Troll ("The Gremlin") v0.0.14', () => {
  it('picks 3–4 seeded pranks per day anchored to identical letters', () => {
    const day1A = getDailyTrollPranks('2026-12-01');
    const day1B = getDailyTrollPranks('2026-12-01');
    expect(day1A).toEqual(day1B);
    expect(day1A.length).toBeGreaterThanOrEqual(3);
    expect(day1A.length).toBeLessThanOrEqual(4);

    const kinds = new Set(day1A.map((p) => p.kind));
    expect(kinds.size).toBe(day1A.length);

    // Search a span of days to verify diverse prank types appear and anchors obey constraints
    const seenKinds = new Set<string>();
    for (let d = 1; d <= 30; d++) {
      const dayKey = `2026-12-${String(d).padStart(2, '0')}`;
      const pranks = getDailyTrollPranks(dayKey);
      expect(pranks.length).toBeGreaterThanOrEqual(3);
      expect(pranks.length).toBeLessThanOrEqual(4);
      for (const p of pranks) {
        seenKinds.add(p.kind);
        if (p.kind === 'fake-go') {
          expect(p.triggerIndex).toBe(0);
          expect(p.triggerLetter).toBe('A');
        }
        if (p.kind === 'detour') {
          const next = ALPHABET[p.triggerIndex + 1];
          expect(p.detourLetter).toBeTruthy();
          expect(p.detourLetter).not.toBe(p.triggerLetter);
          expect(p.detourLetter).not.toBe(next);
        }
      }
    }
    expect(seenKinds.size).toBeGreaterThanOrEqual(14);
  });

  it('keeps Gremlin target fair at or above par + prank overhead', () => {
    const pranks = getDailyTrollPranks('2026-12-05');
    const basePar = computeGremlinBaseParMs(pranks);
    expect(basePar).toBeGreaterThanOrEqual(PAR_MS.classic + 1_500);

    // Holds at par until 5+ humans complete today
    expect(computeGremlinTargetMs(pranks, [12_000, 13_000, 14_000, 15_000])).toBe(basePar);
    // Clamped >= basePar even when 5+ fast runs exist
    expect(
      computeGremlinTargetMs(pranks, [11_200, 11_500, 11_800, 12_100, 12_500])
    ).toBe(basePar);
    // Tracks slower 60th-percentile pace once 5+ slower runs exist
    expect(
      computeGremlinTargetMs(pranks, [14_000, 22_000, 25_000, 27_000, 30_000])
    ).toBe(Math.max(basePar, 22_000));
    expect(TROLL_LIMIT_MS).toBeGreaterThanOrEqual(38_000);
  });

  it('validates Troll keyLogs with Rewind, Detour, and Fake GO +1s penalty cleanly', () => {
    // Pick a day whose pranks don't crash keyLog indices, and test synthetic combination
    const pranks = [
      {
        kind: 'fake-go' as const,
        triggerIndex: 0,
        triggerLetter: 'A',
        label: 'Fake GO!',
        taunt: 'Psych!',
        voiceCategory: 'gremlin_fake_go' as const,
      },
      {
        kind: 'detour' as const,
        triggerIndex: 5,
        triggerLetter: 'F',
        detourLetter: 'Q',
        label: 'Scenic Detour!',
        taunt: 'Detour!',
        voiceCategory: 'gremlin_detour' as const,
      },
      {
        kind: 'rewind' as const,
        triggerIndex: 15,
        triggerLetter: 'P',
        label: 'Rewind -2!',
        taunt: 'Rewind!',
        voiceCategory: 'gremlin_rewind' as const,
      },
    ];
    const counts = computeExpectedTrollHitCount(pranks);
    expect(counts.expectedSequenceLength).toBe(27);
    expect(counts.expectedCorrectHits).toBe(29);

    const log: KeyLogEntry[] = [];
    let ms = 250;
    for (let i = 0; i < 27; i++) {
      log.push([i, ms, true]);
      ms += 450;
      if (i === 15) {
        // Rewind rolls cursor back 2 (to 14) so 14 and 15 get typed again
        log.push([14, ms, true]);
        ms += 450;
        log.push([15, ms, true]);
        ms += 450;
      }
    }

    const startedAtMs = 1_000_000;
    const lastMs = log[log.length - 1]![1];
    const res = validateTrollKeyLog({
      pranks,
      keyLog: log,
      startedAtMs,
      serverNowMs: startedAtMs + lastMs + 50,
      fakeGoPenaltyMs: TROLL_FAKE_GO_PENALTY_MS,
    });
    expect(res.valid).toBe(true);
    expect(res.completed).toBe(true);
    expect(res.rawTypingMs).toBe(lastMs);
    expect(res.penaltyMs).toBe(1000);
    expect(res.totalTimeMs).toBe(lastMs + 1000);
  });

  it('scrambles all 26 QWERTY keys across rows without loss or duplication', () => {
    const rows = scrambleQwertyRows('troll-shuffle:2026-12-01');
    expect(rows.map((r) => r.length)).toEqual([10, 9, 7]);
    const flatSorted = rows.flat().sort();
    expect(flatSorted).toEqual([...ALPHABET]);
  });
});

describe('1v1 Friend Invite 60s Ready Timeout v0.0.14', () => {
  it('gives friend invites 60s ready timeout before cancelling', () => {
    expect(LIVE_MATCH_CONFIG.friendReadyTimeoutMs).toBe(60_000);
    const now = 1_000_000;
    const ready = createInitialReadyState({
      playerIds: ['host', 'guest'],
      nowMs: now,
      readyTimeoutMs: LIVE_MATCH_CONFIG.friendReadyTimeoutMs,
    });

    const at45s = advanceReadyAndCountdownState({ state: ready, nowMs: now + 45_000 });
    expect(at45s.status).toBe('ready-check');

    const at60s = advanceReadyAndCountdownState({ state: ready, nowMs: now + 60_000 });
    expect(at60s.status).toBe('cancelled');
  });
});

describe('Custom Challenge rules, limits, approval, and views v0.0.14', () => {
  it('exposes exact 7 rules, player limits, durations, and 3/day cap', () => {
    expect(CUSTOM_CHALLENGE_DAILY_LIMIT).toBe(3);
    expect(CUSTOM_CHALLENGE_LIMIT_OPTIONS).toEqual([5, 10, 25, null]);
    expect(CUSTOM_CHALLENGE_DURATION_OPTIONS).toEqual([1, 6, 24]);
    expect(CUSTOM_CHALLENGE_RULES).toHaveLength(7);

    expect(getCustomChallengeRule('first-half').clickOnly).toBe(false);
    expect(getCustomChallengeSequence('first-half')).toHaveLength(13);
    expect(getCustomChallengeRule('double-vowels').clickOnly).toBe(false);
    expect(getCustomChallengeSequence('double-vowels')).toHaveLength(31);
    expect(getCustomChallengeRule('mirror').mirrored).toBe(true);
    expect(getCustomChallengeRule('mirror').clickOnly).toBe(true);
    expect(getCustomChallengeSequence('skip')).toHaveLength(13);
    expect(getCustomChallengeSequence('vowel-free')).toHaveLength(21);
    expect(getCustomChallengeSequence('reverse')[0]).toBe('Z');
    expect(formatCustomChallengeTitle('uzkay2525', 'Mirror')).toBe(
      'uzkay2525 challenges you: Mirror'
    );
  });

  it('tracks joined slots ("3/5 joined"), full/expired closing, and sorted standings', () => {
    const now = 2_000_000;
    const challenge: CustomChallenge = {
      id: 'cc_1',
      postId: null,
      postUrl: null,
      dayKey: '2026-11-30',
      hostUserId: 'u_host',
      hostUsername: 'hoster',
      hostAvatarUrl: null,
      hostCountryCode: 'US',
      ruleId: 'classic',
      ruleLabel: 'A–Z',
      ruleDescription: 'Classic A to Z sprint.',
      sequence: [...ALPHABET],
      limitMs: 30_000,
      clickOnly: false,
      suddenDeath: false,
      blackoutImmediate: false,
      mirrored: false,
      playerLimit: 5,
      durationHours: 24,
      approveJoiners: true,
      createdAt: now,
      expiresAt: now + 24 * 3600_000,
      status: 'open',
      hostTimeMs: 14_500,
      hostGhost: null,
      hostLastActiveAt: now,
      participants: {
        u_host: { userId: 'u_host', username: 'hoster', avatarUrl: null, countryCode: 'US', status: 'approved', requestedAt: now },
        u_1: { userId: 'u_1', username: 'p1', avatarUrl: null, countryCode: 'US', status: 'approved', requestedAt: now + 1 },
        u_2: { userId: 'u_2', username: 'p2', avatarUrl: null, countryCode: 'US', status: 'approved', requestedAt: now + 2 },
        u_3: { userId: 'u_3', username: 'p3', avatarUrl: null, countryCode: 'US', status: 'approved', requestedAt: now + 3 },
        u_4: { userId: 'u_4', username: 'p4', avatarUrl: null, countryCode: 'US', status: 'pending', requestedAt: now + 4 },
      },
      entries: [
        { userId: 'u_host', username: 'hoster', avatarUrl: null, countryCode: 'US', bestTimeMs: 14_500, completed: true, beatHost: false, accuracyPct: 100, updatedAt: now },
        { userId: 'u_1', username: 'p1', avatarUrl: null, countryCode: 'US', bestTimeMs: 12_900, completed: true, beatHost: true, accuracyPct: 100, updatedAt: now + 10 },
      ],
    };

    const view = buildCustomChallengeView({
      challenge,
      viewerUserId: 'u_4',
      remainingDailyQuota: 2,
      nowMs: now + 10_000,
    });

    expect(view.joinedCount).toBe(3);
    expect(view.slotsLabel).toBe('3/5 challengers joined');
    expect(view.isFull).toBe(false);
    expect(view.isClosed).toBe(false);
    expect(view.viewerJoinStatus).toBe('pending');
    expect(view.hostOnline).toBe(true);
    expect(view.pendingParticipants.map((p) => p.userId)).toEqual(['u_4']);
    expect(view.standings.map((s) => s.userId)).toEqual(['u_1', 'u_host']);

    // Expired closes cleanly
    const expiredView = buildCustomChallengeView({
      challenge,
      viewerUserId: 'u_4',
      remainingDailyQuota: 2,
      nowMs: now + 24 * 3600_000 + 1,
    });
    expect(expiredView.isExpired).toBe(true);
    expect(expiredView.isClosed).toBe(true);
    expect(expiredView.hostOnline).toBe(false);
  });
});
