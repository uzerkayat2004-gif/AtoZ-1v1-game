import { describe, expect, it } from 'vitest';
import { ALPHABET, generateSequence } from '../src/shared/sequences';
import {
  beginRace,
  computeAccuracy,
  createTypingState,
  FALSE_START_STUN_MS,
  formatLimitSeconds,
  MISTAKE_STUN_MS,
  processTypingKey,
} from '../src/shared/typingEngine';

describe('Sequence generation & typing engine', () => {
  it('generates valid 26-letter classic, reverse, and shuffled sequences', () => {
    const classic = generateSequence('classic');
    const reverse = generateSequence('reverse');
    const shuffled = generateSequence('shuffled');

    expect(classic.join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    expect(reverse.join('')).toBe('ZYXWVUTSRQPONMLKJIHGFEDCBA');
    expect(shuffled).toHaveLength(26);
    expect([...shuffled].sort().join('')).toBe(ALPHABET.join(''));
  });

  it('ignores keys pressed before GO in ready or countdown phases with zero mistakes', () => {
    const readyState = createTypingState(ALPHABET, 'ready');
    expect(processTypingKey(readyState, 'a', 100)).toEqual({ type: 'ignored' });

    const countdownState = createTypingState(ALPHABET, 'countdown');
    for (let i = 0; i < 12; i++) {
      expect(processTypingKey(countdownState, ALPHABET[i]!, 500 + i * 25)).toEqual({ type: 'ignored' });
    }
    expect(countdownState.mistakes).toBe(0);
    expect(computeAccuracy(countdownState.cursor, countdownState.mistakes)).toBe(100);

    const started = beginRace(countdownState, 1000);
    const unlocked = processTypingKey(started, 'a', 1050);
    expect(unlocked.type).toBe('hit');
  });

  it('triggers 250ms mistake stun lockout on wrong key and records keyLog accurately', () => {
    let state = beginRace(createTypingState(ALPHABET, 'countdown'), 1000);

    const hitA = processTypingKey(state, 'A', 1100);
    expect(hitA.type).toBe('hit');
    if (hitA.type !== 'hit') throw new Error('expected hit');
    state = hitA.state;
    expect(state.cursor).toBe(1);

    const miss = processTypingKey(state, 'z', 1150);
    expect(miss.type).toBe('miss');
    if (miss.type !== 'miss') throw new Error('expected miss');
    state = miss.state;
    expect(state.mistakes).toBe(1);
    expect(state.stunnedUntilMs).toBe(1150 + MISTAKE_STUN_MS);

    const blocked = processTypingKey(state, 'b', 1250);
    expect(blocked.type).toBe('stunned-locked');

    const hitB = processTypingKey(state, 'b', 1405);
    expect(hitB.type).toBe('hit');
    if (hitB.type !== 'hit') throw new Error('expected hit');
    expect(hitB.state.keyLog).toEqual([
      [0, 100, true],
      [1, 150, false],
      [1, 405, true],
    ]);
  });

  it('completes a full A->Z sprint and computes accuracy accurately', () => {
    let state = beginRace(createTypingState(ALPHABET, 'countdown'), 1000);
    for (let i = 0; i < ALPHABET.length; i++) {
      const letter = ALPHABET[i];
      if (!letter) throw new Error('missing letter');
      const res = processTypingKey(state, letter, 1050 + i * 100);
      expect(res.type).toBe('hit');
      if (res.type === 'hit') {
        state = res.state;
        if (i === ALPHABET.length - 1) {
          expect(res.completed).toBe(true);
          expect(res.elapsedMs).toBe(2550);
        }
      }
    }
    expect(state.keyLog).toHaveLength(26);
    expect(computeAccuracy(26, 2)).toBe(92.9);
  });

  it('formats round limits cleanly in whole seconds and preserves tenths when needed', () => {
    expect(formatLimitSeconds(30000)).toBe('30s');
    expect(formatLimitSeconds(12000)).toBe('12s');
    expect(formatLimitSeconds(60000)).toBe('60s');
    expect(formatLimitSeconds(8500)).toBe('8.5s');
  });
});
