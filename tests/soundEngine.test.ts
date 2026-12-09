import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resolveWebviewAssetUrl,
  SoundEngine,
  type VoiceCategory,
} from '../src/client/engine/soundEngine';
import { VOICE_DUCK_GAIN_MULTIPLIER } from '../src/shared/audioScheduler';

type MockAudioBuffer = {
  length: number;
  numberOfChannels: number;
  sampleRate: number;
  duration: number;
  kind?: string | undefined;
  getChannelData: (ch: number) => Float32Array;
  copyToChannel: (src: Float32Array, ch: number, offset: number) => void;
};

function makeBuffer(sampleValue = 0.2, durationSec = 0.08, kind = 'generic'): MockAudioBuffer {
  const data = new Float32Array([sampleValue, sampleValue, sampleValue, sampleValue]);
  return {
    length: data.length,
    numberOfChannels: 1,
    sampleRate: 44100,
    duration: durationSec,
    kind,
    getChannelData: () => data,
    copyToChannel: () => undefined,
  };
}

class MockGainNode {
  connect = vi.fn();
  gain = {
    value: 1,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  };
}

class MockAudioContext {
  state: AudioContextState = 'suspended';
  sampleRate = 44100;
  currentTime = 0;
  destination = {} as AudioDestinationNode;
  resumeCalls = 0;
  startedSources: Array<{
    stateAtStart: AudioContextState;
    kind: string;
    loop: boolean;
    startedAt: number;
  }> = [];
  stoppedSources = 0;
  decodedCount = 0;
  gains: MockGainNode[] = [];
  nextDecodeHint: { durationSec: number; kind: string } = {
    durationSec: 0.08,
    kind: 'generic',
  };
  events: Array<{ type: string; kind: string; at: number }> = [];

  constructor(_opts?: AudioContextOptions) {}

  createGain() {
    const g = new MockGainNode();
    this.gains.push(g);
    return g;
  }

  createBuffer(channels: number, length: number, sampleRate: number): MockAudioBuffer {
    const data = new Float32Array(length);
    return {
      length,
      numberOfChannels: channels,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: () => data,
      copyToChannel: () => undefined,
    };
  }

  createBufferSource() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const ctx = this;
    const src = {
      buffer: null as AudioBuffer | null,
      loop: false,
      playbackRate: { value: 1 },
      onended: null as (() => void) | null,
      connect: vi.fn(),
      stop: vi.fn(() => {
        ctx.stoppedSources += 1;
      }),
      disconnect: vi.fn(),
      start: vi.fn(() => {
        const mb = src.buffer as unknown as MockAudioBuffer | null;
        const kind = mb?.kind ?? 'generic';
        const durMs = Math.max(20, Math.round((mb?.duration ?? 0.08) * 1000));
        const now = Date.now();
        ctx.startedSources.push({
          stateAtStart: ctx.state,
          kind,
          loop: src.loop,
          startedAt: now,
        });
        ctx.events.push({ type: 'start', kind, at: now });
        if (!src.loop) {
          globalThis.setTimeout(() => {
            ctx.events.push({ type: 'end', kind, at: Date.now() });
            src.onended?.();
          }, durMs);
        }
      }),
    };
    return src;
  }

  async suspend(): Promise<void> {
    this.state = 'suspended';
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = 'running';
  }

  async decodeAudioData(arr: ArrayBuffer): Promise<MockAudioBuffer> {
    this.decodedCount += 1;
    const bytes = new Uint8Array(arr);
    const kindCode = bytes[0] ?? 0;
    const durationSec = (bytes[1] ?? 6) / 100;
    const kind =
      kindCode === 1
        ? 'sting-win'
        : kindCode === 2
          ? 'sting-lose'
          : kindCode === 3
            ? 'lobby'
            : kindCode === 4
              ? 'voice'
              : 'sfx';
    return makeBuffer(0.25, durationSec, kind);
  }
}

