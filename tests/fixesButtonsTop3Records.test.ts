import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE_MATCH_CONFIG, MATCHMAKING_CONFIG } from '../src/shared/config';
import type { KeyLogEntry } from '../src/shared/types';
import { localStore } from '../src/client/engine/localStore';

function makeHumanKeyLog(sequence: string[], basePerLetterMs = 115): KeyLogEntry[] {
  let t = 80;
  return sequence.map((_ch, idx) => {
    t += basePerLetterMs + (idx % 5) * 14;
    return [idx, t, true];
  });
}

describe('Fix 1: Challenge card buttons size & Daily Solo primary color (Desktop)', () => {
  it('defines .btn-card-cta (~25% bigger than .btn-sm, smaller than .btn-lg) and uses btn-primary on all challenge cards', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/client/index.css'), 'utf8');
    expect(css).toContain('.btn-card-cta');
    expect(css).toContain('height: 42px;');
    expect(css).toContain('padding: 0 18px;');
    expect(css).toContain('font-size: 14px;');

    const home = fs.readFileSync(path.resolve(process.cwd(), 'src/client/views/HomeView.tsx'), 'utf8');
    const primaryCardMatches = home.match(/btn btn-primary btn-card-cta/g) ?? [];
    expect(primaryCardMatches.length).toBeGreaterThanOrEqual(7);
    expect(home).not.toMatch(/data-testid="(today-1v1-btn|play-twist-btn|play-troll-btn|today-cup-action-btn)"[\s\S]{0,60}btn-secondary/);
  });
});

describe('Fix 2: Twist / Troll / Cup Top 3 cards under More (centered empty state, single font, no bots)', () => {
  it('uses uniform height, centered empty state, aligned 3-column single-font rows with ellipsis, and excludes bots', () => {
    const home = fs.readFileSync(path.resolve(process.cwd(), 'src/client/views/HomeView.tsx'), 'utf8');
    expect(home).toContain('min-h-[132px]');
    expect(home).toContain('grid-cols-[1.5rem_minmax(0,1fr)_auto]');
    expect(home).toContain('min-w-0 truncate font-bold text-ink');
    expect(home).toContain('home-more-board-empty-');
    expect(home).toContain('home-more-board-you-');
    expect(home).not.toContain('[BOT]');
  });

  it('never places bots into cupSummary.topPodium in Desktop localStore', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
    const init = await localStore.getInit();
    expect((init.cupSummary.topPodium ?? []).every((p) => !p.isBot)).toBe(true);
    vi.useRealTimers();
  });
});

describe('Fix 3: Rankings > Records writes, reads, and backfill (Desktop)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
  });

  afterEach(async () => {
    vi.useRealTimers();
    await localStore.leaveQueue();
  });

  it('updates Sprint PB on Solo Daily finish and Most Wins on Ranked 1v1 win vs Smart Bot', async () => {
    // 1. Finish a Solo Daily run -> Sprint PB board must record it
    const race = await localStore.startRace('solo-daily');
    await localStore.triggerRaceGo(race.raceId);
    const soloKeyLog = makeHumanKeyLog(race.sequence, 105);
    const soloTotalMs = soloKeyLog[soloKeyLog.length - 1]![1];
    vi.advanceTimersByTime(LIVE_MATCH_CONFIG.countdownMs + soloTotalMs + 150);

    const soloFin = await localStore.finishSoloRace({
      raceId: race.raceId,
      mode: 'solo-daily',
      keyLog: soloKeyLog,
      mistakes: 0,
      falseStarted: false,
      timedOut: false,
      inputMode: 'pointer',
    });
    expect(soloFin.passed).toBe(true);

    const afterSolo = await localStore.getInit();
    expect(afterSolo.profile.sprintPbMs).not.toBeNull();
    expect(afterSolo.boards.sprint.rows.length).toBeGreaterThanOrEqual(1);
    expect(afterSolo.boards.sprint.rows[0]?.userId).toBe(afterSolo.profile.userId);

    // 2. Win a Ranked 1v1 match vs Smart Bot -> Most Wins (Today & Month) must record it
    await localStore.joinQueue('ranked', { away: false });
    vi.advanceTimersByTime(MATCHMAKING_CONFIG.botFallbackWaitMs);
    const matched = await localStore.getQueueStatus({ away: false });
    expect(matched.status).toBe('matched');
    const matchId = matched.match!.matchId;

    await localStore.readyMatch(matchId);
    vi.advanceTimersByTime(LIVE_MATCH_CONFIG.readyCountdownMs + 100);
    let current = (await localStore.getMatchState(matchId)).match;
    const neededWins = Math.ceil(current.seriesFormat / 2);

    for (let r = 1; r <= neededWins; r++) {
      const kl = makeHumanKeyLog(current.sequence, 100);
      const totalMs = kl[kl.length - 1]![1];
      const waitRace = Math.max(0, current.roundStartAt - Date.now());
      vi.advanceTimersByTime(waitRace + totalMs + 120);
      const res = await localStore.finishMatchRound({
        matchId: current.matchId,
        round: current.currentRound,
        keyLog: kl,
        mistakes: 0,
        falseStarted: false,
        timedOut: false,
        inputMode: 'pointer',
      });
      current = res.match;
      if (current.status === 'round-over') {
        await localStore.readyMatch(current.matchId);
        vi.advanceTimersByTime(
          LIVE_MATCH_CONFIG.interRoundBreakMs + LIVE_MATCH_CONFIG.readyCountdownMs + 100
        );
        current = (await localStore.getMatchState(current.matchId)).match;
      }
    }

    expect(current.status).toBe('finished');
    const afterRanked = await localStore.getInit();
    expect(afterRanked.profile.rankedWins).toBeGreaterThanOrEqual(1);
    expect(afterRanked.boards['wins-today'].rows.length).toBeGreaterThanOrEqual(1);
    expect(afterRanked.boards['wins-today'].rows[0]?.score).toBeGreaterThanOrEqual(1);
    expect(afterRanked.boards['wins-month'].rows.length).toBeGreaterThanOrEqual(1);
    expect(afterRanked.boards['wins-month'].rows[0]?.score).toBeGreaterThanOrEqual(1);

    // 3. Repeated getInit() backfill is idempotent (never inflates win count)
    const winsBefore = afterRanked.boards['wins-month'].rows[0]!.score;
    const secondInit = await localStore.getInit();
    expect(secondInit.boards['wins-month'].rows[0]!.score).toBe(winsBefore);
  });
});
