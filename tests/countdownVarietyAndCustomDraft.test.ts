import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CUSTOM_CHALLENGE_MIN_LIMIT_SEC,
  evaluateRecordedDraftGhostFit,
  validateCustomTimeLimitSec,
} from '../src/shared/customChallenge';
import { resolveReadyScreenKeyAction } from '../src/shared/ruleGate';
import { ALPHABET } from '../src/shared/sequences';
import type { KeyLogEntry } from '../src/shared/types';
import { localStore } from '../src/client/engine/localStore';
import { SoundEngine } from '../src/client/engine/soundEngine';

const ROOT = process.cwd();

function makeLog(len: number, totalMs: number): KeyLogEntry[] {
  const startMs = 100;
  const span = Math.max(200, totalMs - startMs);
  return Array.from({ length: len }, (_, idx) => {
    const t = idx === len - 1 ? totalMs : Math.round(startMs + (span * idx) / (len - 1));
    return [idx, t, true] as const;
  });
}

function makeMockAudioContextClass(playedSlices: Array<{ file: string; offsetSec: number }>, fileByBuffer: WeakMap<object, string>) {
  class MockAudioContext {
    state: AudioContextState = 'running';
    sampleRate = 44100;
    currentTime = 1.0;
    destination = {} as AudioDestinationNode;

    createGain() {
      return {
        connect: vi.fn(),
        disconnect: vi.fn(),
        gain: {
          value: 1,
          setValueAtTime: vi.fn(),
          setTargetAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          cancelScheduledValues: vi.fn(),
        },
      };
    }

    createBuffer(tag = 'sfx') {
      const buf = {
        length: 44100 * 180,
        numberOfChannels: 1,
        sampleRate: 44100,
        duration: 180,
        getChannelData: () => new Float32Array(4),
        copyToChannel: () => undefined,
      };
      fileByBuffer.set(buf, tag);
      return buf;
    }

    createBufferSource() {
      const src = {
        buffer: null as object | null,
        loop: false,
        playbackRate: { value: 1 },
        onended: null as (() => void) | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn((_when?: number, offsetSec?: number) => {
          if (src.buffer && typeof offsetSec === 'number') {
            playedSlices.push({
              file: fileByBuffer.get(src.buffer) ?? 'unknown',
              offsetSec,
            });
          }
        }),
        stop: vi.fn(),
      };
      return src;
    }

    async decodeAudioData(arr: ArrayBuffer) {
      const tag =
        arr.byteLength === 20
          ? 'countdown_cast'
          : arr.byteLength === 30
            ? 'announcer'
            : 'sfx';
      return this.createBuffer(tag);
    }

    async resume() {
      this.state = 'running';
    }
  }
  return MockAudioContext;
}