const SAMPLE_MANIFEST = {
  entries: [
    { category: 'taunt_start', file: 'audio/voice/taunt_start/1.mp3', caption: 'Go fast.', speed: 0.9, durationMs: 2400, available: true },
    { category: 'roast_solo_fail', file: 'audio/voice/roast_solo_fail/1.mp3', caption: 'Too slow.', speed: 0.9, durationMs: 2500, available: true },
    { category: 'roast_lost_bot', file: 'audio/voice/roast_lost_bot/1.mp3', caption: 'Bot smoked you.', speed: 0.9, durationMs: 2500, available: true },
    { category: 'roast_lost_player', file: 'audio/voice/roast_lost_player/1.mp3', caption: 'Out-typed.', speed: 0.9, durationMs: 2400, available: true },
    { category: 'hype_win', file: 'audio/voice/hype_win/1.mp3', caption: 'Clean dub.', speed: 0.9, durationMs: 2300, available: true },
    { category: 'hype_pb', file: 'audio/voice/hype_pb/1.mp3', caption: 'New PB!', speed: 0.9, durationMs: 2200, available: true },
  ],
};

async function flushMicrotasks(ticks = 8): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await Promise.resolve();
  }
}

describe('soundEngine WebView audio routing, sequencing, ducking & lobby music', () => {
  let contexts: MockAudioContext[] = [];
  let fetchedUrls: string[] = [];

  beforeEach(() => {
    contexts = [];
    fetchedUrls = [];

    class TrackedAudioContext extends MockAudioContext {
      constructor(opts?: AudioContextOptions) {
        super(opts);
        contexts.push(this);
      }
    }

    vi.stubGlobal('document', {
      baseURI: 'https://atoz.local/webview/build-42/game.html',
    });
    vi.stubGlobal('window', {
      AudioContext: TrackedAudioContext,
      setTimeout: globalThis.setTimeout,
      location: { href: 'https://atoz.local/webview/build-42/game.html' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url.endsWith('audio/voice/manifest.json')) {
          return {
            ok: true,
            status: 200,
            json: async () => SAMPLE_MANIFEST,
          } as Response;
        }
        // Encode buffer type & durationMs/10 in first two bytes:
        // [kindCode (1=win,2=lose,3=lobby,4=voice,5=sfx), durationCs]
        let kind = 5;
        let durCs = 5;
        if (url.includes('music/win') || url.includes('music/pb')) {
          kind = 1;
          durCs = 12; // 120ms sting
        } else if (url.includes('music/lose')) {
          kind = 2;
          durCs = 12; // 120ms sting
        } else if (url.includes('audio/music/')) {
          kind = 3;
          durCs = 40;
        } else if (url.includes('audio/voice/')) {
          kind = 4;
          durCs = 8; // 80ms voice
        }
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new Uint8Array([kind, durCs, 3, 4]).buffer,
        } as Response;
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('resolves asset paths relative to document.baseURI without root-anchoring', () => {
    expect(resolveWebviewAssetUrl('audio/voice/manifest.json')).toBe(
      'https://atoz.local/webview/build-42/audio/voice/manifest.json'
    );
    expect(resolveWebviewAssetUrl('/audio/music/lobby.mp3')).toBe(
      'https://atoz.local/webview/build-42/audio/music/lobby.mp3'
    );
  });

  it('defaults musicVolume to 0.35, chill-lofi track, battleMusicInMatches false, voice/captions ON, mute OFF', () => {
    const engine = new SoundEngine();
    expect(engine.getMix()).toEqual({
      sfxVolume: 0.85,
      voiceVolume: 0.9,
      musicVolume: 0.35,
      musicEnabled: true,
      musicTrackId: 'chill-lofi',
      battleMusicInMatches: false,
      masterMuted: false,
      voiceEnabled: true,
      captionsEnabled: true,
      audioOffsetMs: 0,
    });
  });

  it('preloads stings, SFX and voice manifest on unlockFromGesture without eagerly fetching unselected BGM loops', async () => {
    const engine = new SoundEngine();
    engine.unlockFromGesture();
    await flushMicrotasks(12);

    expect(fetchedUrls).toContain('https://atoz.local/webview/build-42/audio/voice/manifest.json');
    expect(fetchedUrls).toContain('https://atoz.local/webview/build-42/audio/music/win.mp3');
    // Voice MP3 files stay strictly lazy-loaded until a line is actually played
    expect(fetchedUrls.some((u) => u.includes('audio/voice/roast_solo_fail/1.mp3'))).toBe(false);
    // Unselected BGM loops stay unloaded until selected/started lazily
    expect(fetchedUrls.some((u) => u.includes('chill-lofi.mp3'))).toBe(false);
    expect(fetchedUrls.some((u) => u.includes('synthwave-drive.mp3'))).toBe(false);
    expect(contexts[0]?.decodedCount).toBeGreaterThanOrEqual(6);
  });

  it('awaits ctx.resume() when suspended before starting playback and logs voice line info', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const engine = new SoundEngine();
    const res = await engine.playVoiceLine('hype_win');

    expect(res.ok).toBe(true);
    expect(res.category).toBe('hype_win');
    expect(res.file).toBe('audio/voice/hype_win/1.mp3');

    const ctx = contexts[0];
    expect(ctx?.resumeCalls).toBeGreaterThanOrEqual(1);
    expect(ctx?.startedSources[0]?.stateAtStart).toBe('running');
    expect(infoSpy).toHaveBeenCalledWith(
      '[voice] category=hype_win file=audio/voice/hype_win/1.mp3 ok=true'
    );
  });

  it('plays result sting BEFORE voice with a 300ms pause and never overlaps both', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const engine = new SoundEngine();
    engine.unlockFromGesture();
    await flushMicrotasks(12);

    const out = await engine.playResultAudioSequence({
      sting: 'lose',
      voice: { soloFailed: true },
      gapMs: 300,
    });

    expect(out.stingPlayed).toBe(true);
    expect(out.voiceOutcome?.ok).toBe(true);
    expect(out.voiceOutcome?.category).toBe('roast_solo_fail');

    const ctx = contexts[0]!;
    const stingStart = ctx.events.find((e) => e.type === 'start' && e.kind === 'sting-lose');
    const stingEnd = ctx.events.find((e) => e.type === 'end' && e.kind === 'sting-lose');
    const voiceStart = ctx.events.find((e) => e.type === 'start' && e.kind === 'voice');

    expect(stingStart).toBeDefined();
    expect(stingEnd).toBeDefined();
    expect(voiceStart).toBeDefined();
    expect(stingEnd!.at).toBeGreaterThan(stingStart!.at);
    // Voice strictly begins after sting end + ~300ms pause (allowing timer jitter down to 275ms)
    expect(voiceStart!.at - stingEnd!.at).toBeGreaterThanOrEqual(275);
  });

  it('plays only one voice line at a time and cancels any previous voice when a new one starts', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const engine = new SoundEngine();
    engine.unlockFromGesture();
    await flushMicrotasks(12);

    const firstPromise = engine.playVoiceLine('hype_win');
    const secondPromise = engine.playVoiceLine('roast_lost_player');
    const [firstRes, secondRes] = await Promise.all([firstPromise, secondPromise]);

    expect(firstRes.error).toBe('superseded');
    expect(secondRes.ok).toBe(true);
    expect(secondRes.category).toBe('roast_lost_player');
  });

  it('enforces autoplay for lobby loop, lazily loads chill-lofi, fades off for race, and ducks music to 25% during voice', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const engine = new SoundEngine();

    // Autoplay guard: must not start before first gesture unlock
    engine.setLobbyMusicWanted(true);
    await flushMicrotasks(6);
    expect(contexts).toHaveLength(0);

    // First tap unlocks & lazily starts looping selected default track (chill-lofi)
    engine.unlockFromGesture();
    await new Promise((r) => setTimeout(r, 40));
    const ctx = contexts[0]!;
    const lobbySrc = ctx.startedSources.find((s) => s.kind === 'lobby');
    expect(lobbySrc).toBeDefined();
    expect(lobbySrc?.loop).toBe(true);
    expect(fetchedUrls.some((u) => u.includes('chill-lofi.mp3'))).toBe(true);

    // Playing a voice line ducks music smoothly to 25% (0.35 * 0.25 = 0.0875) and restores on end
    const lobbyGain = ctx.gains[4]!;
    const playPromise = engine.playVoiceLine('hype_win');
    await flushMicrotasks(12);
    expect(engine.isVoiceDuckingMusic()).toBe(true);
    const duckCalls = lobbyGain.gain.setTargetAtTime.mock.calls.map((c) => Number(c[0]));
    expect(duckCalls.some((v) => Math.abs(v - 0.35 * VOICE_DUCK_GAIN_MULTIPLIER) < 0.005)).toBe(true);

    await playPromise;
    expect(engine.isVoiceDuckingMusic()).toBe(false);
    const afterRestore = lobbyGain.gain.setTargetAtTime.mock.calls.at(-1)?.[0] as number;
    expect(Math.abs(afterRestore - 0.35)).toBeLessThan(0.005);

    // Entering countdown/race stops lobby music cleanly (unless Battle Mode is enabled)
    engine.setLobbyMusicWanted(false, 20);
    await new Promise((r) => setTimeout(r, 50));
    expect(ctx.stoppedSources).toBeGreaterThanOrEqual(1);
  });

  it('keeps voice captions synced beyond 2000ms for longer 0.9x voice lines', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.useFakeTimers();
    try {
      vi.stubGlobal('window', {
        AudioContext: class extends MockAudioContext {
          constructor(opts?: AudioContextOptions) {
            super(opts);
            contexts.push(this);
          }
          override async decodeAudioData(): Promise<MockAudioBuffer> {
            return makeBuffer(0.25, 2.6, 'voice');
          }
        },
        setTimeout: globalThis.setTimeout,
        location: { href: 'https://atoz.local/webview/build-42/game.html' },
      });

      const engine = new SoundEngine();
      const seen: Array<string | null> = [];
      engine.subscribeCaptions((c) => seen.push(c?.caption ?? null));

      const p = engine.playVoiceLine('roast_solo_fail');
      await vi.advanceTimersByTimeAsync(2100);
      // Must STILL show caption past 2000ms for a 2.6s 0.9x voice clip
      expect(seen).toEqual(['Too slow.']);

      await vi.advanceTimersByTimeAsync(1200);
      await p;
      expect(seen.at(-1)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('logs clear HTTP error when voice asset returns 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('audio/voice/manifest.json')) {
          return { ok: true, status: 200, json: async () => SAMPLE_MANIFEST } as Response;
        }
        return { ok: false, status: 404 } as Response;
      })
    );
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const engine = new SoundEngine();
    const res = await engine.playVoiceLine('roast_solo_fail');

    expect(res.ok).toBe(false);
    expect(res.error).toBe('HTTP 404');
    expect(infoSpy).toHaveBeenCalledWith(
      '[voice] category=roast_solo_fail file=audio/voice/roast_solo_fail/1.mp3 ok=false error=HTTP 404'
    );
  });

  it.each<{
    label: string;
    params: Parameters<SoundEngine['triggerResultVoice']>[0];
    expectedCategory: VoiceCategory;
  }>([
    { label: 'failed solo', params: { soloFailed: true }, expectedCategory: 'roast_solo_fail' },
    { label: 'lost 1v1 human', params: { lostToHuman: true }, expectedCategory: 'roast_lost_player' },
    { label: 'lost bot match', params: { lostToBot: true }, expectedCategory: 'roast_lost_bot' },
    { label: 'duel win', params: { wonDuel: true }, expectedCategory: 'hype_win' },
    { label: 'personal best', params: { isNewPb: true }, expectedCategory: 'hype_pb' },
  ])('triggers $expectedCategory for $label', async ({ params, expectedCategory }) => {
    const engine = new SoundEngine();
    const spy = vi.spyOn(engine, 'playVoiceLine').mockResolvedValue({
      ok: true,
      category: expectedCategory,
      file: `audio/voice/${expectedCategory}/1.mp3`,
    });
    engine.triggerResultVoice(params);
    await flushMicrotasks(8);

    expect(spy).toHaveBeenCalledWith(expectedCategory, undefined);
  });

  it('never eagerly fetches multi-MB voice sprites during preloadAllAudioReady and handles SFX decode failures without throwing', async () => {
    const fetchedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url.includes('key_correct_2.mp3')) {
          return { ok: false, status: 404 } as Response;
        }
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
        } as Response;
      })
    );

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const engine = new SoundEngine();
    const ready = await engine.preloadAllAudioReady();
    expect(ready).toBe(true);
    expect(fetchedUrls.some((u) => u.includes('audio/sfx/'))).toBe(true);
    expect(fetchedUrls.some((u) => u.includes('audio/voice/cast/'))).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('key_correct_2.mp3'));
  });

  it('ships valid non-empty MP3 files for every SFX, sting, music track, and voice sprite on disk', () => {
    const dirs = ['public/audio/sfx', 'public/audio/music', 'public/audio/voice/cast'];
    for (const relDir of dirs) {
      const absDir = path.resolve(process.cwd(), relDir);
      const files = fs.readdirSync(absDir).filter((f) => f.endsWith('.mp3'));
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        const sz = fs.statSync(path.join(absDir, file)).size;
        expect(sz, `${relDir}/${file} appears truncated/empty`).toBeGreaterThan(1000);
      }
    }
  });
});
