import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createInitialReadyState,
  markPlayerPresenceInState,
  markPlayerReadyInState,
} from '../src/shared/readyStateMachine';
import { ALPHABET } from '../src/shared/sequences';
import type { KeyLogEntry } from '../src/shared/types';
import {
  detectShareImageCapabilities,
  getOrderedResultImageActions,
} from '../src/client/utils/shareImage';
import { ResultView } from '../src/client/views/ResultView';

describe('Desktop — Bug 9 first-time join never auto-starts & mobile width checks', () => {
  it('never auto-readies or auto-starts a 1v1 bot match when setMatchPresence(false) runs on entry', () => {
    const t0 = 6_000_000;
    const initial = createInitialReadyState({
      playerIds: ['human-desktop', 'bot-nova'],
      botUserIds: ['bot-nova'],
      nowMs: t0,
    });
    expect(initial.status).toBe('ready-check');
    expect(initial.readyBy['human-desktop']).toBe(false);
    expect(initial.readyBy['bot-nova']).toBe(true);

    const afterPresence = markPlayerPresenceInState({
      state: initial,
      userId: 'human-desktop',
      hidden: false,
      botUserIds: ['bot-nova'],
      nowMs: t0 + 300,
    });
    expect(afterPresence.status).toBe('ready-check');
    expect(afterPresence.readyBy['human-desktop']).toBe(false);
    expect(afterPresence.roundStartAt).toBe(0);

    const afterStart = markPlayerReadyInState({
      state: afterPresence,
      userId: 'human-desktop',
      nowMs: t0 + 2500,
    });
    expect(afterStart.status).toBe('countdown');
    expect(afterStart.roundStartAt).toBeGreaterThan(t0 + 2500);
  });

  it('removes shouldAutoReady and shows replay notice on Daily Solo replay start screen', () => {
    const smSrc = fs.readFileSync(path.resolve('src/shared/readyStateMachine.ts'), 'utf8');
    expect(smSrc).not.toContain('shouldAutoReady');

    const arenaSrc = fs.readFileSync(path.resolve('src/client/views/ArenaView.tsx'), 'utf8');
    expect(arenaSrc).toContain('data-testid="solo-replay-notice"');
    expect(arenaSrc).toContain("Replay — doesn&apos;t count for today&apos;s board");
  });
});

describe('Desktop — Results screen layout, peach Back button, zero Reddit buttons or Copy text', () => {
  it('renders Solo Daily ResultView in exact order with btn-primary Back, no Copy text, and no Reddit UI', () => {
    const keyLog: KeyLogEntry[] = ALPHABET.map((_, idx) => [idx, (idx + 1) * 180, true]);

    const html = renderToStaticMarkup(
      React.createElement(ResultView, {
        result: {
          kind: 'solo',
          mode: 'solo-daily',
          challengeName: 'Beat the Clock',
          dayKey: '2026-12-06',
          postNumber: 11,
          sequence: [...ALPHABET],
          keyLog,
          viewer: {
            userId: 'local_player',
            username: 'Speedster',
            avatarUrl: null,
            countryCode: 'US',
            countryChosen: true,
            streak: 4,
            bestStreak: 7,
            lastDailyDayKey: '2026-12-06',
            rating: 1200,
            rankedWins: 2,
            rankedLosses: 1,
            winsToday: 1,
            winsMonth: 3,
            cupWins: 0,
            pbSprintMs: 4100,
          },
          data: {
            ok: true,
            passed: true,
            completed: true,
            timeMs: 4680,
            accuracyPct: 100,
            mistakes: 0,
            reachedIndex: 26,
            totalLetters: 26,
            isNewPb: false,
            rank: 1,
            totalPlayers: 10,
            percentileFaster: 100,
            streak: 4,
            bestStreak: 7,
            ghostsBeaten: 3,
            ghostsTotal: 3,
            unverified: false,
            canShare: true,
            sharedToday: false,
            isPractice: false,
            isOfficialFirstFinish: true,
          },
        },
        theme: 'dark',
        audioProfile: 'classic',
        onPlayAgain: () => undefined,
        onOpenBoards: () => undefined,
        onBackHome: () => undefined,
      })
    );

    expect(html).not.toContain('Copy text');
    expect(html).not.toContain('Post my result');
    expect(html).not.toContain('Pick tomorrow');
    expect(html).not.toContain('Play again (practice)');
    expect(html).not.toContain('Sprint again');
    expect(html.toLowerCase()).not.toContain('reddit');
    expect(html).not.toContain('autoFocus');

    const backBtnMatch = /<button[^>]*data-testid="result-back-btn"[^>]*>/.exec(html);
    expect(backBtnMatch).not.toBeNull();
    expect(backBtnMatch?.[0]).toContain('btn-primary');
    expect(backBtnMatch?.[0]).toContain('w-full');

    const idxRankPace = html.indexOf('Rank &amp; Pace');
    const idxStreak = html.indexOf('Daily Streak');
    const idxSlowest = html.indexOf('Slowest Keys');
    const idxPlayAgain = html.indexOf('data-testid="result-play-again-btn"');
    const idxBoards = html.indexOf('data-testid="result-boards-btn"');
    const idxBack = html.indexOf('data-testid="result-back-btn"');
    const idxPreview = html.indexOf('data-testid="result-preview-card-btn"');
    const idxImageActions = html.indexOf('data-testid="result-image-actions"');

    expect(idxRankPace).toBeGreaterThan(-1);
    expect(idxStreak).toBeGreaterThan(idxRankPace);
    expect(idxSlowest).toBeGreaterThan(idxStreak);
    expect(idxPlayAgain).toBeGreaterThan(idxSlowest);
    expect(idxBoards).toBeGreaterThan(idxPlayAgain);
    expect(idxBack).toBeGreaterThan(idxBoards);
    expect(idxPreview).toBeGreaterThan(idxBack);
    expect(idxImageActions).toBeGreaterThan(idxPreview);

    const mobileCaps = detectShareImageCapabilities({
      innerWidth: 390,
      userAgent: 'iPhone Mobile Safari',
      hasCoarsePointer: true,
      hasFileCtor: true,
      navigatorShare: async () => undefined,
      navigatorCanShare: () => true,
      hasClipboardItem: true,
      clipboardWrite: async () => undefined,
      hasAnchorDownload: true,
    });
    expect(getOrderedResultImageActions(mobileCaps)).toEqual([
      'copy-image',
      'download',
      'share',
    ]);
  });
});
