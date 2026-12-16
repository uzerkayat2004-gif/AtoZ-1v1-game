import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getUtcDayKey } from '../src/shared/calendar';
import { CUSTOM_CHALLENGE_DAILY_LIMIT } from '../src/shared/customChallenge';
import type { KeyLogEntry } from '../src/shared/types';
import { localStore } from '../src/client/engine/localStore';

function makeValidLog(length: number, stepMs = 150, startMs = 120): KeyLogEntry[] {
  return Array.from({ length }, (_, idx) => [idx, startMs + idx * stepMs, true] as const);
}

describe('Ghost Draft Flow, Quota Enforcement, Edit Reset, Friend Ghost & Career/Grand Slam Fixes', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    };
    vi.stubGlobal('localStorage', mockStorage);
    vi.stubGlobal('window', {
      localStorage: mockStorage,
      location: { search: '', href: 'https://atoz-1v1.streamlaughs.workers.dev/play' },
    });
  });

  it('lets a host record and retry multiple draft ghost runs with zero quota used until Create Challenge is confirmed', async () => {
    await localStore.getInit();
    expect((await localStore.getCustomQuota()).remainingDailyQuota).toBe(CUSTOM_CHALLENGE_DAILY_LIMIT);

    // 1. Play first draft ghost run (slower: 26 * 200ms)
    const draft1 = await localStore.startDraftGhostRun({
      mode: 'ghost',
      ruleId: 'classic',
      limitSec: 30,
    });
    expect(draft1.isDraftSetup).toBe(true);
    const finish1 = await localStore.finishDraftGhostRun({
      raceId: draft1.raceId,
      keyLog: makeValidLog(26, 200, 120),
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
    });
    expect(finish1.accepted).toBe(true);
    expect(finish1.passed).toBe(true);
    expect(finish1.proposedHostGhost).toBeDefined();

    // Quota & challenges hub MUST still be untouched
    expect((await localStore.getCustomQuota()).remainingDailyQuota).toBe(CUSTOM_CHALLENGE_DAILY_LIMIT);
    const hubBefore = await localStore.getMyChallenges();
    expect(hubBefore.active).toHaveLength(0);
    expect(hubBefore.joined).toHaveLength(0);
    expect(hubBefore.finished).toHaveLength(0);

    // 2. Retry another draft run (faster: 26 * 140ms) without burning quota
    const draft2 = await localStore.startDraftGhostRun({
      mode: 'ghost',
      ruleId: 'classic',
      limitSec: 30,
    });
    const finish2 = await localStore.finishDraftGhostRun({
      raceId: draft2.raceId,
      keyLog: makeValidLog(26, 140, 120),
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
    });
    expect(finish2.accepted).toBe(true);
    expect(finish2.passed).toBe(true);
    expect(finish2.timeMs!).toBeLessThan(finish1.timeMs!);
    expect((await localStore.getCustomQuota()).remainingDailyQuota).toBe(CUSTOM_CHALLENGE_DAILY_LIMIT);

    // 3. Confirming & clicking Create Challenge finally publishes it as 'open' and consumes 1 quota
    const created = await localStore.createCustomChallenge({
      mode: 'ghost',
      ruleId: 'classic',
      customTitle: 'Verified Ghost Run',
      limitSec: 30,
      playerLimit: 10,
      playerNoLimit: false,
      durationValue: 24,
      durationUnit: 'hours',
      durationNoLimit: false,
      approveJoiners: false,
      recordedGhost: finish2.proposedHostGhost,
    });
    expect(created.view.challenge.status).toBe('open');
    expect(created.view.challenge.hostTimeMs).toBe(finish2.timeMs);
    expect(created.view.challenge.hostGhost?.offsetsMs).toHaveLength(26);
    expect(created.view.standings).toHaveLength(1);
    expect(created.view.remainingDailyQuota).toBe(CUSTOM_CHALLENGE_DAILY_LIMIT - 1);
    expect((await localStore.getCustomQuota()).remainingDailyQuota).toBe(
      CUSTOM_CHALLENGE_DAILY_LIMIT - 1
    );
  });

  it('enforces Mirror/Click-Only and Sudden Death on draft ghost runs', async () => {
    await localStore.getInit();
    const mirrorDraft = await localStore.startDraftGhostRun({
      mode: 'ghost',
      ruleId: 'mirror',
    });
    const rejectedKeyboard = await localStore.finishDraftGhostRun({
      raceId: mirrorDraft.raceId,
      keyLog: makeValidLog(26, 160, 120),
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
    });
    expect(rejectedKeyboard.accepted).toBe(false);
    expect(rejectedKeyboard.passed).toBe(false);
    expect((await localStore.getCustomQuota()).remainingDailyQuota).toBe(CUSTOM_CHALLENGE_DAILY_LIMIT);
  });

  it('defers locking existing awaiting-host setup runs until confirmCustomHostGhost is called', async () => {
    await localStore.getInit();
    const awaiting = await localStore.createCustomChallenge({
      mode: 'ghost',
      ruleId: 'classic',
      customTitle: 'Deferred Lock',
      playerLimit: 5,
      playerNoLimit: false,
      durationValue: 1,
      durationUnit: 'hours',
      durationNoLimit: false,
      approveJoiners: false,
    });
    expect(awaiting.view.challenge.status).toBe('awaiting-host');

    const run1 = await localStore.startCustomChallenge(awaiting.challengeId, true);
    const res1 = await localStore.finishCustomChallenge({
      raceId: run1.raceId,
      keyLog: makeValidLog(26, 180, 120),
      mistakes: 0,
      falseStarted: false,
      deferHostLock: true,
    });
    expect(res1.passed).toBe(true);
    expect(res1.proposedHostGhost).toBeDefined();
    // Status remains awaiting-host until host confirms!
    expect(res1.view.challenge.status).toBe('awaiting-host');
    expect(res1.view.challenge.hostTimeMs).toBeNull();

    // Retry faster before locking
    const run2 = await localStore.startCustomChallenge(awaiting.challengeId, true);
    const res2 = await localStore.finishCustomChallenge({
      raceId: run2.raceId,
      keyLog: makeValidLog(26, 130, 120),
      mistakes: 0,
      falseStarted: false,
      deferHostLock: true,
    });
    expect(res2.passed).toBe(true);
    expect(res2.timeMs!).toBeLessThan(res1.timeMs!);
    expect(res2.view.challenge.status).toBe('awaiting-host');

    const confirmed = await localStore.confirmCustomHostGhost({
      challengeId: awaiting.challengeId,
      ghost: res2.proposedHostGhost!,
    });
    expect(confirmed.view.challenge.status).toBe('open');
    expect(confirmed.view.challenge.hostTimeMs).toBe(res2.timeMs);
  });

  it('supports usePbGhost and enforces the 3-per-day custom challenge quota across create and draft', async () => {
    await localStore.getInit();

    // Set a Sprint PB -> creates matching PB ghost for solo:classic
    const sprint = await localStore.startRace({ mode: 'sprint' });
    const sprintDone = await localStore.finishSoloRace({
      raceId: sprint.raceId,
      mode: 'sprint',
      keyLog: makeValidLog(26, 150, 120),
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
    });
    expect(sprintDone.passed).toBe(true);

    // Matching PB ghosts must resolve across solo:classic-sprint -> custom:classic
    const pbRes = await localStore.getPbGhosts(['custom:classic', 'custom:reverse']);
    expect(pbRes.ghosts['custom:classic']?.timeMs).toBe(sprintDone.timeMs);

    // 1st challenge uses PB ghost immediately -> status 'open'
    const c1 = await localStore.createCustomChallenge({
      mode: 'ghost',
      ruleId: 'classic',
      customTitle: 'Using PB',
      playerLimit: null,
      playerNoLimit: true,
      durationValue: 24,
      durationUnit: 'hours',
      durationNoLimit: false,
      approveJoiners: false,
      usePbGhost: true,
    });
    expect(c1.view.challenge.status).toBe('open');
    expect(c1.view.challenge.hostTimeMs).toBe(sprintDone.timeMs);
    expect(c1.view.remainingDailyQuota).toBe(2);

    // 2nd and 3rd challenges use up quota
    await localStore.createCustomChallenge({
      mode: 'live',
      ruleId: 'classic',
      playerLimit: 10,
      playerNoLimit: false,
      durationValue: 1,
      durationUnit: 'hours',
      durationNoLimit: false,
      approveJoiners: false,
      skipGhost: true,
    });
    const c3 = await localStore.createCustomChallenge({
      mode: 'live',
      ruleId: 'reverse',
      playerLimit: 10,
      playerNoLimit: false,
      durationValue: 1,
      durationUnit: 'hours',
      durationNoLimit: false,
      approveJoiners: false,
      skipGhost: true,
    });
    expect(c3.view.remainingDailyQuota).toBe(0);

    // 4th challenge create & draft start must fail when 3/3 used
    await expect(
      localStore.createCustomChallenge({
        mode: 'live',
        ruleId: 'classic',
        playerLimit: 10,
        playerNoLimit: false,
        durationValue: 1,
        durationUnit: 'hours',
        durationNoLimit: false,
        approveJoiners: false,
        skipGhost: true,
      })
    ).rejects.toThrow(/Daily limit reached/i);

    await expect(
      localStore.startDraftGhostRun({
        mode: 'ghost',
        ruleId: 'classic',
      })
    ).rejects.toThrow(/Daily limit reached/i);
  });

  it('fully applies editCustomChallenge rule changes, board resets, and close/reopen without using extra quota', async () => {
    await localStore.getInit();
    const sprint = await localStore.startRace({ mode: 'sprint' });
    await localStore.finishSoloRace({
      raceId: sprint.raceId,
      mode: 'sprint',
      keyLog: makeValidLog(26, 160, 120),
      mistakes: 0,
      falseStarted: false,
    });

    const created = await localStore.createCustomChallenge({
      mode: 'ghost',
      ruleId: 'classic',
      customTitle: 'Original Title',
      playerLimit: 10,
      playerNoLimit: false,
      durationValue: 1,
      durationUnit: 'hours',
      durationNoLimit: false,
      approveJoiners: false,
      usePbGhost: true,
    });
    expect(created.view.standings).toHaveLength(1);

    // Unconfirmed rule change when entries > 0 rejects
    await expect(
      localStore.editCustomChallenge({
        challengeId: created.challengeId,
        customTitle: 'Reverse Switch',
        mode: 'ghost',
        ruleId: 'reverse',
        limitSec: 30,
        playerLimit: 10,
        playerNoLimit: false,
        durationValue: 2,
        durationUnit: 'hours',
        durationNoLimit: false,
        updateDuration: true,
        approveJoiners: false,
        confirmBoardReset: false,
      })
    ).rejects.toThrow(/resets the board/i);

    // Confirmed rule change updates sequence, clears entries, sets awaiting-host, preserves quota
    const edited = await localStore.editCustomChallenge({
      challengeId: created.challengeId,
      customTitle: 'Reverse Switch',
      mode: 'ghost',
      ruleId: 'reverse',
      limitSec: 25,
      playerLimit: 12,
      playerNoLimit: false,
      durationValue: 2,
      durationUnit: 'hours',
      durationNoLimit: false,
      updateDuration: true,
      approveJoiners: true,
      confirmBoardReset: true,
    });
    expect(edited.boardReset).toBe(true);
    expect(edited.needsHostSetupRun).toBe(true);
    expect(edited.view.challenge.sequence[0]).toBe('Z');
    expect(edited.view.challenge.limitMs).toBe(25_000);
    expect(edited.view.challenge.status).toBe('awaiting-host');
    expect(edited.view.standings).toHaveLength(0);
    expect(edited.view.remainingDailyQuota).toBe(CUSTOM_CHALLENGE_DAILY_LIMIT - 1);

    // Close & reopen works properly
    const closed = await localStore.closeCustomChallenge(created.challengeId);
    expect(closed.view.isClosed).toBe(true);
    const reopened = await localStore.editCustomChallenge({
      challengeId: created.challengeId,
      customTitle: 'Reopened Live',
      mode: 'live',
      ruleId: 'reverse',
      limitSec: 25,
      playerLimit: 12,
      playerNoLimit: false,
      durationValue: 6,
      durationUnit: 'hours',
      durationNoLimit: false,
      updateDuration: true,
      approveJoiners: false,
      confirmBoardReset: true,
    });
    expect(reopened.reopened).toBe(true);
    expect(reopened.view.isClosed).toBe(false);
    expect(reopened.view.challenge.mode).toBe('live');
  });

  it('persists Friend Room ghosts across local lookup and awards Grand Slam + Career history regardless of mode order', async () => {
    const init = await localStore.getInit();
    const todayKey = init.todayKey || getUtcDayKey();

    // Friend Room Ghost save persists without losing sequence mode
    const room = await localStore.createRoom({ sequenceMode: 'reverse', seriesFormat: 3 });
    const log = makeValidLog(26, 155, 120);
    await localStore.saveRoomGhost({
      code: room.code,
      timeMs: 3995,
      keyLog: log,
      letterCount: 26,
    });
    const fetched = await localStore.getRoomGhostMatch({ code: room.code });
    expect(fetched.hasRealGhost).toBe(true);
    expect(fetched.ghost.totalMs).toBe(3995);

    // Complete Solo -> Duel Win -> Twist -> Troll LAST (standard Home UI order!)
    const solo = await localStore.startRace({ mode: 'solo-daily', dayKey: todayKey });
    const soloLen = solo.countdownSprint ? 45 : solo.sequence.length;
    const soloStepMs = solo.limitMs
      ? Math.max(85, Math.floor((solo.limitMs - 1500) / Math.max(1, soloLen)))
      : 150;
    await localStore.finishSoloRace({
      raceId: solo.raceId,
      mode: 'solo-daily',
      keyLog: makeValidLog(soloLen, soloStepMs, 120),
      mistakes: 0,
      falseStarted: false,
      timedOut: Boolean(solo.countdownSprint),
      inputMode: solo.clickOnly || solo.mirrored ? 'pointer' : 'keyboard',
    });

    await localStore.joinQueue('duel-daily');
    const botMatch = await localStore.acceptBotMatch();
    await localStore.readyMatch(botMatch.match.matchId);
    const needed = Math.ceil(botMatch.match.seriesFormat / 2);
    for (let r = 1; r <= needed; r++) {
      const mRes = await localStore.getMatchState(botMatch.match.matchId);
      if (mRes.match.status === 'finished') break;
      await localStore.finishMatchRound({
        matchId: botMatch.match.matchId,
        round: mRes.match.currentRound,
        keyLog: makeValidLog(mRes.match.sequence.length, 125, 120),
        mistakes: 0,
        falseStarted: false,
      });
      if (r < needed) {
        await localStore.readyMatch(botMatch.match.matchId);
      }
    }

    const twist = await localStore.startTwist(todayKey);
    await localStore.finishTwist({
      raceId: twist.raceId,
      keyLog: makeValidLog(twist.sequence.length, 150, 120),
      mistakes: 0,
      falseStarted: false,
    });

    // Troll completes LAST -> Grand Slam MUST be awarded here!
    const troll = await localStore.startTroll(todayKey);
    const trollDone = await localStore.finishTroll({
      raceId: troll.raceId,
      keyLog: makeValidLog(troll.sequence.length, 150, 120),
      mistakes: 0,
      falseStarted: false,
    });

    expect(trollDone.passed).toBe(true);
    expect(trollDone.profile.grandSlamCount).toBeGreaterThanOrEqual(1);
    expect(trollDone.profile.streakFreezes).toBeGreaterThanOrEqual(1);
    expect(trollDone.profile.modePbs?.['troll:daily']).toBeDefined();
    expect(Object.keys(trollDone.profile.modePbs ?? {}).length).toBeGreaterThanOrEqual(4);
    expect((trollDone.profile.recentMatches ?? []).length).toBeGreaterThanOrEqual(4);
  });
});
