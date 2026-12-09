import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareSeamlessLoopBuffer, SoundEngine } from '../src/client/engine/soundEngine';
import { APP_VERSION } from '../src/shared/config';
import { VOICE_DUCK_GAIN_MULTIPLIER } from '../src/shared/audioScheduler';
import {
  DEFAULT_MUSIC_TRACK_ID,
  MUSIC_TRACKS,
  formatTrackDuration,
  isValidMusicTrackId,
} from '../src/shared/musicTracks';

describe('v0.0.36 music catalog, assets & licenses', () => {
  it('ships 6 seamless CC0 MP3 tracks all under 1.5 MB and documented in assets/music/LICENSES.md', () => {
    expect(APP_VERSION).toBe('1.0.0');
    expect(MUSIC_TRACKS).toHaveLength(6);
    expect(DEFAULT_MUSIC_TRACK_ID).toBe('chill-lofi');
    expect(isValidMusicTrackId('off')).toBe(true);
    expect(isValidMusicTrackId('bogus-track')).toBe(false);

const ROOT = path.resolve(__dirname, '..');

    const licensePath = path.join(ROOT, 'assets', 'music', 'LICENSES.md');
    expect(fs.existsSync(licensePath)).toBe(true);
    const licenseText = fs.readFileSync(licensePath, 'utf8');
    expect(licenseText).toContain('CC0');

    for (const track of MUSIC_TRACKS) {
      const diskPath = path.join(ROOT, 'public', track.file);
      expect(fs.existsSync(diskPath)).toBe(true);
      const stat = fs.statSync(diskPath);
      expect(stat.size).toBeGreaterThan(100_000);
      expect(stat.size).toBeLessThan(1.5 * 1024 * 1024);
      expect(licenseText).toContain(path.basename(track.file));
      expect(formatTrackDuration(track.durationSec)).toMatch(/^\d+:\d{2}$/);
    }
  });
});

describe('v0.0.36 prepareSeamlessLoopBuffer', () => {
  it('strips leading/trailing priming silence and crossfades loop boundary smoothly', () => {
    const sr = 44100;
    const primingLead = 1105;
    const primingTail = 1500;
    const bodyLen = sr; // 1.0s
    const total = primingLead + bodyLen + primingTail;
    const raw = new Float32Array(total);
    for (let i = 0; i < bodyLen; i++) {
      // Constant DC + gentle wave inside audible body
      raw[primingLead + i] = 0.5;
    }

    const fakeBuf = {
      length: total,
      numberOfChannels: 1,
      sampleRate: sr,
      duration: total / sr,
      getChannelData: () => raw,
    } as unknown as AudioBuffer;

    const createdArrays: Float32Array[] = [];
    const fakeCtx = {
      createBuffer: (channels: number, length: number, sampleRate: number) => {
        const arr = new Float32Array(length);
        createdArrays.push(arr);
        return {
          length,
          numberOfChannels: channels,
          sampleRate,
          duration: length / sampleRate,
          getChannelData: () => arr,
          copyToChannel: (src: Float32Array) => {
            arr.set(src);
          },
        } as unknown as AudioBuffer;
      },
    };

    const out = prepareSeamlessLoopBuffer(fakeCtx, fakeBuf);
    const overlap = Math.floor(sr * 0.012);
    expect(out.length).toBe(bodyLen - overlap);
    // Seam should stay smoothly around ~0.5..0.707 instead of 0 silence
    expect(Math.abs(createdArrays[0]![0] ?? 0)).toBeGreaterThan(0.4);
  });
});

