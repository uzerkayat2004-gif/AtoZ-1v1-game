import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localStore } from '../src/client/engine/localStore';
import {
  createKeyboardPointerController,
  type KeyboardPointerMeta,
  type PointerDownLike,
} from '../src/client/utils/keyboardHitTest';
import { getDailyTrollPranks, validateTrollKeyLog } from '../src/shared/troll';
import type { KeyLogEntry } from '../src/shared/types';
import {
  evaluateInputIntegrity,
  sanitizeInputIntegrity,
  validateKeyLog,
} from '../src/shared/validation';

function makeHumanKeyLog(length = 26, baseGapMs = 135): KeyLogEntry[] {
  // Natural human typing variance across different fingers/rows (~30-45ms stdDev)
  const jitter = [14, -22, 38, -15, 27, -31, 19, 44, -18, 9, -29, 36, -12, 25, -24, 41, -17, 13, -28, 33, -11, 22, -19, 31, -14, 18];
  const log: KeyLogEntry[] = [];
  let t = 180;
  for (let i = 0; i < length; i++) {
    if (i > 0) {
      t += Math.max(45, baseGapMs + (jitter[i % jitter.length] ?? 0));
    }
    log.push([i, t, true]);
  }
  return log;
}

function makeRoboticKeyLog(length = 26, exactGapMs = 150): KeyLogEntry[] {
  const log: KeyLogEntry[] = [];
  for (let i = 0; i < length; i++) {
    log.push([i, 200 + i * exactGapMs, true]);
  }
  return log;
}

function makePointer(overrides: Partial<PointerDownLike> = {}): PointerDownLike {
  return {
    pointerType: 'touch',
    pointerId: 1,
    button: 0,
    clientX: 40,
    clientY: 165,
    isTrusted: true,
    target: null,
    currentTarget: {
      getBoundingClientRect: () => ({
        left: 26,
        right: 57,
        top: 148,
        bottom: 190,
        width: 31,
        height: 42,
      }),
    } as unknown as EventTarget,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...overrides,
  };
}

