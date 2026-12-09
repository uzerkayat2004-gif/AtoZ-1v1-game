import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXPLAINER_LOAD_TIMEOUT_MS,
  SoundEngine,
  type ExplainerPlaybackState,
} from '../src/client/engine/soundEngine';
import { getFeatureExplainerById } from '../src/shared/featureExplainers';
import { RULE_REGISTRY } from '../src/shared/rules';

type SyncAudioEvent =
  | { type: 'playbackState'; state: ExplainerPlaybackState; reason?: string | undefined }
  | { type: 'sourceStart'; state: AudioContextState };

class SyncMockGainNode {
  connect = vi.fn();
  gain = {
    value: 1,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  };
}

class SyncMockAudioContext {
  state: AudioContextState = 'suspended';
  sampleRate = 44100;
  currentTime = 0;
  destination = {} as AudioDestinationNode;
  resumeBehavior: 'resolve-running' | 'reject' | 'hang-suspended' = 'resolve-running';
  timeline: SyncAudioEvent[];

  constructor(timeline: SyncAudioEvent[], initialState: AudioContextState = 'suspended') {
    this.timeline = timeline;
    this.state = initialState;
  }

  createGain() {
    return new SyncMockGainNode();
  }

  createBuffer(channels: number, length: number, sampleRate: number) {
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
      stop: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(() => {
        ctx.timeline.push({ type: 'sourceStart', state: ctx.state });
        globalThis.setTimeout(() => {
          src.onended?.();
        }, 10);
      }),
    };
    return src;
  }

  async suspend(): Promise<void> {
    this.state = 'suspended';
  }

  async resume(): Promise<void> {
    if (this.resumeBehavior === 'reject') {
      throw new Error('NotAllowedError');
    }
    if (this.resumeBehavior === 'hang-suspended') {
      return new Promise<void>(() => {
        // intentionally never resolves
      });
    }
    this.state = 'running';
  }

  async decodeAudioData() {
    const data = new Float32Array(4410);
    return {
      length: 4410,
      numberOfChannels: 1,
      sampleRate: 44100,
      duration: 0.1,
      getChannelData: () => data,
      copyToChannel: () => undefined,
    };
  }
}

function buildTestManifest() {
  const ranked = getFeatureExplainerById('ranked')!;
  const sampleRule = RULE_REGISTRY.find((r) => Boolean(r.explainerClipId))!;
  return {
    entries: [
      {
        id: 'kai_explain_ranked',
        category: ranked.explainerClipId,
        characterId: 'kai',
        characterName: 'Kai',
        file: 'audio/voice/kai.sprite.mp3',
        startMs: 0,
        durationMs: 40,
        caption: ranked.explainerScript,
        available: true,
      },
      {
        id: 'kai_explain_rule_sample',
        category: sampleRule.explainerClipId,
        characterId: 'kai',
        characterName: 'Kai',
        file: 'audio/voice/kai.sprite.mp3',
        startMs: 100,
        durationMs: 40,
        caption: sampleRule.explainerScript,
        available: true,
      },
      {
        id: 'gremlin_explain_troll',
        category: 'explain_troll_daily',
        characterId: 'gremlin',
        characterName: 'The Gremlin',
        file: 'audio/voice/gremlin.sprite.mp3',
        startMs: 0,
        durationMs: 40,
        caption: 'Gremlin rules.',
        available: true,
      },
    ],
  };
}

