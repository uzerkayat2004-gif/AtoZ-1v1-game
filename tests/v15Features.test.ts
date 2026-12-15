import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  formatLocalAndUtcTime,
  formatLocalResetTimeShort,
  formatShortUtcDate,
  getAtoZDayIndex,
  resolveFriendlyTimeZoneName,
} from '../src/shared/calendar';
import {
  DAILY_ANNOUNCER_IDS,
  VOICE_CHARACTERS,
  getDailyAnnouncerForDay,
  resolveDuelExplainerCategory,
  resolveSoloExplainerCategory,
  resolveTwistExplainerCategory,
} from '../src/shared/voices';
import { SoundEngine, resolveResultVoicePriority } from '../src/client/engine/soundEngine';

describe('AtoZ v0.0.15 — 8-character voice pack, no-repeat, music toggle & timezones', () => {
  it('defines 7 distinct ElevenLabs male & female voice actors rotating across days', () => {
    expect(VOICE_CHARACTERS).toHaveLength(7);
    const males = VOICE_CHARACTERS.filter((c) => c.gender === 'male');
    const females = VOICE_CHARACTERS.filter((c) => c.gender === 'female');
    expect(males).toHaveLength(4);
    expect(females).toHaveLength(3);
    expect(DAILY_ANNOUNCER_IDS).toHaveLength(7);

    const seenSevenDays = new Set<string>();
    for (let d = 1; d <= 7; d++) {
      const dayKey = `2026-12-0${d}`;
      seenSevenDays.add(getDailyAnnouncerForDay(dayKey).id);
    }
    expect(seenSevenDays.size).toBe(7);
  });

  it('ships normalized ElevenLabs voice sprite pack with mixed male+female lines per event, friend taunts, and all explainers', () => {
    const voiceRoot = path.resolve(process.cwd(), 'public', 'audio', 'voice');
    const manifestPath = path.join(voiceRoot, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      provider: string;
      cast: Array<{ id: string; file: string; gender: string }>;
      entries: Array<{
        id: string;
        characterId: string;
        category: string;
        file: string;
        startMs: number;
        durationMs: number;
        caption: string;
        gender: string;
        available: boolean;
      }>;
    };

    expect(manifest.provider).toBe('elevenlabs-multilingual-v2');
    expect(manifest.cast).toHaveLength(7);
    for (const c of manifest.cast) {
      const mp3Abs = path.resolve(process.cwd(), 'public', c.file);
      expect(fs.existsSync(mp3Abs)).toBe(true);
      expect(fs.statSync(mp3Abs).size).toBeGreaterThan(10_000);
    }

    expect(manifest.entries.every((e) => e.available && e.caption.trim().length > 0)).toBe(true);

    const mixedCategories = [
      'taunt_start',
      'hype_win',
      'roast_lost_player',
      'roast_lost_bot',
      'hype_pb',
      'rank_up',
      'rank_down',
      'hype_streak',
      'roast_close_loss',
      'roast_solo_fail',
      'roast_sudden_death',
      'hype_rank1',
      'hype_top5',
    ];
    for (const cat of mixedCategories) {
      const pool = manifest.entries.filter((e) => e.category === cat);
      expect(pool.length, cat).toBeGreaterThanOrEqual(6);
      expect(pool.some((e) => e.gender === 'male'), `${cat} male`).toBe(true);
      expect(pool.some((e) => e.gender === 'female'), `${cat} female`).toBe(true);
    }
    expect(manifest.entries.filter((e) => e.category === 'welcome_first_visit').length).toBeGreaterThanOrEqual(2);

    // Boss & Gremlin lines
    expect(manifest.entries.filter((e) => e.category === 'boss_win').length).toBeGreaterThanOrEqual(4);
    expect(manifest.entries.filter((e) => e.category === 'boss_lose').length).toBeGreaterThanOrEqual(4);
    expect(manifest.entries.filter((e) => e.category === 'gremlin_win').length).toBeGreaterThanOrEqual(4);
    expect(manifest.entries.filter((e) => e.category === 'gremlin_lose').length).toBeGreaterThanOrEqual(4);
    expect(manifest.entries.some((e) => e.category === 'explain_troll_daily')).toBe(true);

    // Every active challenge rule maps to an available explainer
    expect(resolveSoloExplainerCategory('beat-the-clock')).toBe('explain_solo_beat_the_clock');
    expect(resolveSoloExplainerCategory('first-half-sprint')).toBe('explain_solo_first_half_sprint');
    expect(resolveDuelExplainerCategory('relay')).toBe('explain_duel_relay');
    expect(resolveDuelExplainerCategory('tug-of-war')).toBe('explain_duel_tug_of_war');
    expect(resolveDuelExplainerCategory('half-blitz')).toBe('explain_duel_half_blitz');
    expect(resolveTwistExplainerCategory('first-half')).toBe('explain_twist_first_half');
  });

  it('never repeats any of the last 5 lines a player heard', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const eightLines = Array.from({ length: 8 }, (_, i) => ({
      id: `kai:hype_win:${i + 1}`,
      characterId: 'kai',
      characterName: 'Kai',
      category: 'hype_win',
      file: 'audio/voice/cast/kai.mp3',
      startMs: i * 500,
      durationMs: 60,
      caption: `Win line ${i + 1}`,
      available: true,
    }));

    class SimpleCtx {
      state: AudioContextState = 'running';
      sampleRate = 24000;
      currentTime = 0;
      destination = {};
      createGain() {
        return {
          connect: vi.fn(),
          gain: { value: 1, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        };
      }
      createBuffer(_c: number, len: number, sr: number) {
        const d = new Float32Array(len);
        return {
          length: len,
          numberOfChannels: 1,
          sampleRate: sr,
          duration: len / sr,
          getChannelData: () => d,
          copyToChannel: () => undefined,
        };
      }
      createBufferSource() {
        const src = {
          buffer: null as unknown,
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
      async decodeAudioData() {
        return this.createBuffer(1, 2400, 24000);
      }
    }

    vi.stubGlobal('document', { baseURI: 'https://atoz.local/game.html' });
    vi.stubGlobal('window', {
      AudioContext: SimpleCtx,
      setTimeout: globalThis.setTimeout,
      location: { href: 'https://atoz.local/game.html' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        if (String(url).endsWith('manifest.json')) {
          return { ok: true, status: 200, json: async () => ({ entries: eightLines }) } as Response;
        }
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => new Uint8Array(16).buffer,
        } as Response;
      })
    );

    try {
      const engine = new SoundEngine();
      engine.setActiveAnnouncer('kai');
      const played: string[] = [];
      for (let i = 0; i < 12; i++) {
        const res = await engine.playVoiceLine('hype_win');
        expect(res.ok).toBe(true);
        const prevFive = played.slice(-5);
        expect(prevFive).not.toContain(res.lineId);
        played.push(res.lineId!);
      }
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('routes boss, sudden death, and close loss priorities cleanly', () => {
    expect(resolveResultVoicePriority({ beatBoss: true })?.category).toBe('boss_win');
    expect(resolveResultVoicePriority({ lostToBoss: true })?.category).toBe('boss_lose');
    expect(resolveResultVoicePriority({ suddenDeathDied: true })?.category).toBe(
      'roast_sudden_death'
    );
    expect(resolveResultVoicePriority({ closeLoss: true })?.category).toBe('roast_close_loss');
  });

  it('maps friendly timezone names (IST, EST/EDT, PST/PDT, GMT/BST, CET, JST) and monotonic Day N', () => {
    const dec1ResetUtc = Date.UTC(2026, 11, 1, 0, 0, 0);
    const jul1ResetUtc = Date.UTC(2026, 6, 1, 0, 0, 0);

    expect(resolveFriendlyTimeZoneName(dec1ResetUtc, 'Asia/Kolkata')).toBe('IST');
    expect(resolveFriendlyTimeZoneName(dec1ResetUtc, 'America/New_York')).toBe('EST');
    expect(resolveFriendlyTimeZoneName(jul1ResetUtc, 'America/New_York')).toBe('EDT');
    expect(resolveFriendlyTimeZoneName(dec1ResetUtc, 'America/Los_Angeles')).toBe('PST');
    expect(resolveFriendlyTimeZoneName(jul1ResetUtc, 'America/Los_Angeles')).toBe('PDT');
    expect(resolveFriendlyTimeZoneName(dec1ResetUtc, 'Europe/London')).toBe('GMT');
    expect(resolveFriendlyTimeZoneName(jul1ResetUtc, 'Europe/London')).toBe('BST');
    expect(resolveFriendlyTimeZoneName(dec1ResetUtc, 'Europe/Paris')).toBe('CET');
    expect(resolveFriendlyTimeZoneName(dec1ResetUtc, 'Asia/Tokyo')).toBe('JST');

    const istResetLabel = formatLocalResetTimeShort(Date.UTC(2026, 11, 1, 10, 0, 0), 'Asia/Kolkata');
    expect(istResetLabel).toBe('Resets 5:30 AM IST');
    expect(istResetLabel).not.toContain('GMT+5:30');

    const istWithUtc = formatLocalAndUtcTime(dec1ResetUtc, 'Asia/Kolkata');
    expect(istWithUtc).toBe('5:30 AM IST (00:00 UTC)');

    expect(formatShortUtcDate('2026-12-01')).toBe('Dec 1');
    // Dec 1 is Day 6 since epoch 2026-11-26 -> always consistent with multi-day streaks
    expect(getAtoZDayIndex('2026-12-01')).toBeGreaterThanOrEqual(6);
  });
});
