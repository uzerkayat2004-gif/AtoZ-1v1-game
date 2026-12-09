import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatUtcDayKeyFromDate, parseDayKeyToUtcMs, getDuelChallengeForDay, getSoloChallengeForDay } from '../src/shared/calendar';
import {
  buildCustomChallengeView,
  CUSTOM_CHALLENGE_LIVE_HOST_TIMEOUT_MS,
  formatCustomTimeLeft,
  validateCustomPlayerLimit,
  validateCustomTimeOpen,
} from '../src/shared/customChallenge';
import {
  CUSTOM_RULES,
  DUEL_RULES,
  RULE_REGISTRY,
  SOLO_RULES,
  TWIST_RULES,
  generateSequenceForRule,
  getRuleById,
  pickNoRepeatRuleForDayNumber,
} from '../src/shared/rules';
import { ALPHABET } from '../src/shared/sequences';
import {
  FRIEND_INTRO_TAUNTS,
  FRIEND_RESPECT_TAUNTS,
  FRIEND_WIN_TAUNTS,
  sanitizeCustomTauntMessage,
} from '../src/shared/taunts';
import { createTypingState, beginRace, processTypingKey } from '../src/shared/typingEngine';
import { getTwistForDay } from '../src/shared/twists';
import type { CustomChallenge, GhostRun } from '../src/shared/types';
import { DAILY_ANNOUNCER_IDS, VOICE_CHARACTERS } from '../src/shared/voices';
import {
  detectShareImageCapabilities,
  getOrderedResultImageActions,
} from '../src/client/utils/shareImage';

function addDays(dayKey: string, delta: number): string {
  return formatUtcDayKeyFromDate(new Date(parseDayKeyToUtcMs(dayKey) + delta * 86_400_000));
}