describe('v0.0.36 SoundEngine BGM picker, lazy load, switching, preview, visibility & Battle Mode', () => {
  type StartedRecord = { url: string; loop: boolean; stopped: boolean };
  let fetchedUrls: string[] = [];
  let activeSources: StartedRecord[] = [];
  let ctxSuspendCalls = 0;
  let ctxResumeCalls = 0;
  let lobbyGainMock: { gain: { setTargetAtTime: ReturnType<typeof vi.fn>; setValueAtTime: ReturnType<typeof vi.fn> } };
  let previewGainMock: { gain: { setTargetAtTime: ReturnType<typeof vi.fn>; setValueAtTime: ReturnType<typeof vi.fn> } };

  beforeEach(() => {
    fetchedUrls = [];
    activeSources = [];
    ctxSuspendCalls = 0;
    ctxResumeCalls = 0;

    class MockCtx {
      state: AudioContextState = 'suspended';
      sampleRate = 44100;
      currentTime = 1.0;
      destination = {} as AudioDestinationNode;
      gains: Array<typeof lobbyGainMock> = [];

      createGain() {
        const g = {
          gain: {
            value: 1,
            setValueAtTime: vi.fn(),
            setTargetAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
        this.gains.push(g);
        if (this.gains.length === 5) lobbyGainMock = g;
        if (this.gains.length === 6) previewGainMock = g;
        return g;
      }

      createBuffer(channels: number, length: number, sampleRate: number) {
        const arr = new Float32Array(length);
        return {
          length,
          numberOfChannels: channels,
          sampleRate,
          duration: length / sampleRate,
          getChannelData: () => arr,
          copyToChannel: () => undefined,
        };
      }

      createBufferSource() {
        const record: StartedRecord = { url: '', loop: false, stopped: false };
        const src = {
          buffer: null as { tag?: string } | null,
          loop: false,
          playbackRate: { value: 1 },
          onended: null as (() => void) | null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          stop: vi.fn(() => {
            record.stopped = true;
          }),
          start: vi.fn(() => {
            record.url = src.buffer?.tag ?? 'unknown';
            record.loop = src.loop;
            activeSources.push(record);
          }),
        };
        return src;
      }

      async suspend() {
        ctxSuspendCalls += 1;
        this.state = 'suspended';
      }

      async resume() {
        ctxResumeCalls += 1;
        this.state = 'running';
      }

      async decodeAudioData(arr: ArrayBuffer) {
        const tag = new TextDecoder().decode(new Uint8Array(arr));
        return {
          length: 4,
          numberOfChannels: 1,
          sampleRate: 44100,
          duration: 60,
          tag,
          getChannelData: () => new Float32Array([0.2, 0.2, 0.2, 0.2]),
        };
      }
    }

    vi.stubGlobal('document', {
      baseURI: 'https://atoz.local/webview/build-42/game.html',
    });
    vi.stubGlobal('window', {
      AudioContext: MockCtx,
      setTimeout: globalThis.setTimeout,
      location: { href: 'https://atoz.local/webview/build-42/game.html' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url.endsWith('audio/voice/manifest.json')) {
          return { ok: true, status: 200, json: async () => ({ entries: [] }) } as Response;
        }
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new TextEncoder().encode(url).buffer,
        } as Response;
      })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function flush(n = 8) {
    for (let i = 0; i < n; i++) await Promise.resolve();
  }

  it('switches tracks mid-play smoothly with zero overlap and respects Off & Master Mute', async () => {
    const engine = new SoundEngine();
    engine.setMusicContext('menu');
    engine.unlockFromGesture();
    await new Promise((r) => setTimeout(r, 25));

    const runningAfterStart = activeSources.filter((s) => !s.stopped && s.loop);
    expect(runningAfterStart).toHaveLength(1);
    expect(runningAfterStart[0]!.url).toContain('chill-lofi.mp3');
    // Strictly lazy loaded: only chill-lofi fetched, not the other 5 tracks
    expect(fetchedUrls.some((u) => u.includes('synthwave-drive.mp3'))).toBe(false);

    // Switch mid-play to synthwave-drive -> old source stopped BEFORE new starts
    engine.configureMix({
      ...engine.getMix(),
      musicTrackId: 'synthwave-drive',
    });
    await new Promise((r) => setTimeout(r, 25));

    const runningAfterSwitch = activeSources.filter((s) => !s.stopped && s.loop);
    expect(runningAfterSwitch).toHaveLength(1);
    expect(runningAfterSwitch[0]!.url).toContain('synthwave-drive.mp3');
    expect(activeSources[0]!.stopped).toBe(true);

    // Master mute stops music
    engine.configureMix({ ...engine.getMix(), masterMuted: true });
    await new Promise((r) => setTimeout(r, 240));
    expect(activeSources.filter((s) => !s.stopped && s.loop)).toHaveLength(0);

    // Unmuting restores synthwave-drive
    engine.configureMix({ ...engine.getMix(), masterMuted: false });
    await new Promise((r) => setTimeout(r, 25));
    expect(activeSources.filter((s) => !s.stopped && s.loop)).toHaveLength(1);

    // Selecting 'off' silences BGM
    engine.configureMix({ ...engine.getMix(), musicTrackId: 'off', musicEnabled: false });
    await new Promise((r) => setTimeout(r, 240));
    expect(activeSources.filter((s) => !s.stopped && s.loop)).toHaveLength(0);
  });

  it('previews a track for 10s, pauses active BGM while previewing, and resumes on stop or timeout', async () => {
    vi.useFakeTimers();
    const engine = new SoundEngine();
    engine.setMusicContext('menu');
    engine.unlockFromGesture();
    await vi.advanceTimersByTimeAsync(20);
    await flush(10);

    expect(activeSources.filter((s) => !s.stopped && s.loop)[0]!.url).toContain('chill-lofi.mp3');

    const previewEvents: Array<string | null> = [];
    engine.subscribePreviewTrack((t) => previewEvents.push(t));

    const ok = await engine.previewMusicTrack('arcade-chiptune');
    await flush(8);
    expect(ok).toBe(true);
    expect(engine.getPreviewTrackId()).toBe('arcade-chiptune');
    expect(previewGainMock.gain.setTargetAtTime).toHaveBeenCalled();

    // Only preview is active now; chill-lofi BGM was stopped to avoid overlap
    const runningDuringPreview = activeSources.filter((s) => !s.stopped && s.loop);
    expect(runningDuringPreview).toHaveLength(1);
    expect(runningDuringPreview[0]!.url).toContain('arcade-chiptune.mp3');

    // Auto-stops cleanly at 10s and resumes selected menu track (chill-lofi)
    await vi.advanceTimersByTimeAsync(10_050);
    await flush(10);
    expect(engine.getPreviewTrackId()).toBeNull();
    expect(previewEvents).toEqual(['arcade-chiptune', null]);
    const resumed = activeSources.filter((s) => !s.stopped && s.loop);
    expect(resumed).toHaveLength(1);
    expect(resumed[0]!.url).toContain('chill-lofi.mp3');
  });

  it('ducks music to 25% during countdown + GO!, supports Battle Mode toggle, and pauses when tab hidden', async () => {
    vi.useFakeTimers();
    const engine = new SoundEngine();
    engine.configureMix({
      ...engine.getMix(),
      musicTrackId: 'focus-ambient',
      battleMusicInMatches: true,
    });
    engine.setMusicContext('menu');
    engine.unlockFromGesture();
    await flush(10);

    // Entering battle context switches to battle-mode.mp3 when battleMusicInMatches is enabled
    engine.setMusicContext('battle', 50);
    await flush(10);
    expect(activeSources.filter((s) => !s.stopped && s.loop)[0]!.url).toContain('battle-mode.mp3');

    // Scheduling countdown + GO! ducks music to 25% of musicVolume (0.35 * 0.25) and restores after GO!
    const sched = engine.scheduleCountdownAudio({ stepCount: 3, profile: 'thock' });
    expect(sched).not.toBeNull();
    expect(engine.isVoiceDuckingMusic()).toBe(true);
    const duckValues = lobbyGainMock.gain.setTargetAtTime.mock.calls.map((c) => Number(c[0]));
    expect(duckValues.some((v) => Math.abs(v - 0.35 * VOICE_DUCK_GAIN_MULTIPLIER) < 0.005)).toBe(true);

    await vi.advanceTimersByTimeAsync(4500);
    expect(engine.isVoiceDuckingMusic()).toBe(false);

    // Tab hidden pauses & suspends; visible resumes battle-mode
    const suspendsBefore = ctxSuspendCalls;
    engine.handleVisibilityChange(true);
    expect(ctxSuspendCalls).toBe(suspendsBefore + 1);
    expect(activeSources.filter((s) => !s.stopped && s.loop)).toHaveLength(0);

    const resumesBefore = ctxResumeCalls;
    engine.handleVisibilityChange(false);
    await flush(10);
    expect(ctxResumeCalls).toBeGreaterThan(resumesBefore);
    expect(activeSources.filter((s) => !s.stopped && s.loop)[0]!.url).toContain('battle-mode.mp3');
  });
});

describe('v0.0.36 local music preference persistence', () => {
  it('saves and reloads musicTrackId, musicVolume, musicEnabled, and battleMusicInMatches via localStore', async () => {
    const { localStore } = await import('../src/client/engine/localStore');
    const updated = await localStore.updatePreferences({
      musicTrackId: 'synthwave-drive',
      musicVolume: 0.55,
      musicEnabled: true,
      battleMusicInMatches: true,
    });
    expect(updated.profile.musicTrackId).toBe('synthwave-drive');
    expect(updated.profile.musicVolume).toBe(0.55);
    expect(updated.profile.musicEnabled).toBe(true);
    expect(updated.profile.battleMusicInMatches).toBe(true);
  });
});
