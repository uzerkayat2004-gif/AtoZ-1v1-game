import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { localStore } from '../src/client/engine/localStore';
import type { KeyLogEntry, TrollPrankKind, TrollPrankSpec } from '../src/shared/types';
import { TWIST_CATALOG, evaluateTwistKeyLog, getTwistSequence } from '../src/shared/twists';
import {
  PRANK_CATALOG,
  getDailyTrollPranks,
  scrambleQwertyRows,
  validateTrollKeyLog,
} from '../src/shared/troll';
import { validateKeyLog } from '../src/shared/validation';
import {
  QWERTY_ROWS,
  remapPhysicalKeyForDisplayedRows,
  resolveEffectiveQwertyRows,
} from '../src/shared/qwertyLayout';
import { beginRace, createTypingState, processTypingKey } from '../src/shared/typingEngine';
import { ALPHABET } from '../src/shared/sequences';

const ROOT = resolve(process.cwd());

function simulateTrollRunWithMistakes(
  pranks: readonly TrollPrankSpec[],
  mistakeCount = 4,
  stepMs = 420
): { keyLog: KeyLogEntry[]; totalTimeMs: number } {
  let state = beginRace(createTypingState([...ALPHABET], 'countdown'), 1000);
  let now = 1350;
  let swapRemaining = 0;
  let swapPair: [string, string] | null = null;
  let doubleTapPending: string | null = null;
  let detourKeyIdx: number | null = null;
  let detourInserted = false;
  let mirrorUntil = 0;
  let shuffleUntil = 0;
  const triggered = new Set<string>();
  const mistakesAtStep = new Set([1, 5, 11, 16, 19, 21, 23, 24].slice(0, mistakeCount));
  const shuffledRows = scrambleQwertyRows('test-seed');

  let steps = 0;
  while (state.phase === 'racing' && steps < 120) {
    steps += 1;
    const expected = state.sequence[state.cursor]!;
    const displayedRows = resolveEffectiveQwertyRows({
      shuffledRows: now < shuffleUntil ? shuffledRows : undefined,
      keySwapPair: swapRemaining > 0 ? swapPair : null,
      mirrored: now < mirrorUntil,
    });

    if (mistakesAtStep.has(steps)) {
      const wrongTarget = expected === 'Q' ? 'W' : 'Q';
      const missOut = processTypingKey(state, wrongTarget, now);
      if (missOut.type === 'miss') {
        state = missOut.state;
        now += 320;
      }
    }

    let physicalToPress = expected;
    for (let r = 0; r < QWERTY_ROWS.length; r++) {
      for (let c = 0; c < QWERTY_ROWS[r]!.length; c++) {
        if (displayedRows[r]?.[c] === expected) {
          physicalToPress = QWERTY_ROWS[r]![c]!;
        }
      }
    }
    const remapped = remapPhysicalKeyForDisplayedRows(physicalToPress, displayedRows);
    expect(remapped).toBe(expected);

    const out = processTypingKey(state, remapped, now);
    if (out.type !== 'hit') throw new Error(`Expected hit at step ${steps}, got ${out.type}`);
    let hitState = out.state;

    if (doubleTapPending === expected) {
      doubleTapPending = null;
      hitState = { ...hitState, cursor: Math.max(0, hitState.cursor - 1) };
    } else {
      if (swapRemaining > 0) {
        swapRemaining -= 1;
        if (swapRemaining <= 0) swapPair = null;
      }
      const hitIdx = hitState.cursor - 1;
      const hitDetour = detourKeyIdx !== null && hitIdx === detourKeyIdx;
      if (hitDetour) detourKeyIdx = null;

      const matched = hitDetour
        ? undefined
        : pranks.find(
            (p) =>
              p.kind !== 'fake-go' &&
              p.triggerLetter === expected &&
              !triggered.has(p.kind)
          );
      if (matched) {
        triggered.add(matched.kind);
        if (matched.kind === 'rewind') {
          hitState = { ...hitState, cursor: Math.max(0, hitState.cursor - 2) };
        } else if (matched.kind === 'detour' && !detourInserted) {
          detourInserted = true;
          detourKeyIdx = hitIdx + 1;
          const nextSeq = [...hitState.sequence];
          nextSeq.splice(hitIdx + 1, 0, matched.detourLetter ?? 'Q');
          hitState = { ...hitState, sequence: nextSeq };
        } else if (matched.kind === 'double-tap') {
          doubleTapPending = hitState.sequence[hitState.cursor] ?? null;
        } else if (matched.kind === 'key-swap') {
          swapRemaining = 3;
          swapPair = [hitState.sequence[hitState.cursor] ?? 'Z', matched.swapWithLetter ?? 'X'];
        } else if (matched.kind === 'mirror') {
          mirrorUntil = now + 2400;
        } else if (matched.kind === 'shuffle') {
          shuffleUntil = now + 3000;
        }
      }
    }

    state = hitState;
    now += stepMs;
  }

  return {
    keyLog: state.keyLog,
    totalTimeMs: now - 1000,
  };
}