describe('AtoZ v0.0.17 — Canonical Rules, Sequences & Voice Lockstep (Sections 7 & 8)', () => {
  it('has 46 canonical rules with unique ruleId, unique explainerClipId, and exact manifest entries', () => {
    expect(RULE_REGISTRY).toHaveLength(46);
    expect(SOLO_RULES).toHaveLength(16);
    expect(DUEL_RULES).toHaveLength(10);
    expect(TWIST_RULES).toHaveLength(10);
    expect(CUSTOM_RULES).toHaveLength(7);

    const ruleIds = new Set(RULE_REGISTRY.map((r) => r.ruleId));
    const clipIds = new Set(RULE_REGISTRY.map((r) => r.explainerClipId));
    expect(ruleIds.size).toBe(RULE_REGISTRY.length);
    expect(clipIds.size).toBe(RULE_REGISTRY.length);

    // Explicitly verify Relay never aliases double_atoz
    const relay = getRuleById('duel:relay');
    expect(relay).toBeDefined();
    expect(relay!.explainerClipId).toBe('explain_duel_relay');
    expect(relay!.explainerClipId).not.toBe('explain_duel_double_atoz');

    const manifestPath = path.resolve(process.cwd(), 'public', 'audio', 'voice', 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      entries: Array<{
        characterId: string;
        category: string;
        caption: string;
        available: boolean;
      }>;
    };

    for (const rule of RULE_REGISTRY) {
      const hit = manifest.entries.find(
        (e) => e.category === rule.explainerClipId && e.available
      );
      expect(hit, `Missing clip for ${rule.ruleId}`).toBeDefined();
      expect(hit!.caption).toBe(rule.explainerScript);
    }
  });

  it('generates exact sequences for every Solo, 1v1, Twist, and Custom rule including all v0.0.17 rules', () => {
    for (const rule of RULE_REGISTRY) {
      const seq = generateSequenceForRule(rule.ruleId, { seed: '2026-12-01:test', roundNumber: 1 });
      expect(seq, `Length mismatch for ${rule.ruleId}`).toHaveLength(rule.letterCount);
    }

    // Spot-check exact shapes of key rules
    const sandwich = generateSequenceForRule('solo:alphabet-sandwich', { seed: '2026-12-01', roundNumber: 1 });
    expect(sandwich.slice(0, 6)).toEqual(['A', 'Z', 'B', 'Y', 'C', 'X']);
    expect(sandwich.slice(-2)).toEqual(['M', 'N']);

    const skipTwo = generateSequenceForRule('solo:skip-two', { seed: '2026-12-01', roundNumber: 1 });
    expect(skipTwo).toEqual(['A', 'D', 'G', 'J', 'M', 'P', 'S', 'V', 'Y']);

    const relay = generateSequenceForRule('duel:relay', { seed: '2026-12-01', roundNumber: 1 });
    expect(relay.slice(0, 26)).toEqual(ALPHABET);
    expect(relay.slice(26, 52)).toEqual([...ALPHABET].reverse());

    const countdownSprint = generateSequenceForRule('solo:countdown-sprint', {
      seed: '2026-12-01',
      roundNumber: 1,
    });
    expect(countdownSprint).toHaveLength(104);

    // Bo7 mixed varies across rounds 1..7 and declares Best of 7
    const bo7 = getRuleById('duel:bo7-mixed')!;
    expect(bo7.seriesFormat).toBe(7);
    expect(bo7.mixedBo7).toBe(true);
    const roundSeqs = [1, 2, 3, 4, 5, 6, 7].map((r) =>
      generateSequenceForRule('duel:bo7-mixed', { seed: '2026-12-01:m1', roundNumber: r }).join('')
    );
    expect(new Set(roundSeqs).size).toBe(7);

    // Check flag properties on new rules
    expect(getRuleById('solo:capitals-only')?.requireShift).toBe(true);
    expect(getRuleById('solo:typo-tax')?.typoTaxMs).toBe(500);
    expect(getRuleById('solo:memory-flash')?.memoryFlashMs).toBe(3000);
    expect(getRuleById('duel:tug-of-war')?.tugOfWar).toBe(true);
    expect(getRuleById('duel:steal')?.stealOnMistake).toBe(true);
    expect(getRuleById('duel:pressure')?.pressureShrink).toBe(true);
  });

  it('prevents any Solo, 1v1, or Twist rule from repeating inside a 7-day window', () => {
    const soloHist: string[] = [];
    const duelHist: string[] = [];
    const twistHist: string[] = [];
    for (let d = 0; d < 90; d++) {
      const dayKey = addDays('2026-11-26', d);
      const s = getSoloChallengeForDay(dayKey);
      const du = getDuelChallengeForDay(dayKey);
      const tw = getTwistForDay(dayKey);

      expect(soloHist.slice(-6)).not.toContain(s.ruleId);
      expect(duelHist.slice(-6)).not.toContain(du.ruleId);
      expect(twistHist.slice(-6)).not.toContain(tw.id);

      soloHist.push(s.ruleId);
      duelHist.push(du.ruleId);
      twistHist.push(tw.id);
    }

    const picked = pickNoRepeatRuleForDayNumber('test-salt', SOLO_RULES, 500);
    expect(picked.mode).toBe('solo');
  });

  it('supports Typo Tax zero-stun typingEngine option while still logging mistakes', () => {
    const startState = beginRace(createTypingState(['A', 'B', 'C'], 'countdown'), 1000);
    const miss = processTypingKey(startState, 'Z', 1100, { mistakeStunMs: 0 });
    expect(miss.type).toBe('miss');
    if (miss.type === 'miss') {
      expect(miss.state.mistakes).toBe(1);
      expect(miss.state.stunnedUntilMs).toBe(0);
      expect(miss.state.keyLog).toHaveLength(1);
      // Immediate next correct hit at 1110ms (no stun lock!)
      const hit = processTypingKey(miss.state, 'A', 1110, { mistakeStunMs: 0 });
      expect(hit.type).toBe('hit');
    }
  });
});

