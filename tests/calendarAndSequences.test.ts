import { describe, expect, it } from 'vitest';
import {
  formatUtcPostDate,
  formatUtcResetCountdown,
  getDailyMetadata,
  getDayNumber,
  getDuelChallengeForDay,
  getSoloChallengeForDay,
  getUtcDayKey,
  getYesterdayDayKey,
} from '../src/shared/calendar';
import {
  ALPHABET,
  generateSequence,
  getDailyDuelRoundSequence,
  getDailySoloSequence,
} from '../src/shared/sequences';

describe('Seeded sequences and daily calendar math', () => {
  it('returns identical shuffled order for the same seed and differs across seeds', () => {
    const a1 = generateSequence('shuffled', { seed: '2026-12-01:solo-random-letters' });
    const a2 = generateSequence('shuffled', { seed: '2026-12-01:solo-random-letters' });
    const b1 = generateSequence('shuffled', { seed: '2026-12-02:solo-random-letters' });

    expect(a1).toEqual(a2);
    expect(a1).not.toEqual(b1);
    expect([...a1].sort().join('')).toBe(ALPHABET.join(''));
    expect(a1).not.toEqual(ALPHABET);
  });

  it('generates 52-letter Double Sprint and 13-letter First/Second Half sequences', () => {
    const doubleSeq = getDailySoloSequence('2026-12-01', 'double-run');
    const firstHalfSeq = getDailySoloSequence('2026-12-01', 'first-half-sprint');
    const secondHalfSeq = getDailySoloSequence('2026-12-01', 'second-half-sprint');

    expect(doubleSeq).toHaveLength(52);
    expect(doubleSeq.slice(0, 26)).toEqual(ALPHABET);
    expect(doubleSeq.slice(26, 52)).toEqual(ALPHABET);

    expect(firstHalfSeq).toHaveLength(13);
    expect(firstHalfSeq[0]).toBe('A');
    expect(firstHalfSeq[12]).toBe('M');
    expect(secondHalfSeq).toHaveLength(13);
    expect(secondHalfSeq[0]).toBe('N');
    expect(secondHalfSeq[12]).toBe('Z');
  });

  it('seeds daily 1v1 random-letters deterministically by dayKey + matchId + roundNumber', () => {
    const r1 = getDailyDuelRoundSequence('2026-12-01', 'random-letters', 'm-abc', 1);
    const r1Again = getDailyDuelRoundSequence('2026-12-01', 'random-letters', 'm-abc', 1);
    const r2 = getDailyDuelRoundSequence('2026-12-01', 'random-letters', 'm-abc', 2);

    expect(r1).toEqual(r1Again);
    expect(r1).not.toEqual(r2);
  });

  it('cycles through all 16 solo daily rules, all 10 1v1 formats, and rotates Beat the Clock targets', () => {
    const baseMs = Date.UTC(2026, 10, 30);
    const seenSolo = new Set<string>();
    const seenDuel = new Set<string>();
    const btcTargets = new Set<number | null>();

    for (let idx = 0; idx < 60; idx++) {
      const dayKey = getUtcDayKey(baseMs + idx * 86_400_000, null);
      const solo = getSoloChallengeForDay(dayKey);
      const duel = getDuelChallengeForDay(dayKey);
      seenSolo.add(solo.kind);
      seenDuel.add(duel.kind);
      if (solo.kind === 'beat-the-clock') {
        btcTargets.add(solo.limitMs);
      }
    }

    expect(seenSolo.size).toBe(16);
    expect(seenDuel.size).toBe(10);
    // Beat the Clock rotates friendly targets [16000, 14000, 12000] across occurrences
    expect(btcTargets.size).toBeGreaterThanOrEqual(2);
    for (const target of btcTargets) {
      expect([16000, 14000, 12000]).toContain(target);
    }
  });

  it('formats UTC dates and post titles deterministically', () => {
    expect(getUtcDayKey(Date.UTC(2026, 10, 29, 23, 59), null)).toBe('2026-11-29');
    expect(getUtcDayKey(Date.UTC(2026, 10, 29, 23, 59), '2026-12-03')).toBe('2026-12-03');
    expect(getYesterdayDayKey('2026-12-01')).toBe('2026-11-30');
    expect(formatUtcPostDate('2026-11-05')).toBe('Nov 5, 2026');

    const meta = getDailyMetadata('2026-11-29', 7);
    expect(meta.postTitle).toContain('AtoZ Day 7: ');
    expect(meta.postTitle).toContain(meta.trollLine);
    expect(meta.postTitle).toContain(`• ${meta.solo.name} + ${meta.duel.name}`);
    expect(meta.postTitle.length).toBeLessThanOrEqual(300);
    expect(meta.postTitle).not.toContain('Nov 29');
    expect(meta.formattedDate).toBe('Nov 29, 2026');
  });

  it('formats live UTC reset countdown with local timezone and UTC reference', () => {
    const start = Date.UTC(2026, 10, 30, 0, 0, 0);
    expect(formatUtcResetCountdown(start, false)).toBe('Resets in 24h 0m');
    expect(formatUtcResetCountdown(start, true, 'Asia/Kolkata')).toContain('Resets in 24h 0m');
    expect(formatUtcResetCountdown(start, true, 'Asia/Kolkata')).toContain('(00:00 UTC)');
    expect(formatUtcResetCountdown(start, true, 'UTC')).toBe('Resets in 24h 0m · 00:00 UTC');
    expect(formatUtcResetCountdown(Date.UTC(2026, 10, 30, 18, 45, 0), false)).toBe(
      'Resets in 5h 15m'
    );
    expect(formatUtcResetCountdown(Date.UTC(2026, 10, 30, 23, 59, 30), false)).toBe(
      'Resets in 0h 0m'
    );
  });
});
