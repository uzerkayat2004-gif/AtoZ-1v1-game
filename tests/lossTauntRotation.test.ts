import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundEngine, type VoiceManifestEntry } from '../src/client/engine/soundEngine';
import {
  drawLossLineFromDeck,
  isLossVoiceCategory,
  resolveChallengeLossTaunt,
  type LossDeckStorage,
} from '../src/shared/lossTauntDeck';
import { FRIEND_WIN_TAUNTS } from '../src/shared/taunts';
import { SKIPPED_LEGACY_VOICE_IDS } from '../src/shared/voiceSkipList';
import { DAILY_ANNOUNCER_IDS } from '../src/shared/voices';

function createMemoryStorage(): LossDeckStorage & { dump(): Record<string, string> } {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    dump: () => Object.fromEntries(store.entries()),
  };
}

function makePrng(seed = 1337): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function readRealManifest(): { entries: VoiceManifestEntry[] } {
  const manifestPath = path.resolve(process.cwd(), 'public/audio/voice/manifest.json');
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { entries: VoiceManifestEntry[] };
}

class MockGain {
  connect = vi.fn();
  gain = { value: 1, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() };
}

class MockCtx {
  state: AudioContextState = 'running';
  sampleRate = 44100;
  currentTime = 0;
  destination = {} as AudioDestinationNode;

  createGain() {
    return new MockGain();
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
    const src = {
      buffer: null as AudioBuffer | null,
      loop: false,
      playbackRate: { value: 1 },
      onended: null as (() => void) | null,
      connect: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(() => {
        globalThis.setTimeout(() => src.onended?.(), 5);
      }),
    };
    return src;
  }
  async resume() {
    this.state = 'running';
  }
  async suspend() {
    this.state = 'suspended';
  }
  async decodeAudioData() {
    const data = new Float32Array(882);
    return {
      length: 882,
      numberOfChannels: 1,
      sampleRate: 44100,
      duration: 0.02,
      getChannelData: () => data,
      copyToChannel: () => undefined,
    };
  }
}

