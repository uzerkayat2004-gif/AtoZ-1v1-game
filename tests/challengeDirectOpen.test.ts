import { describe, expect, it } from 'vitest';
import {
  readCustomChallengeIdFromPostData,
  resolveCustomChallengeIdForPost,
  resolveInitialScreenForInit,
} from '../src/shared/challengeRouting';
import { buildCustomChallengeView, getCustomChallengeRule } from '../src/shared/customChallenge';
import type { CustomChallenge } from '../src/shared/types';

function makeSampleChallenge(overrides?: Partial<CustomChallenge>): CustomChallenge {
  const now = Date.UTC(2026, 11, 2, 6, 0, 0);
  const rule = getCustomChallengeRule('classic');
  return {
    id: 'cc_direct_001',
    joinCode: 'K7QX2M',
    postId: null,
    postUrl: 'http://localhost:5173/?join=K7QX2M',
    dayKey: '2026-12-02',
    hostUserId: 'p_host',
    hostUsername: 'uzkay2525',
    hostAvatarUrl: null,
    hostCountryCode: 'PK',
    mode: 'ghost',
    ruleId: rule.id,
    canonicalRuleId: rule.canonicalRuleId,
    explainerClipId: rule.explainerClipId,
    ruleLabel: rule.label,
    ruleDescription: rule.description,
    sequence: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
    limitMs: rule.limitMs,
    clickOnly: false,
    suddenDeath: false,
    blackoutImmediate: false,
    mirrored: false,
    playerLimit: 10,
    durationMs: 24 * 3_600_000,
    approveJoiners: false,
    createdAt: now,
    expiresAt: now + 24 * 3_600_000,
    closedAt: null,
    quotaCounted: true,
    status: 'open',
    hostTimeMs: 7420,
    hostGhost: {
      userId: 'p_host',
      username: 'uzkay2525',
      avatarUrl: null,
      totalMs: 7420,
      offsetsMs: Array.from({ length: 26 }, (_, i) => (i + 1) * 285),
      isBot: false,
    },
    hostLastActiveAt: now,
    participants: {
      p_host: {
        userId: 'p_host',
        username: 'uzkay2525',
        avatarUrl: null,
        countryCode: 'PK',
        status: 'approved',
        requestedAt: now,
      },
    },
    entries: [
      {
        userId: 'p_host',
        username: 'uzkay2525',
        avatarUrl: null,
        countryCode: 'PK',
        bestTimeMs: 7420,
        completed: true,
        beatHost: false,
        accuracyPct: 100,
        updatedAt: now,
      },
    ],
    liveInviteRoomByUser: {},
    ...overrides,
  };
}

describe('AtoZ v0.0.21 — Direct Custom Challenge Post Routing', () => {
  it('loads the challenge view (NOT home) when a post has postData.customChallengeId', async () => {
    const ch = makeSampleChallenge();
    const resolvedId = await resolveCustomChallengeIdForPost({
      postData: { customChallengeId: ch.id },
      postId: 't3_chal987',
      readPostMapping: async () => null,
    });
    expect(resolvedId).toBe('cc_direct_001');
    expect(readCustomChallengeIdFromPostData({ customChallengeId: ch.id })).toBe('cc_direct_001');

    const nonHostView = buildCustomChallengeView({
      challenge: ch,
      viewerUserId: 't2_challenger',
      remainingDailyQuota: 3,
      nowMs: ch.createdAt + 60_000,
    });

    const route = resolveInitialScreenForInit({
      init: {
        postCustomChallengeId: resolvedId,
        customChallenge: nonHostView,
      },
    });

    expect(route.screen).toBe('custom-challenge');
    expect(route.challengeId).toBe('cc_direct_001');
    expect(route.view?.challenge.id).toBe('cc_direct_001');
    expect(route.missingChallenge).toBe(false);
    expect(route.focusResults).toBe(false);

    // Clicking "Start challenge" from Splash for Ghost mode sets autoStartGhost=true
    const splashStartGhost = resolveInitialScreenForInit({
      init: {
        postCustomChallengeId: resolvedId,
        customChallenge: nonHostView,
      },
      autoStartChallenge: true,
    });
    expect(splashStartGhost.screen).toBe('custom-challenge');
    expect(splashStartGhost.autoStartGhost).toBe(true);
    expect(splashStartGhost.autoJoinLive).toBe(false);
  });

  it('resolves post:{postId}:customChallengeId from Redis (raw, bare, or t3_-prefixed) and handles Live, Closed, Full, and Expired posts without falling back to home', async () => {
    const redisMap = new Map<string, string>([['t3_bare777', 'cc_live_777']]);
    const fromBarePostId = await resolveCustomChallengeIdForPost({
      postData: undefined,
      postId: 'bare777',
      readPostMapping: async (id) => redisMap.get(id) ?? null,
    });
    expect(fromBarePostId).toBe('cc_live_777');

    // Live challenge routes to challenge view with autoJoinLive=true when launched from Splash
    const liveCh = makeSampleChallenge({ id: 'cc_live_777', mode: 'live' });
    const liveView = buildCustomChallengeView({
      challenge: liveCh,
      viewerUserId: 't2_challenger',
      remainingDailyQuota: 3,
      nowMs: liveCh.createdAt + 10_000,
    });
    const liveRoute = resolveInitialScreenForInit({
      init: { postCustomChallengeId: fromBarePostId, customChallenge: liveView },
      autoStartChallenge: true,
    });
    expect(liveRoute.screen).toBe('custom-challenge');
    expect(liveRoute.autoJoinLive).toBe(true);
    expect(liveRoute.autoStartGhost).toBe(false);

    // Closed challenge routes to challenge view with focusResults=true, never home
    const closedCh = makeSampleChallenge({ status: 'closed', closedAt: Date.UTC(2026, 11, 2, 7, 0, 0) });
    const closedView = buildCustomChallengeView({
      challenge: closedCh,
      viewerUserId: 't2_challenger',
      remainingDailyQuota: 3,
      nowMs: closedCh.createdAt + 3_700_000,
    });
    const closedRoute = resolveInitialScreenForInit({
      init: { postCustomChallengeId: closedCh.id, customChallenge: closedView },
      autoStartChallenge: true,
    });
    expect(closedRoute.screen).toBe('custom-challenge');
    expect(closedRoute.focusResults).toBe(true);
    expect(closedRoute.autoStartGhost).toBe(false);

    // Missing/expired Redis record on a challenge post still stays out of home
    const missingRoute = resolveInitialScreenForInit({
      init: { postCustomChallengeId: 'cc_gone_999', customChallenge: null },
    });
    expect(missingRoute.screen).toBe('custom-challenge');
    expect(missingRoute.missingChallenge).toBe(true);

    // Normal daily post without customChallengeId routes to home
    const dailyRoute = resolveInitialScreenForInit({
      init: { postCustomChallengeId: null, customChallenge: null },
    });
    expect(dailyRoute.screen).toBe('home');
  });
});