describe('Custom Draft Fit, Enter/Space/Tab Start, and 10 Countdown Voices', () => {
  beforeEach(() => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, String(v));
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
      clear: () => mem.clear(),
    };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('document', { baseURI: 'https://atoz-1v1.streamlaughs.workers.dev/play' });
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { search: '', href: 'https://atoz-1v1.streamlaughs.workers.dev/play' },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps recorded draft ghost when time limit changes within recorded speed, and rejects only when slower than tightened limit or rule/letters change', async () => {
    expect(CUSTOM_CHALLENGE_MIN_LIMIT_SEC).toBeLessThanOrEqual(4);
    expect(validateCustomTimeLimitSec('4', 10_000)).toEqual({ ok: true, value: 4000 });

    const fitAt5s = evaluateRecordedDraftGhostFit({
      recordedGhost: {
        ruleId: 'classic',
        limitMs: 10_000,
        sequence: [...ALPHABET],
        timeMs: 4200,
        offsetsMs: makeLog(26, 4200).map((k) => k[1]),
        accuracyPct: 100,
      },
      ruleId: 'classic',
      limitMs: 5000,
      sequence: ALPHABET,
    });
    expect(fitAt5s.ok).toBe(true);

    const tooSlowFor4s = evaluateRecordedDraftGhostFit({
      recordedGhost: {
        ruleId: 'classic',
        limitMs: 10_000,
        sequence: [...ALPHABET],
        timeMs: 5000,
        offsetsMs: makeLog(26, 5000).map((k) => k[1]),
        accuracyPct: 100,
      },
      ruleId: 'classic',
      limitMs: 4000,
      sequence: ALPHABET,
    });
    expect(tooSlowFor4s.ok).toBe(false);
    if (!tooSlowFor4s.ok) {
      expect(tooSlowFor4s.reason).toBe('exceeds-time-limit');
      expect(tooSlowFor4s.message).toMatch(/5\.00s.*4s/);
    }

    const ruleChanged = evaluateRecordedDraftGhostFit({
      recordedGhost: {
        ruleId: 'classic',
        limitMs: 10_000,
        sequence: [...ALPHABET],
        timeMs: 4200,
        offsetsMs: makeLog(26, 4200).map((k) => k[1]),
        accuracyPct: 100,
      },
      ruleId: 'reverse',
      limitMs: 10_000,
      sequence: [...ALPHABET].reverse(),
    });
    expect(ruleChanged.ok).toBe(false);
    if (!ruleChanged.ok) {
      expect(ruleChanged.reason).toBe('rule-or-letters-changed');
    }

    // End-to-end localStore draft record @ 10s (4.200s finish), then create @ 5s limit
    await localStore.getInit();
    const draft = await localStore.startDraftGhostRun({
      mode: 'ghost',
      ruleId: 'classic',
      limitSec: 10,
    });
    const finish = await localStore.finishDraftGhostRun({
      raceId: draft.raceId,
      keyLog: makeLog(26, 4200),
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
    });
    expect(finish.accepted).toBe(true);
    expect(finish.passed).toBe(true);

    // Must succeed without forcing another base run when lowering limit from 10s to 5s (>= 4.2s)
    const created = await localStore.createCustomChallenge({
      mode: 'ghost',
      ruleId: 'classic',
      customTitle: 'Fast 5s Sprint',
      limitSec: 5,
      playerLimit: 8,
      playerNoLimit: false,
      durationValue: 12,
      durationUnit: 'hours',
      durationNoLimit: false,
      approveJoiners: false,
      recordedGhost: finish.proposedHostGhost,
    });
    expect(created.view.challenge.status).toBe('open');
    expect(created.view.challenge.limitMs).toBe(5000);
    expect(created.view.challenge.hostTimeMs).toBe(4200);

    // Must reject when lowering limit to 4s (< 4.2s recorded base run)
    await expect(
      localStore.createCustomChallenge({
        mode: 'ghost',
        ruleId: 'classic',
        customTitle: 'Too Tight 4s',
        limitSec: 4,
        playerLimit: 8,
        playerNoLimit: false,
        durationValue: 12,
        durationUnit: 'hours',
        durationNoLimit: false,
        approveJoiners: false,
        recordedGhost: finish.proposedHostGhost,
      })
    ).rejects.toThrow(/slower than the 4s time limit/i);
  });

  it('starts any challenge on Enter or Space (including Tab onto rule-start-btn) while respecting Tab focus on other controls', () => {
    const baseCtx = {
      hasRoundOverlay: false,
      hasRuleCard: true,
      isLiveReadyCheck: false,
      isRoundBreak: false,
      selfReady: false,
    };

    expect(resolveReadyScreenKeyAction(' ', baseCtx)).toBe('start-from-rule-card');
    expect(resolveReadyScreenKeyAction('Space', baseCtx)).toBe('start-from-rule-card');
    expect(resolveReadyScreenKeyAction('Enter', { ...baseCtx, hasRuleCard: false })).toBe('start');
    expect(resolveReadyScreenKeyAction(' ', { ...baseCtx, hasRuleCard: false })).toBe('start');
    expect(resolveReadyScreenKeyAction(' ', { ...baseCtx, hasRoundOverlay: true })).toBe(
      'dismiss-round-overlay'
    );
    expect(
      resolveReadyScreenKeyAction(' ', { ...baseCtx, focusedOtherControl: true })
    ).toBe('ignore');
    expect(
      resolveReadyScreenKeyAction('Enter', { ...baseCtx, focusedOtherControl: true })
    ).toBe('ignore');
    expect(resolveReadyScreenKeyAction('z', baseCtx)).toBe('ignore');

    const arenaSrc = fs.readFileSync(
      path.join(ROOT, 'src/client/views/ArenaView.tsx'),
      'utf8'
    );
    expect(arenaSrc).toContain("dataset?.testid !== 'rule-start-btn'");
    expect(arenaSrc).toContain('!focusedOtherControl');

    const bridgeSrc = fs.readFileSync(
      path.join(ROOT, 'src/client/engine/webBridge.ts'),
      'utf8'
    );
    expect(bridgeSrc).toContain("isInteractiveButton");
  });

  it('ships 10 distinct ElevenLabs countdown voices and rotates them without repeating back-to-back', async () => {
    const mainManifestPath = path.join(ROOT, 'public/audio/voice/manifest.json');
    const cdManifestPath = path.join(ROOT, 'public/audio/voice/countdown-manifest.json');
    const cdSpritePath = path.join(ROOT, 'public/audio/voice/countdown_cast.mp3');

    const mainManifest = JSON.parse(fs.readFileSync(mainManifestPath, 'utf8'));
    const cdManifest = JSON.parse(fs.readFileSync(cdManifestPath, 'utf8'));

    expect(mainManifest.cast).toHaveLength(7);
    expect(mainManifest.entries).toHaveLength(270);
    expect(cdManifest.cast).toHaveLength(9);
    expect(cdManifest.entries).toHaveLength(54);
    expect(fs.statSync(cdSpritePath).size).toBeGreaterThan(50_000);

    const playedSlices: Array<{ file: string; offsetSec: number }> = [];
    const fileByBuffer = new WeakMap<object, string>();
    const MockCtx = makeMockAudioContextClass(playedSlices, fileByBuffer);
    vi.stubGlobal('AudioContext', MockCtx);
    vi.stubGlobal('window', {
      AudioContext: MockCtx,
      localStorage: globalThis.localStorage,
      location: { search: '', href: 'https://atoz-1v1.streamlaughs.workers.dev/play' },
    });

    // Populate voiceBuffers cleanly matching real manifest entries via fetch mock
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('audio/voice/manifest.json')) {
          return { ok: true, status: 200, json: async () => mainManifest } as Response;
        }
        if (url.endsWith('audio/voice/countdown-manifest.json')) {
          return { ok: true, status: 200, json: async () => cdManifest } as Response;
        }
        if (url.endsWith('audio/voice/countdown_cast.mp3')) {
          return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(20) } as Response;
        }
        if (url.endsWith('audio/voice/cast/announcer.mp3')) {
          return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(30) } as Response;
        }
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new ArrayBuffer(16),
        } as Response;
      })
    );

    const engine = new SoundEngine();
    await engine.ensureCountdownVoiceReady(1500);

    const actorIds = engine.getAvailableCountdownActorIds();
    expect(actorIds.length).toBe(10);
    expect(new Set(actorIds).size).toBe(10);

    const picks: string[] = [];
    for (let i = 0; i < 20; i++) {
      const scheduled = engine.scheduleCountdownAudio({
        stepCount: 3,
        profile: 'all',
        leadInSec: 0.1,
      });
      expect(scheduled).not.toBeNull();
      const actor = engine.getLastCountdownActorId();
      expect(actor).toBeTruthy();
      if (picks.length > 0) {
        expect(actor).not.toBe(picks[picks.length - 1]);
      }
      picks.push(actor!);
      scheduled?.cancel();
    }

    // All 10 unique countdown voices appear across the first shuffled 10-race deck,
    // firing real sprite offsets from both countdown_cast.mp3 and announcer.mp3
    expect(new Set(picks.slice(0, 10)).size).toBe(10);
    expect(playedSlices.some((s) => s.file === 'countdown_cast')).toBe(true);
    expect(playedSlices.some((s) => s.file === 'announcer')).toBe(true);

    // Fallback playCountdownTick keeps one actor through 3-2-1-GO then rotates on next run
    engine.playCountdownTick(3, 'all');
    const run1Actor = engine.getLastCountdownActorId();
    engine.playCountdownTick(2, 'all');
    expect(engine.getLastCountdownActorId()).toBe(run1Actor);
    engine.playCountdownTick(1, 'all');
    expect(engine.getLastCountdownActorId()).toBe(run1Actor);
    engine.playCountdownTick(0, 'all');
    expect(engine.getLastCountdownActorId()).toBe(run1Actor);

    engine.playCountdownTick(3, 'all');
    const run2Actor = engine.getLastCountdownActorId();
    expect(run2Actor).not.toBe(run1Actor);
  });
});