describe('Desktop Hardware Keyboard Enforcement & Zero-False-Positive Anti-Bot Integrity', () => {
  beforeEach(() => {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.clear();
    }
  });

  it('blocks desktop mouse clicks on standard modes while keeping phone touch taps and click-only modes 100% working', () => {
    const ctrl = createKeyboardPointerController({ maxGapDistancePx: 28 });
    const pressed: Array<{ letter: string; meta?: KeyboardPointerMeta }> = [];
    const onPress = (letter: string, meta?: KeyboardPointerMeta) =>
      pressed.push({ letter, meta });
    const onMouseBlocked = vi.fn();
    const onUntrustedEvent = vi.fn();

    // 1. Standard mode (blockMouse: true): desktop mouse pointerdown is BLOCKED and triggers hint
    const mouseEv = makePointer({ pointerType: 'mouse', button: 0 });
    expect(
      ctrl.handleKeyPointerDown('A', mouseEv, onPress, {
        blockMouse: true,
        onMouseBlocked,
        onUntrustedEvent,
      })
    ).toBe(false);
    expect(onMouseBlocked).toHaveBeenCalledTimes(1);
    expect(pressed).toHaveLength(0);
    // Trailing browser click after blocked mouse pointerdown is also suppressed
    expect(
      ctrl.handleKeyClick('A', { isTrusted: true, detail: 1 }, onPress, {
        blockMouse: true,
        onMouseBlocked,
      })
    ).toBe(false);
    expect(pressed).toHaveLength(0);

    // 2. Standard mode (blockMouse: true): real phone touch tap works 100% and captures center offset
    const touchEv = makePointer({ pointerType: 'touch', clientX: 34, clientY: 160 });
    expect(
      ctrl.handleKeyPointerDown('A', touchEv, onPress, {
        blockMouse: true,
        onMouseBlocked,
        onUntrustedEvent,
      })
    ).toBe(true);
    expect(pressed).toHaveLength(1);
    expect(pressed[0]?.letter).toBe('A');
    expect(pressed[0]?.meta?.pointerType).toBe('touch');
    expect(pressed[0]?.meta?.centerOffsetNorm).toBeGreaterThan(0.2);

    // 3. Click-only mode (blockMouse: false, e.g. Mirror / Daily Troll): mouse clicks work cleanly
    const mouseClickOnly = makePointer({ pointerType: 'mouse', button: 0, clientX: 48, clientY: 175 });
    expect(
      ctrl.handleKeyPointerDown('B', mouseClickOnly, onPress, {
        blockMouse: false,
        onMouseBlocked,
        onUntrustedEvent,
      })
    ).toBe(true);
    expect(pressed).toHaveLength(2);
    expect(pressed[1]?.letter).toBe('B');

    // 4. Synthetic untrusted DOM events (isTrusted: false) are blocked on EVERY device
    const fakeTouch = makePointer({ pointerType: 'touch', isTrusted: false });
    expect(
      ctrl.handleKeyPointerDown('C', fakeTouch, onPress, {
        blockMouse: false,
        onUntrustedEvent,
      })
    ).toBe(false);
    expect(
      ctrl.handleKeyClick('C', { isTrusted: false, detail: 1 }, onPress, {
        blockMouse: false,
        onUntrustedEvent,
      })
    ).toBe(false);
    expect(onUntrustedEvent).toHaveBeenCalledTimes(2);
    expect(pressed).toHaveLength(2);
  });

  it('never falsely flags fast legitimate desktop keyboard or mobile touch runs', () => {
    // Fast ~3.3s human desktop run with realistic hold times (28-88ms) and finger variance
    const fastHumanLog = makeHumanKeyLog(26, 125);
    const totalMs = fastHumanLog[fastHumanLog.length - 1]![1];
    const desktopCheck = validateKeyLog({
      keyLog: fastHumanLog,
      expectedLength: 26,
      startedAtMs: 10_000,
      serverNowMs: 10_000 + totalMs + 120,
      falseStarted: false,
      inputMode: 'keyboard',
      inputIntegrity: {
        webdriverDetected: false,
        keyHoldDurationsMs: Array.from({ length: 26 }, (_, i) => 28 + ((i * 19) % 60)),
        pointerTypeSummary: 'keyboard',
      },
      strictBotHeuristics: true,
    });
    expect(desktopCheck.valid).toBe(true);
    if (desktopCheck.valid) {
      expect(desktopCheck.flaggedUnverified).toBe(false);
    }

    // Legitimate mobile phone touch run (even with 1 accidental super-quick tap)
    const phoneLog = makeHumanKeyLog(26, 195);
    const phoneTotal = phoneLog[phoneLog.length - 1]![1];
    const phoneCheck = validateKeyLog({
      keyLog: phoneLog,
      expectedLength: 26,
      startedAtMs: 20_000,
      serverNowMs: 20_000 + phoneTotal + 120,
      falseStarted: false,
      inputMode: 'pointer',
      inputIntegrity: {
        pointerHoldDurationsMs: [2, ...Array.from({ length: 25 }, (_, i) => 42 + ((i * 13) % 55))],
        pointerCenterOffsets: Array.from({ length: 26 }, (_, i) => 0.12 + ((i * 7) % 50) / 100),
        pointerTypeSummary: 'touch',
      },
      strictBotHeuristics: true,
    });
    expect(phoneCheck.valid).toBe(true);
    if (phoneCheck.valid) {
      expect(phoneCheck.flaggedUnverified).toBe(false);
    }
  });

  it('catches AI browser agents, zero-hold macros, metronome scripts, and DevTools mobile click-bots', () => {
    const humanLog = makeHumanKeyLog(26, 145);

    // 1. WebDriver / Playwright / AI browser agent
    expect(
      evaluateInputIntegrity({
        keyLog: humanLog,
        inputMode: 'keyboard',
        telemetry: { webdriverDetected: true, pointerTypeSummary: 'keyboard' },
      }).flaggedUnverified
    ).toBe(true);

    // 2. Metronome script (exact 150ms spacing across 26 letters -> stdDev 0ms)
    expect(
      evaluateInputIntegrity({
        keyLog: makeRoboticKeyLog(26, 150),
        inputMode: 'keyboard',
        strictBotHeuristics: true,
      }).flaggedUnverified
    ).toBe(true);

    // 3. Zero-hold physical keyboard macro (24/26 keys held <= 2ms)
    expect(
      evaluateInputIntegrity({
        keyLog: humanLog,
        inputMode: 'keyboard',
        telemetry: {
          keyHoldDurationsMs: [...Array(24).fill(1), 15, 22],
          pointerTypeSummary: 'keyboard',
        },
      }).flaggedUnverified
    ).toBe(true);

    // 4. DevTools Mobile View / Playwright .click() bot hitting exact dead-center of 26 keys
    expect(
      evaluateInputIntegrity({
        keyLog: humanLog,
        inputMode: 'pointer',
        telemetry: {
          pointerCenterOffsets: Array(26).fill(0.002),
          pointerTypeSummary: 'touch',
        },
      }).flaggedUnverified
    ).toBe(true);

    // 5. DevTools Mobile View / click-bot with 0ms press-release holds across 26 taps
    expect(
      evaluateInputIntegrity({
        keyLog: humanLog,
        inputMode: 'pointer',
        telemetry: {
          pointerHoldDurationsMs: Array(26).fill(0),
          pointerTypeSummary: 'touch',
        },
      }).flaggedUnverified
    ).toBe(true);

    // 6. Desktop mouse bypass on a standard non-clickOnly mode
    expect(
      evaluateInputIntegrity({
        keyLog: humanLog,
        clickOnly: false,
        inputMode: 'pointer',
        telemetry: { pointerTypeSummary: 'mouse' },
      }).flaggedUnverified
    ).toBe(true);

    // 7. Daily Troll click-bot detection
    const pranks = getDailyTrollPranks('2026-12-16').filter(
      (p) => p.kind !== 'detour' && p.kind !== 'rewind' && p.kind !== 'double-tap'
    );
    const trollBotCheck = validateTrollKeyLog({
      pranks,
      keyLog: humanLog,
      startedAtMs: 10_000,
      serverNowMs: 10_000 + humanLog[25]![1] + 200,
      inputIntegrity: { pointerCenterOffsets: Array(26).fill(0) },
    });
    expect(trollBotCheck.valid).toBe(true);
    expect(trollBotCheck.flaggedUnverified).toBe(true);
  });

  it('sanitizes oversized/malformed telemetry payloads and keeps flagged bot runs off local leaderboards silently', async () => {
    const clean = sanitizeInputIntegrity({
      webdriverDetected: 'not-a-bool',
      untrustedEvents: 99999,
      keyHoldDurationsMs: Array.from({ length: 200 }, (_, i) => i),
      pointerTypeSummary: 'invalid-mode',
    });
    expect(clean?.webdriverDetected).toBeUndefined();
    expect(clean?.untrustedEvents).toBe(1000);
    expect(clean?.keyHoldDurationsMs).toHaveLength(64);
    expect(clean?.pointerTypeSummary).toBeUndefined();

    // Flagged bot run in localStore.finishSoloRace never posts to Sprint PB
    const started = await localStore.startRace({ mode: 'sprint' });
    const botLog = makeRoboticKeyLog(26, 155);
    const res = await localStore.finishSoloRace({
      raceId: started.raceId,
      mode: 'sprint',
      keyLog: botLog,
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
      inputIntegrity: { webdriverDetected: true, pointerTypeSummary: 'keyboard' },
    });
    expect(res.unverified).toBe(true);
    expect(res.profile.sprintPbMs).toBeNull();

    // ResultView uses neutral generic copy without leaking exact anti-bot rules
    const resultSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'client', 'views', 'ResultView.tsx'),
      'utf8'
    );
    expect(resultSrc).toContain('Run flagged as unverified for anti-cheat review');
    expect(resultSrc).not.toContain('zero-key-hold');
    expect(resultSrc).not.toContain('dead-center-clicks');
  });
});
