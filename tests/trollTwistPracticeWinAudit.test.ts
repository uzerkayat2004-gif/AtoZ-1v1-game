import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localStore } from '../src/client/engine/localStore';
import { ResultView } from '../src/client/views/ResultView';
import { GREMLIN_LINES, getDailyTrollVariant, TROLL_LIMIT_MS, validateTrollKeyLog } from '../src/shared/troll';
import type { KeyLogEntry, TrollPrankSpec } from '../src/shared/types';
import { getTwistForDay } from '../src/shared/twists';

const ROOT = resolve(process.cwd());

function installLocalStorageStub(): void {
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
}

function buildPrankAwareTrollKeyLog(
  sequence: readonly string[],
  pranks: readonly TrollPrankSpec[],
  targetTotalMs: number
): KeyLogEntry[] {
  const detour = pranks.find((p) => p.kind === 'detour');
  const effectiveSeq = [...sequence];
  if (detour) {
    effectiveSeq.splice(detour.triggerIndex + 1, 0, detour.detourLetter ?? 'Q');
  }
  const shiftForDetour = (trig: number) =>
    detour !== undefined && trig > detour.triggerIndex ? trig + 1 : trig;
  const doubleTapIdx = new Set(
    pranks.filter((p) => p.kind === 'double-tap').map((p) => shiftForDetour(p.triggerIndex) + 1)
  );
  const rewindTriggers = new Set(
    pranks.filter((p) => p.kind === 'rewind').map((p) => shiftForDetour(p.triggerIndex))
  );

  const rawIndices: number[] = [];
  const usedDouble = new Set<number>();
  const usedRewind = new Set<number>();
  let idx = 0;
  let guard = 0;
  while (idx < effectiveSeq.length && guard < 120) {
    guard += 1;
    rawIndices.push(idx);
    if (doubleTapIdx.has(idx) && !usedDouble.has(idx)) {
      usedDouble.add(idx);
      rawIndices.push(idx);
    }
    if (rewindTriggers.has(idx) && !usedRewind.has(idx)) {
      usedRewind.add(idx);
      idx = Math.max(0, idx - 1);
      continue;
    }
    idx += 1;
  }

  const startMs = Math.min(400, Math.round(targetTotalMs / Math.max(2, rawIndices.length)));
  const span = Math.max(rawIndices.length * 40, targetTotalMs - startMs);
  return rawIndices.map((letterIdx, pos) => {
    const t =
      rawIndices.length <= 1
        ? targetTotalMs
        : Math.round(startMs + (span * pos) / (rawIndices.length - 1));
    return [letterIdx, t, true] as const;
  });
}

function makeFixedTotalLog(length: number, targetTotalMs: number): KeyLogEntry[] {
  const startMs = Math.min(250, Math.round(targetTotalMs / Math.max(2, length)));
  const span = Math.max(length * 40, targetTotalMs - startMs);
  return Array.from({ length }, (_, idx) => {
    const t = length <= 1 ? targetTotalMs : Math.round(startMs + (span * idx) / (length - 1));
    return [idx, t, true] as const;
  });
}

function noop(): void {}