describe('Upgrade 1: Loss taunt non-repeating full-deck rotation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('plays challenger initial taunt first, rotates all 20 friend_win lines with zero repeats, and reshuffles without back-to-back repeat', () => {
    const storage = createMemoryStorage();
    const rng = makePrng(42);
    const chosenId = 'friend_win_07';
    expect(FRIEND_WIN_TAUNTS).toHaveLength(20);

    const firstCycle: string[] = [];
    for (let i = 0; i < 20; i++) {
      const res = resolveChallengeLossTaunt({
        contextKey: 'custom:chal_abc',
        initialWinId: chosenId,
        storage,
        rng,
      });
      expect(res).not.toBeNull();
      firstCycle.push(res!.taunt.id);
      if (i === 0) {
        expect(res!.usedInitialPick).toBe(true);
      } else {
        expect(res!.usedInitialPick).toBe(false);
      }
    }

    expect(firstCycle[0]).toBe(chosenId);
    expect(new Set(firstCycle).size).toBe(20);

    // Cycle #2 (losses 21..40): never repeats loss #20 back-to-back, and again hits all 20 without repeat
    const secondCycle: string[] = [];
    for (let i = 0; i < 20; i++) {
      const res = resolveChallengeLossTaunt({
        contextKey: 'custom:chal_abc',
        initialWinId: chosenId,
        storage,
        rng,
      });
      expect(res).not.toBeNull();
      expect(res!.usedInitialPick).toBe(false);
      secondCycle.push(res!.taunt.id);
    }

    expect(secondCycle[0]).not.toBe(firstCycle[19]);
    expect(new Set(secondCycle).size).toBe(20);
  });

  it('persists deck progress across page reloads and isolates distinct challenges', () => {
    const storage = createMemoryStorage();
    const rng = makePrng(99);
    const lines = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8'];

    const session1: string[] = [];
    for (let i = 0; i < 4; i++) {
      const pick = drawLossLineFromDeck({
        contextKey: 'solo:solo-daily:2026-12-05',
        category: 'roast_solo_fail',
        voiceId: 'kai',
        availableLineIds: lines,
        storage,
        rng,
      });
      session1.push(pick!.pickedId);
    }

    // Separate challenge starts fresh
    const otherChallenge = drawLossLineFromDeck({
      contextKey: 'solo:solo-sprint:2026-12-05',
      category: 'roast_solo_fail',
      voiceId: 'kai',
      availableLineIds: lines,
      storage,
      rng,
    });
    expect(otherChallenge).not.toBeNull();

    // Simulated reload on first challenge reads from same persisted storage and finishes remaining 4
    const session2: string[] = [];
    for (let i = 0; i < 4; i++) {
      const pick = drawLossLineFromDeck({
        contextKey: 'solo:solo-daily:2026-12-05',
        category: 'roast_solo_fail',
        voiceId: 'kai',
        availableLineIds: lines,
        storage,
        rng,
      });
      session2.push(pick!.pickedId);
    }

    const fullCycle = [...session1, ...session2];
    expect(new Set(fullCycle).size).toBe(8);
  });

  it('never picks skipped legacy voice IDs and rotates full 8-line pools in SoundEngine across all voices', async () => {
    const manifest = readRealManifest();
    const storage = createMemoryStorage();

    vi.stubGlobal('document', { baseURI: 'https://atoz.local/game.html' });
    vi.stubGlobal('window', {
      AudioContext: MockCtx,
      localStorage: storage,
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      location: { href: 'https://atoz.local/game.html' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('audio/voice/manifest.json')) {
          return { ok: true, status: 200, json: async () => manifest } as Response;
        }
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new Uint8Array([4, 2, 1, 2]).buffer,
        } as Response;
      })
    );

    expect(isLossVoiceCategory('roast_solo_fail')).toBe(true);
    expect(isLossVoiceCategory('friend_win')).toBe(true);
    expect(isLossVoiceCategory('hype_win')).toBe(false);

    // 1. Solo failure rotation across the full mixed male+female pool with zero repeats
    const soloPoolSize = manifest.entries.filter(
      (e) => e.category === 'roast_solo_fail' && e.available
    ).length;
    expect(soloPoolSize).toBeGreaterThanOrEqual(6);
    {
      const engine = new SoundEngine();
      const pickedIds: string[] = [];
      for (let i = 0; i < soloPoolSize; i++) {
        const outcome = await engine.playVoiceLine('roast_solo_fail', {
          suppressCaption: true,
          lossDeckContextKey: 'solo:solo-daily:2026-12-05',
        });
        expect(outcome.ok).toBe(true);
        expect(SKIPPED_LEGACY_VOICE_IDS.has(outcome.lineId ?? '')).toBe(false);
        pickedIds.push(outcome.lineId!);
      }
      expect(new Set(pickedIds).size).toBe(soloPoolSize);
    }

    // 2. Boss & Gremlin pools via new SoundEngine instances (simulating reload)
    const bossPoolSize = manifest.entries.filter(
      (e) => e.category === 'boss_lose' && e.available
    ).length;
    expect(bossPoolSize).toBeGreaterThanOrEqual(4);
    const bossEngine = new SoundEngine();
    const bossIds: string[] = [];
    for (let i = 0; i < bossPoolSize; i++) {
      const outcome = await bossEngine.playVoiceLine('boss_lose', {
        suppressCaption: true,
        lossDeckContextKey: 'twist:2026-12-05',
      });
      expect(outcome.ok).toBe(true);
      bossIds.push(outcome.lineId!);
    }
    expect(new Set(bossIds).size).toBe(bossPoolSize);

    const gremlinPoolSize = manifest.entries.filter(
      (e) => e.category === 'gremlin_lose' && e.available
    ).length;
    expect(gremlinPoolSize).toBeGreaterThanOrEqual(4);
    const gremlinEngine = new SoundEngine();
    const gremlinIds: string[] = [];
    for (let i = 0; i < gremlinPoolSize; i++) {
      const outcome = await gremlinEngine.playVoiceLine('gremlin_lose', {
        suppressCaption: true,
        lossDeckContextKey: 'troll:2026-12-05',
      });
      expect(outcome.ok).toBe(true);
      gremlinIds.push(outcome.lineId!);
    }
    expect(new Set(gremlinIds).size).toBe(gremlinPoolSize);

    // 3. Friend loss taunt via SoundEngine plays initialWinId on loss #1 then rotates across 20 lines
    const friendEngine = new SoundEngine();
    const captions: string[] = [];
    const customNotes: Array<string | undefined> = [];
    friendEngine.subscribeCaptions((c) => {
      if (c) {
        captions.push(c.caption);
        customNotes.push(c.customNote);
      }
    });

    const friendPickIds: string[] = [];
    for (let i = 0; i < 20; i++) {
      const outcome = await friendEngine.playFriendLossTaunt({
        contextKey: 'friend-duel:ROOM1:user_b',
        initialWinId: 'friend_win_12',
        senderUsername: 'Rival',
        customNote: 'Catch me if you can!',
        bypassMute: true,
      });
      expect(outcome.ok).toBe(true);
      friendPickIds.push(outcome.lineId!);
    }

    expect(friendPickIds[0]).toContain('friend_win_12');
    expect(new Set(friendPickIds).size).toBe(20);
    // Custom note accompanies initial pick on loss #1 only
    expect(customNotes[0]).toBe('Catch me if you can!');
    expect(customNotes[1]).toBeUndefined();
  });
});