describe('v0.0.43 — Desktop Troll & Twist validation with mistakes, Results boxes & Heatmap', () => {
  it('validates 2026-12-06 Daily Troll (including Double Tap + Board Quake) and all 18 pranks with mistakes', () => {
    const todayPranks = getDailyTrollPranks('2026-12-06');
    const simToday = simulateTrollRunWithMistakes(todayPranks, 8, 520);
    const resToday = validateTrollKeyLog({
      pranks: todayPranks,
      keyLog: simToday.keyLog,
      startedAtMs: 10_000,
      serverNowMs: 10_000 + simToday.totalTimeMs + 500,
    });
    expect(resToday.valid).toBe(true);
    expect(resToday.completed).toBe(true);

    for (const tmpl of PRANK_CATALOG) {
      const trigIdx = tmpl.kind === 'fake-go' ? 0 : tmpl.kind === 'fake-finish' ? 24 : 10;
      const spec: TrollPrankSpec = {
        kind: tmpl.kind as TrollPrankKind,
        triggerIndex: trigIdx,
        triggerLetter: ALPHABET[trigIdx]!,
        detourLetter: 'Q',
        swapWithLetter: 'X',
        decoyLetter: 'P',
        label: tmpl.label,
        taunt: tmpl.defaultTaunt,
        voiceCategory: tmpl.voiceCategory,
      };
      const sim = simulateTrollRunWithMistakes([spec], 3, 450);
      const res = validateTrollKeyLog({
        pranks: [spec],
        keyLog: sim.keyLog,
        startedAtMs: 10_000,
        serverNowMs: 10_000 + sim.totalTimeMs + 500,
      });
      expect(res.valid, `prank=${tmpl.kind} reason=${res.reason}`).toBe(true);
      expect(res.completed).toBe(true);
    }
  });

  it('validates all 10 Twist modes with mistakes and rejects forged double hits without prank', () => {
    for (const twist of TWIST_CATALOG) {
      const seq = getTwistSequence(twist.id, '2026-12-06');
      let state = beginRace(createTypingState(seq, 'countdown'), 1000);
      let now = 1350;

      for (let i = 0; i < seq.length; i++) {
        if (i === 2) {
          const wrong = seq[i] === 'A' ? 'B' : 'A';
          const miss = processTypingKey(state, wrong, now);
          if (miss.type === 'miss') {
            state = miss.state;
            now += 320;
            if (twist.suddenDeath) break;
          }
        }
        const hit = processTypingKey(state, seq[i]!, now);
        if (hit.type === 'hit') state = hit.state;
        now += 350;
      }

      const sdEval = evaluateTwistKeyLog({ twist, sequence: seq, keyLog: state.keyLog });
      const val = validateKeyLog({
        keyLog: state.keyLog,
        expectedLength: seq.length,
        startedAtMs: 10_000,
        serverNowMs: 10_000 + (now - 1000) + 500,
        falseStarted: false,
        allowIncomplete: Boolean(sdEval.suddenDeathDied),
        clickOnly: Boolean(twist.clickOnly || twist.mirrored),
        inputMode: twist.clickOnly || twist.mirrored ? 'pointer' : 'keyboard',
      });
      expect(val.valid).toBe(true);
    }

    const forged = validateTrollKeyLog({
      pranks: [],
      keyLog: [
        [0, 120, true],
        [1, 300, true],
        [1, 500, true],
        ...Array.from({ length: 24 }, (_, k) => [k + 2, 700 + k * 140, true] as const),
      ],
      startedAtMs: 10_000,
      serverNowMs: 20_000,
    });
    expect(forged.valid).toBe(false);
    expect(forged.reason).toBe('wrong-letter-order');
  });

  it('keeps Results buttons boxed, Copy image untruncated, Career Heatmap responsive, and zero Reddit mentions', () => {
    const resultSrc = readFileSync(resolve(ROOT, 'src/client/views/ResultView.tsx'), 'utf8');
    const actionsSrc = readFileSync(
      resolve(ROOT, 'src/client/components/ResultImageActions.tsx'),
      'utf8'
    );
    const careerSrc = readFileSync(resolve(ROOT, 'src/client/components/CareerView.tsx'), 'utf8');

    expect(resultSrc).toContain('PLAY');
    expect(resultSrc).toContain('SHARE');
    expect(resultSrc).toContain('data-testid="result-primary-actions"');
    expect(resultSrc).toContain('data-testid="result-share-actions"');
    expect(resultSrc.toLowerCase()).not.toContain('reddit');

    expect(actionsSrc).toContain('grid grid-cols-3');
    expect(actionsSrc).toContain('flex-col');
    expect(actionsSrc).not.toContain('<span className="truncate">');
    expect(actionsSrc.toLowerCase()).not.toContain('reddit');

    expect(careerSrc).toContain('@container');
    expect(careerSrc).toContain('grid-cols-7');
    expect(careerSrc).toContain('@[520px]:grid-cols-9');
    expect(careerSrc).toContain('@[760px]:grid-cols-13');
    expect(careerSrc).toContain('overflow-hidden');
    expect(careerSrc.toLowerCase()).not.toContain('reddit');
  });

  it('releases inflight lock on failure so instant Retry Submit succeeds and saves only once under double-tap', async () => {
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

    // 1. Start solo race -> first finish rejected -> inflight lock released & race preserved -> instant Retry Submit succeeds once
    const solo = await localStore.startRace({ mode: 'daily', dayKey: '2026-12-06' });
    await localStore.triggerRaceGo(solo.raceId);
    const badRetry = await localStore.finishSoloRace({
      raceId: solo.raceId,
      mode: 'daily',
      keyLog: [[5, 100, true]],
      mistakes: 0,
      falseStarted: false,
    });
    expect(badRetry.accepted).toBe(false);
    expect(badRetry.profile.recentTimes.length).toBe(0);

    const soloLog: KeyLogEntry[] = solo.sequence.map(
      (_, i) => [i, 160 + i * 170, true] as const
    );
    // Instant retry immediately after failure works with no cooldown/wait
    const soloRetry = await localStore.finishSoloRace({
      raceId: solo.raceId,
      mode: 'daily',
      keyLog: soloLog,
      mistakes: 0,
      falseStarted: false,
    });
    expect(soloRetry.accepted).toBe(true);
    expect(soloRetry.passed).toBe(true);
    expect(soloRetry.profile.recentTimes.length).toBe(1);

    // 2. Concurrent double-tap finishes save only once
    const troll = await localStore.startTroll('2026-12-06');
    const simTroll = simulateTrollRunWithMistakes(troll.pranks, 3, 450);

    const [t1, t2] = await Promise.allSettled([
      localStore.finishTroll({
        raceId: troll.raceId,
        keyLog: simTroll.keyLog,
        mistakes: 3,
        falseStarted: false,
      }),
      localStore.finishTroll({
        raceId: troll.raceId,
        keyLog: simTroll.keyLog,
        mistakes: 3,
        falseStarted: false,
      }),
    ]);
    const fulfilled = [t1, t2].filter((r) => r.status === 'fulfilled');
    const rejected = [t1, t2].filter((r) => r.status === 'rejected');
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    const arenaSrc = readFileSync(resolve(ROOT, 'src/client/views/ArenaView.tsx'), 'utf8');
    expect(arenaSrc).toContain('submitInFlightRef');
  });
});