describe('Troll Remix / Practice win detection, Twist, Custom & Play Again D1 fixes', () => {
  beforeEach(() => {
    installLocalStorageStub();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('marks Gremlin Remix practice runs beating target (14.672s vs 22.200s) as beatGremlin=true without awarding official rank or badge', async () => {
    const dk = '2026-12-17';
    const trollStart = await localStore.startTroll(dk, 'gremlin-remix');
    expect(trollStart.isPractice).toBe(true);

    const keyLog = buildPrankAwareTrollKeyLog(trollStart.sequence, trollStart.pranks, 14_672);
    const done = await localStore.finishTroll({
      raceId: trollStart.raceId,
      keyLog,
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
    });

    expect(done.accepted).toBe(true);
    expect(done.completed).toBe(true);
    expect(done.passed).toBe(true);
    expect(done.isPractice).toBe(true);
    expect(done.timeMs).toBe(14_672);
    expect(done.beatGremlin).toBe(true);
    expect(done.badgeNewlyUnlocked).toBe(false);
    expect(done.rank).toBeNull();
    expect(done.gremlinLine).toBe(GREMLIN_LINES.win);
    expect(done.profile.gremlinsSlain).toBe(0);
    expect(done.profile.gremlinBadgeUnlocked).not.toBe(true);

    const html = renderToStaticMarkup(
      React.createElement(ResultView, {
        result: {
          kind: 'troll',
          trollSession: trollStart,
          data: done,
          dayKey: dk,
          postNumber: trollStart.postNumber,
          sequence: trollStart.sequence,
          keyLog,
          viewer: done.profile,
        },
        soundMuted: true,
        musicEnabled: false,
        audioProfile: 'mute',
        theme: 'dark',
        onToggleSound: noop,
        onToggleMusic: noop,
        onToggleTheme: noop,
        onPlayAgain: noop,
        onOpenBoards: noop,
        onBackHome: noop,
      })
    );

    expect(html).toContain('GREMLIN SLAYER 👹');
    expect(html).toContain('14.672s');
    expect(html).toContain('Practice win');
    expect(html).not.toContain(`Target ${(done.gremlinTargetMs / 1000).toFixed(3)}s`);
  });

  it('awards exact-tie Gremlin wins, gates Practice Key Guide replays off badges, and enforces Troll limitMs', async () => {
    const dk = '2026-12-17';
    const dailyStart = await localStore.startTroll(dk);
    const exactLog = buildPrankAwareTrollKeyLog(
      dailyStart.sequence,
      dailyStart.pranks,
      dailyStart.gremlinTargetMs
    );
    const exactDone = await localStore.finishTroll({
      raceId: dailyStart.raceId,
      keyLog: exactLog,
      mistakes: 0,
      falseStarted: false,
      inputMode: dailyStart.clickOnly ? 'pointer' : 'keyboard',
    });

    expect(exactDone.passed).toBe(true);
    expect(exactDone.beatGremlin).toBe(true);
    expect(exactDone.badgeNewlyUnlocked).toBe(true);
    expect(exactDone.profile.gremlinsSlain).toBe(1);

    // Practice Key Guide replay still celebrates beating target visually without double-counting slain badges
    const guideStart = await localStore.startTroll(dk);
    const guideLog = buildPrankAwareTrollKeyLog(
      guideStart.sequence,
      guideStart.pranks,
      Math.max(4_500, guideStart.gremlinTargetMs - 1_500)
    );
    const guideDone = await localStore.finishTroll({
      raceId: guideStart.raceId,
      keyLog: guideLog,
      mistakes: 0,
      falseStarted: false,
      practiceGuideUsed: true,
      inputMode: guideStart.clickOnly ? 'pointer' : 'keyboard',
    });
    expect(guideDone.beatGremlin).toBe(true);
    expect(guideDone.badgeNewlyUnlocked).toBe(false);
    expect(guideDone.profile.gremlinsSlain).toBe(1);

    // Over-limit Troll (e.g. Fake GO penalty pushing total past 50s limit) marks overLimit=true & beatGremlin=false
    const hasFakeGo = dailyStart.pranks.some((p) => p.kind === 'fake-go');
    const overStart = await localStore.startTroll(dk);
    const rawNearLimit = hasFakeGo ? TROLL_LIMIT_MS - 400 : TROLL_LIMIT_MS + 600;
    const overLog = buildPrankAwareTrollKeyLog(overStart.sequence, overStart.pranks, rawNearLimit);
    const overDone = await localStore.finishTroll({
      raceId: overStart.raceId,
      keyLog: overLog,
      mistakes: 0,
      falseStarted: false,
      fakeGoPenaltyMs: hasFakeGo ? 1_000 : 0,
      inputMode: overStart.clickOnly ? 'pointer' : 'keyboard',
    });

    expect(overDone.overLimit).toBe(true);
    expect(overDone.passed).toBe(false);
    expect(overDone.beatGremlin).toBe(false);
    expect(overDone.rawTimeMs).toBeGreaterThan(TROLL_LIMIT_MS);
    expect(overDone.gremlinLine).toBe(GREMLIN_LINES.lose);
  });

  it('celebrates Daily Twist Practice Key Guide boss wins cleanly without counting badges, and flags over-limit runs', async () => {
    const dk = '2026-12-17';
    const twistStart = await localStore.startTwist(dk);
    const twistSpec = getTwistForDay(dk);
    const beatTime = Math.max(4_000, twistStart.bossTargetMs - 1_200);
    const twistLog = makeFixedTotalLog(twistStart.sequence.length, beatTime);
    const inputMode = twistSpec.clickOnly || twistSpec.mirrored ? 'pointer' : 'keyboard';

    const practiceDone = await localStore.finishTwist({
      raceId: twistStart.raceId,
      keyLog: twistLog,
      mistakes: 0,
      falseStarted: false,
      practiceGuideUsed: true,
      inputMode,
    });

    expect(practiceDone.accepted).toBe(true);
    expect(practiceDone.passed).toBe(true);
    expect(practiceDone.isPractice).toBe(true);
    expect(practiceDone.beatBoss).toBe(true);
    expect(practiceDone.rank).toBeNull();
    expect(practiceDone.profile.bossesBeaten).toBe(0);

    const twistHtml = renderToStaticMarkup(
      React.createElement(ResultView, {
        result: {
          kind: 'twist',
          twistSession: twistStart,
          data: practiceDone,
          dayKey: dk,
          postNumber: twistStart.postNumber,
          sequence: twistStart.sequence,
          keyLog: twistLog,
          viewer: practiceDone.profile,
        },
        soundMuted: true,
        musicEnabled: false,
        audioProfile: 'mute',
        theme: 'dark',
        onToggleSound: noop,
        onToggleMusic: noop,
        onToggleTheme: noop,
        onPlayAgain: noop,
        onOpenBoards: noop,
        onBackHome: noop,
      })
    );
    expect(twistHtml).toContain('BOSS BEATEN 🏆');
    expect(twistHtml).toContain('Practice win');

    // Over-limit Twist run preserves rawTimeMs and marks overLimit instead of TIME UP
    const overStart = await localStore.startTwist(dk);
    const overLog = makeFixedTotalLog(overStart.sequence.length, overStart.limitMs + 1_200);
    const overRes = await localStore.finishTwist({
      raceId: overStart.raceId,
      keyLog: overLog,
      mistakes: 0,
      falseStarted: false,
      inputMode,
    });
    expect(overRes.overLimit).toBe(true);
    expect(overRes.passed).toBe(false);
    expect(overRes.beatBoss).toBe(false);
    expect(overRes.rawTimeMs).toBeGreaterThan(overStart.limitMs);
  });

  it('propagates Troll clickOnly & inputMode to validateTrollKeyLog and keeps Play Again D1 registration & Twist practice guards intact', () => {
    const dk = '2026-12-17';
    const classicVariant = getDailyTrollVariant('2026-12-15');
    expect(classicVariant.clickOnly).toBe(false);

    const log = makeFixedTotalLog(26, 8_000);
    const botKeyHoldCheck = validateTrollKeyLog({
      pranks: [],
      keyLog: log,
      startedAtMs: 0,
      serverNowMs: 10_000,
      clickOnly: false,
      inputMode: 'keyboard',
      inputIntegrity: {
        webdriverDetected: false,
        untrustedEvents: 0,
        keyHoldDurationsMs: Array.from({ length: 24 }, () => 1),
        pointerHoldDurationsMs: [],
        pointerCenterOffsets: [],
        pointerTypeSummary: 'none',
      },
    });
    expect(botKeyHoldCheck.valid).toBe(true);
    expect(botKeyHoldCheck.flaggedUnverified).toBe(true);

    const apiClientSrc = readFileSync(resolve(ROOT, 'src/client/engine/apiClient.ts'), 'utf8');
    expect(apiClientSrc).toContain('variantId === getDailyTrollVariant(res.dayKey).id');
    expect(apiClientSrc).toContain('!res.isPractice &&\n      !body.practiceGuideUsed');
  });
});