describe('AtoZ v0.0.17 — Ghost-or-Live Custom Challenges & Safety', () => {
  it('validates typeable Player Limit (1-999 / No limit) and Time Open (5m-30d / No limit)', () => {
    expect(validateCustomPlayerLimit('0', false).ok).toBe(false);
    expect(validateCustomPlayerLimit('-5', false).ok).toBe(false);
    expect(validateCustomPlayerLimit('1000', false).ok).toBe(false);
    expect(validateCustomPlayerLimit('12.5', false).ok).toBe(false);
    expect(validateCustomPlayerLimit('abc', false).ok).toBe(false);
    expect(validateCustomPlayerLimit('', false).ok).toBe(false);
    expect(validateCustomPlayerLimit('1', false)).toEqual({ ok: true, value: 1 });
    expect(validateCustomPlayerLimit('999', false)).toEqual({ ok: true, value: 999 });
    expect(validateCustomPlayerLimit('', true)).toEqual({ ok: true, value: null });

    expect(validateCustomTimeOpen('4', 'minutes', false).ok).toBe(false);
    expect(validateCustomTimeOpen('0', 'hours', false).ok).toBe(false);
    expect(validateCustomTimeOpen('31', 'days', false).ok).toBe(false);
    expect(validateCustomTimeOpen('721', 'hours', false).ok).toBe(false);
    expect(validateCustomTimeOpen('1.5', 'hours', false).ok).toBe(false);
    expect(validateCustomTimeOpen('5', 'minutes', false)).toMatchObject({
      ok: true,
      value: { durationMs: 300_000 },
    });
    expect(validateCustomTimeOpen('30', 'days', false)).toMatchObject({
      ok: true,
      value: { durationMs: 30 * 86_400_000 },
    });
    expect(validateCustomTimeOpen('', 'hours', true)).toMatchObject({
      ok: true,
      value: { durationMs: null, label: 'Open, no time limit' },
    });
    expect(formatCustomTimeLeft(null, 1000)).toBe('Open, no time limit');
  });

  it('falls back to Ghost after 5m host absence on Live challenges with a ghost, or closes without one', () => {
    const sampleGhost: GhostRun = {
      userId: 'u_host',
      username: 'HostUser',
      avatarUrl: null,
      totalMs: 8800,
      offsetsMs: [340],
      isBot: false,
    };
    const baseChallenge: CustomChallenge = {
      id: 'c_live_1',
      dayKey: '2026-12-01',
      hostUserId: 'u_host',
      hostUsername: 'HostUser',
      hostAvatarUrl: null,
      hostCountryCode: 'US',
      mode: 'live',
      ruleId: 'classic',
      ruleLabel: 'Classic A→Z',
      ruleDescription: 'Standard A to Z.',
      limitMs: 30_000,
      clickOnly: false,
      suddenDeath: false,
      blackoutImmediate: false,
      mirrored: false,
      sequence: ALPHABET,
      playerLimit: 10,
      durationHours: 1,
      durationMs: 3_600_000,
      approveJoiners: false,
      status: 'open',
      hostTimeMs: 8800,
      hostGhost: sampleGhost,
      hostLastActiveAt: 1_000_000,
      participants: {},
      entries: [],
      createdAt: 1_000_000,
      expiresAt: 10_000_000,
    };

    const withGhostView = buildCustomChallengeView({
      challenge: baseChallenge,
      viewerUserId: 'u_guest',
      remainingDailyQuota: 3,
      nowMs: 1_000_000 + CUSTOM_CHALLENGE_LIVE_HOST_TIMEOUT_MS + 1000,
    });
    expect(withGhostView.hostAbsentFallbackTriggered).toBe(true);
    expect(withGhostView.isClosed).toBe(false);

    const withoutGhostView = buildCustomChallengeView({
      challenge: { ...baseChallenge, hostTimeMs: null, hostGhost: null },
      viewerUserId: 'u_guest',
      remainingDailyQuota: 3,
      nowMs: 1_000_000 + CUSTOM_CHALLENGE_LIVE_HOST_TIMEOUT_MS + 1000,
    });
    expect(withoutGhostView.hostAbsentFallbackTriggered).toBe(true);
    expect(withoutGhostView.isClosed).toBe(true);
  });

  it('ships 50 clean Friend Trash Talk clips (20 intro, 20 win, 10 respect) and enforces note safety filter', () => {
    expect(FRIEND_INTRO_TAUNTS).toHaveLength(20);
    expect(FRIEND_WIN_TAUNTS).toHaveLength(20);
    expect(FRIEND_RESPECT_TAUNTS).toHaveLength(10);
    expect(VOICE_CHARACTERS).toHaveLength(7);

    const manifestPath = path.resolve(process.cwd(), 'public', 'audio', 'voice', 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      entries: Array<{ characterId: string; id: string; tauntId?: string; available: boolean }>;
    };
    const friendEntries = manifest.entries.filter((e) => Boolean(e.tauntId) && e.available);
    expect(friendEntries.length).toBeGreaterThanOrEqual(50);

    expect(sanitizeCustomTauntMessage('Wait till you see my split!')).toEqual({
      ok: true,
      value: 'Wait till you see my split!',
    });
    expect(sanitizeCustomTauntMessage('a'.repeat(81)).ok).toBe(false);
    expect(sanitizeCustomTauntMessage('check https://example.com').ok).toBe(false);
    expect(sanitizeCustomTauntMessage('ping u/someone now').ok).toBe(false);
    expect(sanitizeCustomTauntMessage('check r/all').ok).toBe(false);
    expect(sanitizeCustomTauntMessage('ping @someone').ok).toBe(false);
    expect(sanitizeCustomTauntMessage('you suck shit').ok).toBe(false);
  });
});

