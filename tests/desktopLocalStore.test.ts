import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localStore, setLocalClockOffsetMs } from '../src/client/engine/localStore';
import { sanitizeDisplayName } from '../src/client/engine/webBridge';
import type { KeyLogEntry } from '../src/shared/types';
import {
  VOICE_LINES,
  SKIPPED_LEGACY_VOICE_IDS,
  isSkippedLegacyVoiceId,
} from '../src/shared/voiceCatalog';
import { generateSequenceForRule } from '../src/shared/rules';
import { evaluateCustomChallengeEditImpact } from '../src/shared/customChallenge';

function makeValidLog(length: number, stepMs = 150, startMs = 120): KeyLogEntry[] {
  return Array.from({ length }, (_, idx) => [idx, startMs + idx * stepMs, true] as const);
}

describe('Desktop Standalone Store, Voice Catalog Filtering & Anti-Cheat', () => {
  beforeEach(() => {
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
  });

  it('ships the full ElevenLabs 7-actor manifest with zero skipped legacy lines and zero platform mentions', () => {
    const manifestPath = path.resolve(process.cwd(), 'public', 'audio', 'voice', 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      provider: string;
      cast: Array<{ id: string }>;
      entries: Array<{ id: string }>;
    };
    expect(manifest.provider).toBe('elevenlabs-multilingual-v2');
    expect(manifest.cast).toHaveLength(7);
    expect(manifest.entries.length).toBe(270);
    expect(VOICE_LINES.length).toBe(270);
    expect(SKIPPED_LEGACY_VOICE_IDS.size).toBe(0);
    expect(isSkippedLegacyVoiceId('announcer:explain_solo_classic_sprint:1')).toBe(false);

    for (const line of VOICE_LINES) {
      expect(line.text.toLowerCase()).not.toMatch(/reddit|subreddit|snoo|devvit/);
    }
  });

  it('sanitizes player display names without any u/ prefix', () => {
    expect(sanitizeDisplayName('  u/SpeedyType  ')).toBe('SpeedyType');
    expect(sanitizeDisplayName('   ')).toBe('Player');
    expect(sanitizeDisplayName('VeryLongPlayerNameThatExceedsMaxLengthHere').length).toBeLessThanOrEqual(24);
  });

  it('supports Init, Player Name rename, Solo Sprint & Daily Solo with anti-cheat enforcement', async () => {
    const init = await localStore.getInit();
    expect(init.clientPlatform).toBe('desktop');
    expect(init.profile).not.toBeNull();

    const renamed = await localStore.updatePlayerName('SpeedRunner99');
    expect(renamed.profile.username).toBe('SpeedRunner99');

    // Solo Sprint completes cleanly and updates local Sprint PB
    const sprintStart = await localStore.startRace({ mode: 'sprint' });
    expect(sprintStart.sequence).toHaveLength(26);
    await localStore.triggerRaceGo(sprintStart.raceId);

    // Reject too-fast sub-1.5s cheat
    const tooFastRes = await localStore.finishSoloRace({
      raceId: sprintStart.raceId,
      mode: 'sprint',
      keyLog: makeValidLog(26, 40, 20),
      mistakes: 0,
      falseStarted: false,
    });
    expect(tooFastRes.accepted).toBe(false);
    expect(tooFastRes.passed).toBe(false);

    // Legit Sprint completes & sets PB
    const sprint2 = await localStore.startRace({ mode: 'sprint' });
    const sprintRes = await localStore.finishSoloRace({
      raceId: sprint2.raceId,
      mode: 'sprint',
      keyLog: makeValidLog(26, 160, 120),
      mistakes: 0,
      falseStarted: false,
    });
    expect(sprintRes.accepted).toBe(true);
    expect(sprintRes.passed).toBe(true);
    expect(sprintRes.isNewPb).toBe(true);
    expect(sprintRes.timeMs).toBeGreaterThanOrEqual(4000);

    // Daily Solo updates daily completion + streak (respects today's challenge rules/limits)
    const dailyStart = await localStore.startRace({ mode: 'solo-daily', dayKey: init.todayKey });
    const dailySeq = generateSequenceForRule(dailyStart.ruleId, { seed: init.todayKey });
    expect(dailyStart.sequence).toHaveLength(dailySeq.length);

    const dailyLen = dailyStart.countdownSprint ? 45 : dailyStart.sequence.length;
    const dailyStepMs = dailyStart.limitMs
      ? Math.max(85, Math.floor((dailyStart.limitMs - 1500) / Math.max(1, dailyLen)))
      : 160;
    const dailyRes = await localStore.finishSoloRace({
      raceId: dailyStart.raceId,
      mode: 'solo-daily',
      keyLog: makeValidLog(dailyLen, dailyStepMs, 120),
      mistakes: 0,
      falseStarted: false,
      timedOut: Boolean(dailyStart.countdownSprint),
      inputMode: dailyStart.clickOnly || dailyStart.mirrored ? 'pointer' : 'keyboard',
    });
    expect(dailyRes.accepted).toBe(true);
    expect(dailyRes.passed).toBe(true);
    expect(dailyRes.streak).toBeGreaterThanOrEqual(1);
  });

  it('runs Twist, Troll, Bot Dojo, Custom Challenge create/edit impact, and Cup flow cleanly', async () => {
    const twist = await localStore.startTwist();
    const twistDone = await localStore.finishTwist({
      raceId: twist.raceId,
      keyLog: makeValidLog(twist.sequence.length, 155, 120),
      mistakes: 0,
      falseStarted: false,
    });
    expect(twistDone.accepted).toBe(true);

    const troll = await localStore.startTroll();
    expect(troll.pranks.length).toBeGreaterThanOrEqual(3);

    const dojoStart = await localStore.startDojo({
      botId: 'bot-bronze',
      sequenceMode: 'classic',
      seriesFormat: 3,
    });
    expect(dojoStart.session.bot.name).toBe('Rook_BRZ');
    await localStore.readyDojo(dojoStart.session.dojoId);
    const r1 = await localStore.finishDojoRound({
      dojoId: dojoStart.session.dojoId,
      round: 1,
      keyLog: makeValidLog(26, 140, 100),
      falseStarted: false,
      timedOut: false,
    });
    expect(r1.finished).toBe(false);
    expect(r1.session.playerScore).toBe(1);

    const customCreated = await localStore.createCustomChallenge({
      mode: 'ghost',
      ruleId: 'reverse',
      customTitle: 'Desktop Blitz',
      playerLimit: 10,
      playerNoLimit: false,
      durationValue: 24,
      durationUnit: 'hours',
      durationNoLimit: false,
      approveJoiners: false,
    });
    expect(customCreated.view.title).toBe('Desktop Blitz');
    expect(customCreated.view.challenge.postUrl).toContain('c=');

    const impact = evaluateCustomChallengeEditImpact({
      existing: customCreated.view.challenge,
      playedCount: 2,
      next: {
        mode: 'ghost',
        ruleId: 'classic',
        limitMs: 30_000,
        sequence: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
      },
    });
    expect(impact.requiresBoardReset).toBe(true);

    const cup = await localStore.joinCup();
    expect(cup.joined).toBe(true);
    expect(cup.viewerActiveMatch).not.toBeNull();
  });

  it('keeps local race countdowns aligned when server clock offset is skewed', async () => {
    setLocalClockOffsetMs(5000);
    try {
      const beforeSynced = Date.now() + 5000;
      const start = await localStore.startRace({ mode: 'sprint' });
      const go = await localStore.triggerRaceGo(start.raceId);
      expect(go.serverStartAt).toBeGreaterThanOrEqual(beforeSynced + 1900);
      expect(go.serverStartAt).toBeLessThanOrEqual(beforeSynced + 4000);

      // Simulate valid 3.8s run finishing after countdown + 3.8s in synced server time
      const finishSpy = vi.spyOn(Date, 'now').mockReturnValue(go.serverStartAt - 5000 + 3900);
      try {
        const res = await localStore.finishSoloRace({
          raceId: start.raceId,
          mode: 'sprint',
          keyLog: makeValidLog(26, 140, 120),
          mistakes: 0,
          falseStarted: false,
          timedOut: false,
        });
        expect(res.accepted).toBe(true);
        expect(res.timeMs).toBe(3620);
      } finally {
        finishSpy.mockRestore();
      }
    } finally {
      setLocalClockOffsetMs(0);
    }
  });
});
