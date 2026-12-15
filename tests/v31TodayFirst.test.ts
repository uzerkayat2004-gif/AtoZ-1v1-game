import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeSpriteSlicePlayback,
  SoundEngine,
  SPRITE_END_FADE_SEC,
  SPRITE_TAIL_PAD_SEC,
  resolveResultVoicePriority,
} from '../src/client/engine/soundEngine';
import {
  getDailyMetadata,
  getDailyMetadataFromLockedSchedule,
  getDuelChallengeByRuleId,
} from '../src/shared/calendar';
import {
  RULE_REGISTRY,
  formatSeriesFormatLabel,
  formatSeriesFormatShort,
  getRuleById,
  resolveDaily1v1SeriesFormat,
} from '../src/shared/rules';
import {
  SPLASH_STATS_EMPTY_TEXT,
  SPLASH_TODAY_EMPTY_TEXT,
  buildSplashChallengePresentation,
  selectTodayChallengeStats,
  selectTodayChallengeTop3,
} from '../src/shared/splashFeed';
import {
  DAILY_ANNOUNCER_IDS,
  VOICE_CHARACTERS,
  resolveRoundResultVoiceCategory,
} from '../src/shared/voices';
import type { BoardTabId, LeaderboardResponse, LeaderboardRow } from '../src/shared/types';

const MANIFEST = JSON.parse(
  readFileSync(resolve(__dirname, '..', 'public', 'audio', 'voice', 'manifest.json'), 'utf8')
) as {
  entries: Array<{
    id: string;
    characterId: string;
    category: string;
    file: string;
    startMs: number;
    durationMs: number;
    caption: string;
    available: boolean;
  }>;
};

describe('v0.0.31 Part 3 — changesTyping & 1-round (Bo1) 1v1 daily rules', () => {
  it('assigns explicit boolean changesTyping to every rule in RULE_REGISTRY', () => {
    expect(RULE_REGISTRY.length).toBe(46);
    for (const rule of RULE_REGISTRY) {
      expect(typeof rule.changesTyping).toBe('boolean');
    }
    expect(getRuleById('duel:relay')?.changesTyping).toBe(true);
    expect(getRuleById('solo:reverse')?.changesTyping).toBe(true);
    expect(getRuleById('duel:every-other')?.changesTyping).toBe(true);
    expect(getRuleById('solo:every-other')?.changesTyping).toBe(true);
    expect(getRuleById('solo:typo-tax')?.changesTyping).toBe(false);
    expect(getRuleById('solo:classic-sprint')?.changesTyping).toBe(false);
    expect(getRuleById('solo:beat-the-clock')?.changesTyping).toBe(false);
    expect(getRuleById('duel:tug-of-war')?.changesTyping).toBe(false);
    expect(getRuleById('duel:handicap')?.changesTyping).toBe(false);
    expect(getRuleById('duel:ranked')?.changesTyping).toBe(false);
  });

  it('relay day = 1 round (Bo1)', () => {
    const relayDay = getDailyMetadataFromLockedSchedule('2026-12-03', {
      dayKey: '2026-12-03',
      soloRuleId: 'solo:typo-tax',
      duelRuleId: 'duel:relay',
      twistRuleId: 'twist:first-half',
      trollRuleId: 'troll:gremlin',
      lockedAtMs: Date.now(),
    });
    expect(relayDay.solo.ruleId).toBe('solo:typo-tax');
    expect(relayDay.duel.ruleId).toBe('duel:relay');
    expect(relayDay.duel.seriesFormat).toBe(1);
    expect(formatSeriesFormatLabel(relayDay.duel.seriesFormat)).toBe('1 round');
    expect(formatSeriesFormatShort(relayDay.duel.seriesFormat)).toBe('1 round');

    const soloRelay = getDuelChallengeByRuleId('duel:relay');
    expect(soloRelay.seriesFormat).toBe(1);
  });

  it('plain day = 3 rounds (Bo3)', () => {
    const plainDay = getDailyMetadataFromLockedSchedule('2026-12-06', {
      dayKey: '2026-12-06',
      soloRuleId: 'solo:classic-sprint',
      duelRuleId: 'duel:handicap',
      twistRuleId: 'twist:first-half',
      trollRuleId: 'troll:gremlin',
      lockedAtMs: Date.now(),
    });
    expect(plainDay.duel.seriesFormat).toBe(3);
    expect(formatSeriesFormatLabel(plainDay.duel.seriesFormat)).toBe('Best of 3');
    expect(formatSeriesFormatShort(plainDay.duel.seriesFormat)).toBe('Bo3');
  });

  it('Typo Tax only = 3 rounds (Bo3)', () => {
    const typoTaxOnly = getDailyMetadataFromLockedSchedule('2026-12-11', {
      dayKey: '2026-12-11',
      soloRuleId: 'solo:typo-tax',
      duelRuleId: 'duel:tug-of-war',
      twistRuleId: 'twist:first-half',
      trollRuleId: 'troll:gremlin',
      lockedAtMs: Date.now(),
    });
    expect(typoTaxOnly.duel.seriesFormat).toBe(3);
    expect(
      resolveDaily1v1SeriesFormat([getRuleById('solo:typo-tax'), getRuleById('duel:handicap')], 3)
    ).toBe(3);
  });
});

