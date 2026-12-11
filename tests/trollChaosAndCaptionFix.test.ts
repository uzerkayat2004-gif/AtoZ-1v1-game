import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localStore } from '../src/client/engine/localStore';
import { QWERTY_ROWS } from '../src/shared/qwertyLayout';
import { getRuleById } from '../src/shared/rules';
import { ALPHABET } from '../src/shared/sequences';
import {
  PRANK_CATALOG,
  TROLL_CHAOS_VARIANTS,
  buildTrollKeyDisplayMap,
  buildTrollMistakeRoast,
  flipRowsTopBottom,
  getAbcdQwertyRows,
  getDailyTrollVariant,
  toMockingCase,
  validateTrollKeyLog,
} from '../src/shared/troll';
import type { KeyLogEntry } from '../src/shared/types';

const ROOT = resolve(__dirname, '..');

function makeValidSequentialLog(count: number, stepMs = 420): KeyLogEntry[] {
  const out: KeyLogEntry[] = [];
  for (let i = 0; i < count; i++) {
    out.push([i, 400 + i * stepMs, true]);
  }
  return out;
}

describe('Daily Troll meme overhaul, variants, click-only PC rule, and non-blocking captions', () => {
  it('moves voice captions in-flow above the Arena keyboard so keys are never blocked', () => {
    const gameSrc = readFileSync(resolve(ROOT, 'src/client/game.tsx'), 'utf8');
    const arenaSrc = readFileSync(resolve(ROOT, 'src/client/views/ArenaView.tsx'), 'utf8');

    expect(gameSrc).not.toContain('fixed bottom-[max(0.5rem,env(safe-area-inset-bottom))] left-1/2 z-50');
    expect(gameSrc).toContain('arenaCaptionBanner={renderVoiceCaptionBanner(true)}');

    const capIdx = arenaSrc.indexOf('{arenaCaptionBanner &&');
    const stageIdx = arenaSrc.indexOf('data-testid="arena-keyboard-stage"');
    expect(capIdx).toBeGreaterThan(-1);
    expect(stageIdx).toBeGreaterThan(capIdx);
  });

  it('enforces mouse/tap-only clickOnly parity on PC & in validation for Daily Troll', async () => {
    expect(getRuleById('troll:gremlin')?.clickOnly).toBe(true);

    const arenaSrc = readFileSync(resolve(ROOT, 'src/client/views/ArenaView.tsx'), 'utf8');
    expect(arenaSrc).toContain("session.kind === 'troll' && session.trollSession.clickOnly !== false");

    const troll = await localStore.startTroll('2026-12-11', 'gremlin-classic');
    expect(troll.clickOnly).toBe(true);

    const blockedRes = await localStore.finishTroll({
      raceId: troll.raceId,
      keyLog: makeValidSequentialLog(troll.sequence.length),
      mistakes: 0,
      falseStarted: false,
      inputMode: 'keyboard',
    });
    expect(blockedRes.accepted).toBe(false);
    expect(blockedRes.completed).toBe(false);

    const pointerRes = await localStore.finishTroll({
      raceId: troll.raceId,
      keyLog: makeValidSequentialLog(troll.sequence.length),
      mistakes: 0,
      falseStarted: false,
      inputMode: 'pointer',
    });
    expect(pointerRes.accepted).toBe(true);
    expect(pointerRes.completed).toBe(true);
  });

  it('provides 24 unique meme pranks and 6 distinct Chaos Variants (ABCD, Brainrot, Ceiling Flip, Musical Chairs, Moonwalk Z->A, Classic)', () => {
    expect(PRANK_CATALOG).toHaveLength(24);
    expect(new Set(PRANK_CATALOG.map((p) => p.kind)).size).toBe(24);
    for (const kind of [
      'tap-scramble',
      'abcd-flip',
      'meme-wording',
      'row-flip',
      'drunk-tilt',
      'meme-roast',
    ]) {
      expect(PRANK_CATALOG.some((p) => p.kind === kind)).toBe(true);
    }

    expect(TROLL_CHAOS_VARIANTS).toHaveLength(6);
    expect(new Set(TROLL_CHAOS_VARIANTS.map((v) => v.id)).size).toBe(6);

    const abcd = getAbcdQwertyRows();
    expect(abcd.flat().join('')).toBe(ALPHABET.join(''));
    expect(abcd[0]?.join('')).toBe('ABCDEFGHIJ');

    const flipped = flipRowsTopBottom(QWERTY_ROWS);
    expect(flipped[0]).toEqual([...QWERTY_ROWS[2]]);
    expect(flipped[2]).toEqual([...QWERTY_ROWS[0]]);

    const keyDisplay = buildTrollKeyDisplayMap({
      seed: '2026-12-11:brainrot',
      targetLetter: 'A',
      upcomingLetters: ['B', 'C', 'D'],
      memeKeycaps: true,
      crookedTilt: true,
    });
    expect(keyDisplay?.A?.label).toBe('A');
    expect(keyDisplay?.B?.label).toBe('B');
    expect(keyDisplay?.Z?.label).not.toBe('Z');
    expect(typeof keyDisplay?.Z?.tiltDeg).toBe('number');
    expect(buildTrollMistakeRoast(0, 'A')).toBeTruthy();
    expect(toMockingCase('click a')).toBe('ClIcK a');
  });

  it('supports moonwalk-reverse Z->A Chaos Variant and keeps non-daily variants marked as unscored practice', async () => {
    const dk = '2026-12-11';
    const daily = getDailyTrollVariant(dk);
    const reverse = await localStore.startTroll(dk, 'moonwalk-reverse');
    expect(reverse.chaosVariant?.id).toBe('moonwalk-reverse');
    expect(reverse.sequence[0]).toBe('Z');
    expect(reverse.sequence[25]).toBe('A');
    if (daily.id !== 'moonwalk-reverse') {
      expect(reverse.isPractice).toBe(true);
    }

    const adaptedPrank = reverse.pranks.find((p) => p.kind === 'fake-finish');
    if (adaptedPrank) {
      expect(adaptedPrank.taunt).toContain('forgot A');
    }

    const check = validateTrollKeyLog({
      pranks: reverse.pranks.filter((p) => p.kind !== 'detour' && p.kind !== 'rewind' && p.kind !== 'double-tap'),
      keyLog: makeValidSequentialLog(reverse.sequence.length),
      startedAtMs: 0,
      serverNowMs: 25_000,
    });
    expect(check.valid).toBe(true);
    expect(check.completed).toBe(true);
  });
});