describe('Bug 6 explainer audio sync, fallback & preload deduplication', () => {
  let timeline: SyncAudioEvent[] = [];
  let contexts: SyncMockAudioContext[] = [];
  let resumeBehavior: 'resolve-running' | 'reject' | 'hang-suspended' = 'resolve-running';
  let spriteResponseMode: 'ok' | 'delayed' | 'hang' | 'http-404' = 'ok';
  let spriteFetchUrls: string[] = [];

  beforeEach(() => {
    timeline = [];
    contexts = [];
    resumeBehavior = 'resolve-running';
    spriteResponseMode = 'ok';
    spriteFetchUrls = [];

    class ConfiguredAudioContext extends SyncMockAudioContext {
      constructor() {
        super(timeline, 'suspended');
        this.resumeBehavior = resumeBehavior;
        contexts.push(this);
      }
    }

    vi.stubGlobal('document', {
      baseURI: 'https://atoz.local/game.html',
    });
    vi.stubGlobal('window', {
      AudioContext: ConfiguredAudioContext,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      location: { href: 'https://atoz.local/game.html' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('audio/voice/manifest.json')) {
          return {
            ok: true,
            status: 200,
            json: async () => buildTestManifest(),
          } as Response;
        }
        if (url.includes('audio/voice/')) {
          spriteFetchUrls.push(url);
          if (spriteResponseMode === 'http-404') {
            return { ok: false, status: 404 } as Response;
          }
          if (spriteResponseMode === 'hang') {
            return new Promise<Response>(() => {
              // hangs forever until timeout budget expires
            });
          }
          if (spriteResponseMode === 'delayed') {
            await new Promise<void>((r) => globalThis.setTimeout(r, 45));
          }
          return {
            ok: true,
            status: 200,
            arrayBuffer: async () => new Uint8Array([4, 8, 1, 2]).buffer,
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new Uint8Array([5, 5, 1, 2]).buffer,
        } as Response;
      })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stays in loading during async sprite fetch and enters playing ONLY when AudioBufferSource.start fires', async () => {
    spriteResponseMode = 'delayed';
    const engine = new SoundEngine();
    engine.setActiveAnnouncer('kai');

    const observedStates: ExplainerPlaybackState[] = [];
    const playPromise = engine.playFeatureExplainer('ranked', {
      suppressCaption: true,
      onPlaybackState: (state, reason) => {
        observedStates.push(state);
        timeline.push({ type: 'playbackState', state, reason });
      },
    });

    // While delayed fetch is in-flight, state is 'loading' and NEVER prematurely 'playing'
    await new Promise<void>((r) => globalThis.setTimeout(r, 15));
    expect(observedStates).toContain('loading');
    expect(observedStates).not.toContain('playing');

    const outcome = await playPromise;
    expect(outcome.ok).toBe(true);
    expect(observedStates).toEqual(['loading', 'loading', 'playing']);

    const startIdx = timeline.findIndex((e) => e.type === 'sourceStart');
    const playingIdx = timeline.findIndex((e) => e.type === 'playbackState' && e.state === 'playing');
    expect(startIdx).toBeGreaterThan(-1);
    expect(playingIdx).toBe(startIdx + 1);
    expect(timeline[startIdx]).toEqual({ type: 'sourceStart', state: 'running' });
  });

  it('falls back cleanly to captions-only on slow network (>3s EXPLAINER_LOAD_TIMEOUT_MS), blocked AudioContext, or 404', async () => {
    expect(EXPLAINER_LOAD_TIMEOUT_MS).toBe(3000);
    const sampleRuleId = RULE_REGISTRY.find((r) => Boolean(r.explainerClipId) && r.voiceCharacter !== 'gremlin')!.ruleId;

    // 1. Slow fetch exceeding budget -> fallback
    vi.useFakeTimers();
    spriteResponseMode = 'hang';
    const slowEngine = new SoundEngine();
    slowEngine.setActiveAnnouncer('kai');
    const slowStates: ExplainerPlaybackState[] = [];
    const slowPromise = slowEngine.playRuleExplainerSequence([sampleRuleId], {
      suppressCaption: true,
      loadTimeoutMs: EXPLAINER_LOAD_TIMEOUT_MS,
      onPlaybackState: (s) => slowStates.push(s),
    });
    await vi.advanceTimersByTimeAsync(EXPLAINER_LOAD_TIMEOUT_MS + 50);
    const slowOutcomes = await slowPromise;
    expect(slowOutcomes[0]?.ok).toBe(false);
    expect(slowOutcomes[0]?.error).toBe('load_timeout');
    expect(slowStates).not.toContain('playing');
    expect(slowStates[slowStates.length - 1]).toBe('fallback');

    vi.useRealTimers();

    // 2. Blocked / permanently suspended AudioContext -> fallback within timeout
    resumeBehavior = 'hang-suspended';
    spriteResponseMode = 'ok';
    const lockedEngine = new SoundEngine();
    lockedEngine.setActiveAnnouncer('kai');
    const lockedStates: ExplainerPlaybackState[] = [];
    const lockedOutcome = await lockedEngine.playFeatureExplainer('ranked', {
      suppressCaption: true,
      loadTimeoutMs: 80,
      onPlaybackState: (s) => lockedStates.push(s),
    });
    expect(lockedOutcome.ok).toBe(false);
    expect(lockedOutcome.error).toBe('audiocontext_locked');
    expect(lockedStates).not.toContain('playing');
    expect(lockedStates[lockedStates.length - 1]).toBe('fallback');

    // 3. Missing HTTP 404 sprite -> fallback without playing animation
    resumeBehavior = 'resolve-running';
    spriteResponseMode = 'http-404';
    const errEngine = new SoundEngine();
    errEngine.setActiveAnnouncer('kai');
    const errStates: ExplainerPlaybackState[] = [];
    const errOutcomes = await errEngine.playRuleExplainerSequence([sampleRuleId], {
      suppressCaption: true,
      onPlaybackState: (s) => errStates.push(s),
    });
    expect(errOutcomes[0]?.ok).toBe(false);
    expect(errOutcomes[0]?.error).toBe('HTTP 404');
    expect(errStates).not.toContain('playing');
    expect(errStates[errStates.length - 1]).toBe('fallback');
  });

  it('goes straight to fallback without loading or fetching sprites when muted or voice disabled', async () => {
    const engine = new SoundEngine();
    engine.setActiveAnnouncer('kai');
    engine.configureMix({
      ...engine.getMix(),
      masterMuted: true,
      voiceEnabled: true,
      voiceVolume: 0.9,
      captionsEnabled: true,
    });

    const states: ExplainerPlaybackState[] = [];
    const outcome = await engine.playFeatureExplainer('ranked', {
      suppressCaption: true,
      onPlaybackState: (s) => states.push(s),
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBe('muted');
    expect(states).toEqual(['fallback']);
    expect(spriteFetchUrls).toHaveLength(0);
  });

  it('deduplicates concurrent preloadDailyExplainersAfterFirstPaint and playFeatureExplainer sprite fetches', async () => {
    spriteResponseMode = 'delayed';
    const sampleRuleId = RULE_REGISTRY.find((r) => Boolean(r.explainerClipId) && r.voiceCharacter !== 'gremlin')!.ruleId;
    const engine = new SoundEngine();
    engine.setActiveAnnouncer('kai');

    const preloadPromise = engine.preloadDailyExplainersAfterFirstPaint([sampleRuleId]);
    const playPromise = engine.playFeatureExplainer('ranked', { suppressCaption: true });

    const [, outcome] = await Promise.all([preloadPromise, playPromise]);
    expect(outcome.ok).toBe(true);

    const kaiSpriteFetches = spriteFetchUrls.filter((u) => u.includes('kai.sprite.mp3'));
    expect(kaiSpriteFetches).toHaveLength(1);
  });
});