describe('v0.0.31 Part 6 — Countdown "GO!" audio cutoff fix & sprite padding', () => {
  type MockSource = {
    buffer: AudioBuffer | null;
    playbackRate: { value: number };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    onended: ((ev: Event) => void) | null;
    stopped: boolean;
    startArgs: unknown[];
    connectedTo: unknown[];
  };

  type MockGain = {
    gain: {
      value: number;
      setValueAtTime: ReturnType<typeof vi.fn>;
      setTargetAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  };

  const origWindow = globalThis.window;

  afterEach(() => {
    vi.restoreAllMocks();
    if (origWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window: unknown }).window = origWindow;
    }
  });

  function installMockAudioContext() {
    const sources: MockSource[] = [];
    const gains: MockGain[] = [];

    class FakeAudioContext {
      currentTime = 10.0;
      state: AudioContextState = 'running';
      sampleRate = 44100;
      baseLatency = 0.01;
      outputLatency = 0.01;
      destination = { kind: 'destination' };
      resume = vi.fn().mockResolvedValue(undefined);

      createGain(): MockGain {
        const g: MockGain = {
          gain: {
            value: 1,
            setValueAtTime: vi.fn(),
            setTargetAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            cancelScheduledValues: vi.fn(),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        gains.push(g);
        return g;
      }

      createBuffer(channels: number, length: number, sampleRate: number) {
        return {
          numberOfChannels: channels,
          length,
          sampleRate,
          duration: length / sampleRate,
          getChannelData: () => new Float32Array(length),
          copyToChannel: () => undefined,
        };
      }

      createBufferSource(): MockSource {
        const src: MockSource = {
          buffer: null,
          playbackRate: { value: 1 },
          connect: vi.fn((dest: unknown) => {
            src.connectedTo.push(dest);
          }),
          disconnect: vi.fn(),
          start: vi.fn((...args: unknown[]) => {
            src.startArgs = args;
          }),
          stop: vi.fn(() => {
            src.stopped = true;
          }),
          onended: null,
          stopped: false,
          startArgs: [],
          connectedTo: [],
        };
        sources.push(src);
        return src;
      }
    }

    (globalThis as unknown as { window: unknown }).window = {
      AudioContext: FakeAudioContext,
      localStorage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
      location: { href: 'http://localhost/' },
    };

    return { sources, gains };
  }

  it('adds +120ms tail pad and 30ms fade-out cleanly inside the 180ms sprite gap for all 7 cast voices', () => {
    expect(SPRITE_TAIL_PAD_SEC).toBe(0.12);
    expect(SPRITE_END_FADE_SEC).toBe(0.03);

    // Verify all 7 ElevenLabs cast voices exist in manifest and every clip has >= 120ms gap before next clip
    const castIds = VOICE_CHARACTERS.map((c) => c.id);
    expect(castIds).toEqual([
      'announcer',
      'cohost',
      'roaster',
      'trashtalker',
      'hypeman',
      'hypequeen',
      'coach',
    ]);

    for (const charId of castIds) {
      const clips = MANIFEST.entries
        .filter((e) => e.characterId === charId && e.available && typeof e.startMs === 'number')
        .sort((a, b) => a.startMs - b.startMs);
      expect(clips.length).toBeGreaterThan(0);

      for (let i = 0; i < clips.length - 1; i++) {
        const cur = clips[i]!;
        const next = clips[i + 1]!;
        const gapMs = next.startMs - (cur.startMs + cur.durationMs);
        expect(gapMs).toBeGreaterThanOrEqual(120);
      }

      const sample = clips[0]!;
      const slice = computeSpriteSlicePlayback(sample.startMs, sample.durationMs, 600);
      expect(slice.durSec).toBeCloseTo(Math.max(0.12, sample.durationMs / 1000) + 0.12, 5);
      expect(slice.durSec - slice.fadeStartOffsetSec).toBeCloseTo(0.03, 5);
    }
  });

  it('GO clip (voice & countdown_go SFX) stays playing after race-start fires, stopActiveVoice, and first keypress', () => {
    const { sources } = installMockAudioContext();
    const engine = new SoundEngine();
    engine.unlockFromGesture();

    // Inject manifest + fake decoded buffers for SFX and all 6 announcer sprites
    const engineInternals = engine as unknown as {
      voiceManifest: typeof MANIFEST.entries;
      sfxBuffers: Map<string, AudioBuffer>;
      voiceBuffers: Map<string, AudioBuffer>;
    };
    engineInternals.voiceManifest = MANIFEST.entries;
    const fakeSfxBuf = { duration: 0.65, length: 28665, numberOfChannels: 1, sampleRate: 44100 } as AudioBuffer;
    const fakeSpriteBuf = { duration: 450, length: 450 * 44100, numberOfChannels: 1, sampleRate: 44100 } as AudioBuffer;
    engineInternals.sfxBuffers.set('countdown', fakeSfxBuf);
    engineInternals.sfxBuffers.set('countdown_go', fakeSfxBuf);
    engineInternals.sfxBuffers.set('key_correct_1', fakeSfxBuf);
    engineInternals.sfxBuffers.set('key_correct_2', fakeSfxBuf);
    engineInternals.sfxBuffers.set('key_correct_3', fakeSfxBuf);

    const goEntry = MANIFEST.entries.find((e) => e.category === 'countdown_go' && e.available)!;
    engineInternals.voiceBuffers.set(goEntry.file, fakeSpriteBuf);
    for (const announcer of DAILY_ANNOUNCER_IDS) {
      engine.setActiveAnnouncer(announcer);

      sources.length = 0;
      const scheduled = engine.scheduleCountdownAudio({
        stepCount: 3,
        profile: 'thock',
        leadInSec: 0.15,
      });
      expect(scheduled).not.toBeNull();
      expect(engine.hasActiveCountdownGo()).toBe(true);

      // Find the scheduled "GO!" voice sprite source (starts with sprite offset matching goEntry.startMs)
      const goVoiceSrc = sources.find(
        (s) =>
          s.buffer === fakeSpriteBuf &&
          typeof s.startArgs[1] === 'number' &&
          Math.abs((s.startArgs[1] as number) - goEntry.startMs / 1000) < 0.001
      );
      expect(goVoiceSrc).toBeDefined();
      // Verify +120ms tail pad on the GO voice sprite
      expect(goVoiceSrc!.startArgs[2] as number).toBeCloseTo(
        goEntry.durationMs / 1000 + 0.12,
        4
      );

      // Simulate race start transition ('countdown' -> 'racing') + stopActiveVoice + first keypress!
      scheduled!.cancel({ preserveGo: true });
      engine.stopActiveVoice();
      engine.playKeyHit(0, 'thock');

      // GO voice sprite AND GO SFX MUST STILL BE PLAYING (never stopped!)
      expect(goVoiceSrc!.stopped).toBe(false);
      expect(engine.hasActiveCountdownGo()).toBe(true);

      // Pre-GO tick sources (3, 2, 1) WERE cleaned up, while GO sources (SFX + voice) stayed alive
      const unstoppedGoCount = sources.filter((s) => !s.stopped && s.startArgs.length > 0).length;
      expect(unstoppedGoCount).toBeGreaterThanOrEqual(2);
    }
  });

  it('fallback playCountdownTick(0) stays playing after stopActiveVoice and keypress', () => {
    const { sources } = installMockAudioContext();
    const engine = new SoundEngine();
    engine.unlockFromGesture();

    const engineInternals = engine as unknown as {
      voiceManifest: typeof MANIFEST.entries;
      sfxBuffers: Map<string, AudioBuffer>;
      voiceBuffers: Map<string, AudioBuffer>;
    };
    engineInternals.voiceManifest = MANIFEST.entries;
    const goEntry = MANIFEST.entries.find(
      (e) => e.characterId === 'announcer' && e.category === 'countdown_go'
    )!;
    const fakeSfxBuf = { duration: 0.65, length: 28665, numberOfChannels: 1, sampleRate: 44100 } as AudioBuffer;
    const fakeSpriteBuf = { duration: 450, length: 450 * 44100, numberOfChannels: 1, sampleRate: 44100 } as AudioBuffer;
    engineInternals.sfxBuffers.set('countdown_go', fakeSfxBuf);
    engineInternals.sfxBuffers.set('key_correct_1', fakeSfxBuf);
    engineInternals.sfxBuffers.set('key_correct_2', fakeSfxBuf);
    engineInternals.sfxBuffers.set('key_correct_3', fakeSfxBuf);
    engineInternals.voiceBuffers.set(goEntry.file, fakeSpriteBuf);

    engine.setActiveAnnouncer('announcer');
    engine.playCountdownTick(0, 'clicky');
    expect(engine.hasActiveCountdownGo()).toBe(true);

    engine.stopActiveVoice();
    engine.playKeyHit(0, 'clicky');

    const goVoiceSrc = sources.find((s) => s.buffer === fakeSpriteBuf);
    const goSfxSrc = sources.find((s) => s.buffer === fakeSfxBuf && s.startArgs[0] === 10.0);
    expect(goVoiceSrc?.stopped).toBe(false);
    expect(goSfxSrc?.stopped).toBe(false);
    expect(engine.hasActiveCountdownGo()).toBe(true);
  });
});

describe('v0.0.31 Parts 4 & 5 — Richer feed card helpers & round/match result clips', () => {
  it('builds Today Challenge presentation for Relay + Typo Tax day', () => {
    const daily = getDailyMetadataFromLockedSchedule('2026-12-03', {
      dayKey: '2026-12-03',
      soloRuleId: 'solo:typo-tax',
      duelRuleId: 'duel:relay',
      twistRuleId: 'twist:first-half',
      trollRuleId: 'troll:gremlin',
      lockedAtMs: Date.now(),
    });
    const hero = buildSplashChallengePresentation(daily);
    expect(hero.title).toBe('Typo Tax + Relay 52');
    expect(hero.ruleLine).toBe('Type A to Z, then Z back to A. Every typo adds +0.5s.');
    expect(hero.letterCountChip).toBe('52 letters');
    expect(hero.effectChip).toBe('+0.5s per typo');
    expect(hero.roundsChip).toBe('1 round');
    expect(hero.patternTiles[0]).toBe('A');
    expect(hero.patternTiles[hero.patternTiles.length - 1]).toBe('A');
    expect(hero.patternTiles).toContain('Z');
  });

  it('selects real-player Top 3 & stats and filters bots out completely', () => {
    const row = (rank: number, userId: string, username: string, score: number, displayValue: string): LeaderboardRow => ({
      rank,
      userId,
      username,
      avatarUrl: null,
      countryCode: 'US',
      score,
      displayValue,
      rating: 1200,
      isCurrentUser: false,
    });
    const emptyBoards: Partial<Record<BoardTabId, LeaderboardResponse>> = {
      'today-solo': {
        tab: 'today-solo',
        dayKey: '2026-12-03',
        monthKey: '2026-12',
        rows: [row(1, 'bot_smart_1', 'SmartBot', 4100, '4.100s')],
        totalPlayers: 1,
        currentUserRow: null,
      },
    };
    expect(selectTodayChallengeTop3(emptyBoards)).toEqual([]);
    expect(selectTodayChallengeStats(emptyBoards).playedCount).toBe(0);
    expect(SPLASH_TODAY_EMPTY_TEXT).toBe('No times yet. Be the first.');
    expect(SPLASH_STATS_EMPTY_TEXT).toBe('Nobody has played today. Set the time.');

    const populated: Partial<Record<BoardTabId, LeaderboardResponse>> = {
      'today-solo': {
        tab: 'today-solo',
        dayKey: '2026-12-03',
        monthKey: '2026-12',
        rows: [
          row(1, 't2_a', 'swift_fox', 4320, '4.320s'),
          row(2, 't2_b', 'key_ninja', 4890, '4.890s'),
          row(3, 't2_c', 'type_lord', 5120, '5.120s'),
        ],
        totalPlayers: 14,
        currentUserRow: null,
      },
    };
    const top3 = selectTodayChallengeTop3(populated);
    expect(top3.map((r) => r.username)).toEqual(['swift_fox', 'key_ninja', 'type_lord']);
    const stats = selectTodayChallengeStats(populated);
    expect(stats).toEqual({
      playedCount: 14,
      bestTimeDisplay: '4.320s',
      bestUsername: 'swift_fox',
    });
  });

  it('verifies all round 1..5 and match win/lose voice clips exist in the ElevenLabs manifest', () => {
    expect(resolveRoundResultVoiceCategory(1, 'win')).toBe('round_1_win');
    expect(resolveRoundResultVoiceCategory(2, 'lose')).toBe('round_2_lose');
    expect(resolveRoundResultVoiceCategory(3, 'draw')).toBe('round_3_draw');

    expect(resolveResultVoicePriority({ matchWon: true })?.category).toBe('match_win');
    expect(resolveResultVoicePriority({ matchLost: true })?.category).toBe('match_lose');

    for (const r of [1, 2, 3, 4, 5]) {
      for (const outcome of ['win', 'lose', 'draw'] as const) {
        const cat = resolveRoundResultVoiceCategory(r, outcome);
        const found = MANIFEST.entries.find((e) => e.category === cat && e.available);
        expect(found, `Missing ${cat}`).toBeDefined();
      }
    }
    expect(
      MANIFEST.entries.find((e) => e.category === 'match_win' && e.available)
    ).toBeDefined();
    expect(
      MANIFEST.entries.find((e) => e.category === 'match_lose' && e.available)
    ).toBeDefined();
  });
});