describe('AtoZ v0.0.17 — Result Image Capabilities & Layout (Section 10)', () => {
  it('omits Copy text everywhere and hides Copy image when unsupported on Phone', () => {
    const mobileShareCaps = detectShareImageCapabilities({
      innerWidth: 390,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile Safari',
      hasCoarsePointer: true,
      hasFileCtor: true,
      navigatorShare: async () => undefined,
      navigatorCanShare: () => true,
      hasClipboardItem: false,
      hasAnchorDownload: true,
    });
    expect(mobileShareCaps.isMobile).toBe(true);
    expect(mobileShareCaps.canWebShareFile).toBe(true);
    expect(mobileShareCaps.canCopyImage).toBe(false);
    expect(getOrderedResultImageActions(mobileShareCaps)).toEqual([
      'download',
      'share',
    ]);

    const mobileNoShareCaps = detectShareImageCapabilities({
      innerWidth: 390,
      userAgent: 'Android Mobile Chrome',
      hasCoarsePointer: true,
      hasFileCtor: true,
      hasClipboardItem: true,
      clipboardWrite: async () => undefined,
      hasAnchorDownload: true,
    });
    expect(getOrderedResultImageActions(mobileNoShareCaps, { runtimeCopyImageBlocked: true })).toEqual([
      'download',
    ]);
  });

  it('orders Copy image, Download, Share (when supported) in one PC row with no Copy text', () => {
    const pcCaps = detectShareImageCapabilities({
      innerWidth: 1440,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0',
      hasCoarsePointer: false,
      hasFileCtor: true,
      hasClipboardItem: true,
      clipboardWrite: async () => undefined,
      navigatorShare: async () => undefined,
      navigatorCanShare: () => true,
      hasAnchorDownload: true,
    });
    expect(pcCaps.isMobile).toBe(false);
    expect(getOrderedResultImageActions(pcCaps)).toEqual([
      'copy-image',
      'download',
      'share',
    ]);
  });

  it('keeps every 1v1 duel rule seriesFormat and voiceover script aligned across all 365 days', () => {
    for (const rule of RULE_REGISTRY.filter((r) => r.mode === '1v1' || r.mode === '1v1-ranked')) {
      const script = rule.explainerScript.toLowerCase();
      if (rule.seriesFormat === 1) {
        expect(script, `${rule.ruleId} is 1 round but script mentions multi-round`).not.toMatch(
          /best of [357]|first to [34]/
        );
        expect(script, `${rule.ruleId} should announce one-round`).toMatch(/one-round/);
      } else if (rule.seriesFormat === 3) {
        expect(script, `${rule.ruleId} should announce Best of 3`).toMatch(/best of 3/);
      } else if (rule.seriesFormat === 5) {
        expect(script, `${rule.ruleId} should announce Best of 5`).toMatch(/best of 5/);
      } else if (rule.seriesFormat === 7) {
        expect(script, `${rule.ruleId} should announce Best of 7`).toMatch(/best of 7/);
      }
    }

    // Across 365 consecutive calendar days, Daily 1v1 seriesFormat must always match its own rule definition
    const startMs = parseDayKeyToUtcMs('2026-01-01');
    for (let i = 0; i < 365; i++) {
      const dayKey = formatUtcDayKeyFromDate(new Date(startMs + i * 86_400_000));
      const duel = getDuelChallengeForDay(dayKey);
      const def = getRuleById(duel.ruleId)!;
      expect(duel.seriesFormat, `Day ${dayKey} (${duel.ruleId}) seriesFormat mismatch`).toBe(
        def.seriesFormat
      );
    }
  });
});
