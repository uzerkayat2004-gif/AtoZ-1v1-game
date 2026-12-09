import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCountdownNumber, markPlayerReadyInState, createInitialReadyState } from '../src/shared/readyStateMachine';
import { SoundEngine } from '../src/client/engine/soundEngine';

describe('Countdown timing (Solo 3-2-1-GO & synced 1v1 5-4-3-2-1-GO)', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { baseURI: 'https://atoz.local/game.html' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('ticks Solo 3, 2, 1, GO! in lockstep with remaining ms until serverStartAt', () => {
    const serverStartAt = 10_000 + 3000;
    const timeline = [
      { now: 10_000, expected: 3 },
      { now: 10_950, expected: 3 },
      { now: 11_000, expected: 2 },
      { now: 12_000, expected: 1 },
      { now: 12_999, expected: 1 },
      { now: 13_000, expected: 0 },
    ];

    const emitted: number[] = [];
    let lastBeep = -1;
    for (const point of timeline) {
      const step = getCountdownNumber(serverStartAt, point.now, 3);
      expect(step).toBe(point.expected);
      if (step !== lastBeep) {
        lastBeep = step;
        emitted.push(step);
      }
    }
    expect(emitted).toEqual([3, 2, 1, 0]);
  });

  it('syncs 1v1 5s countdown from shared roundStartAt so both players hear 5,4,3,2,1,GO together', () => {
    const t0 = 50_000;
    let state = createInitialReadyState({
      playerIds: ['p1', 'p2'],
      nowMs: t0,
    });
    state = markPlayerReadyInState({ state, userId: 'p1', nowMs: t0 + 400 });
    state = markPlayerReadyInState({ state, userId: 'p2', nowMs: t0 + 900 });

    expect(state.status).toBe('countdown');
    const sharedStartAt = state.roundStartAt;
    expect(sharedStartAt).toBe(t0 + 900 + 5000);

    // Sample same absolute server timestamps on Player 1 and Player 2 clients
    const ticksP1: number[] = [];
    const ticksP2: number[] = [];
    for (let dt = 0; dt <= 5000; dt += 1000) {
      const serverNow = t0 + 900 + dt;
      ticksP1.push(getCountdownNumber(sharedStartAt, serverNow, 5));
      ticksP2.push(getCountdownNumber(sharedStartAt, serverNow, 5));
    }

    expect(ticksP1).toEqual([5, 4, 3, 2, 1, 0]);
    expect(ticksP2).toEqual(ticksP1);
  });

  it('plays louder GO impact than countdown tick when playing countdown audio', () => {
    const sfxCalls: Array<{ key: string; rate: number; gainScale: number }> = [];
    const engine = new SoundEngine();
    vi.spyOn(
      engine as unknown as {
        playSfxBuffer: (k: string, r: number, g: number) => boolean;
      },
      'playSfxBuffer'
    ).mockImplementation((key, rate, gainScale) => {
      sfxCalls.push({ key, rate, gainScale });
      return true;
    });
    vi.spyOn(engine, 'playVoiceLine').mockResolvedValue({
      ok: false,
      category: 'countdown_3',
      file: 'none',
    });

    engine.playCountdownTick(3, 'thock');
    engine.playCountdownTick(2, 'thock');
    engine.playCountdownTick(1, 'thock');
    engine.playCountdownTick(0, 'thock');

    expect(sfxCalls.map((c) => c.key)).toEqual([
      'countdown',
      'countdown',
      'countdown',
      'countdown_go',
    ]);
    const tickGain = sfxCalls[0]!.gainScale;
    const goGain = sfxCalls[3]!.gainScale;
    expect(goGain).toBeGreaterThan(tickGain);
  });
});
