import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOT_PRESETS } from '../src/shared/bots';
import { APP_VERSION } from '../src/shared/config';
import { ALPHABET } from '../src/shared/sequences';
import { computeAccuracy, createTypingState, processTypingKey } from '../src/shared/typingEngine';

const ROOT = resolve(__dirname, '..');

describe('v0.0.37+ Bug fixes & desktop version alignment', () => {
  it('aligns APP_VERSION and package.json version', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(APP_VERSION).toBe('1.0.0');
    expect(pkg.version).toBe(APP_VERSION);
  });

  it('shows full Bot Dojo preset names without ellipsis and full usernames on Top 3 & Rankings', () => {
    const homeSrc = readFileSync(resolve(ROOT, 'src', 'client', 'views', 'HomeView.tsx'), 'utf8');
    const boardsSrc = readFileSync(
      resolve(ROOT, 'src', 'client', 'components', 'BoardsView.tsx'),
      'utf8'
    );
    const avatarSrc = readFileSync(
      resolve(ROOT, 'src', 'client', 'components', 'AvatarBadge.tsx'),
      'utf8'
    );

    expect(BOT_PRESETS.map((b) => b.name)).toContain('Rook_BRZ');
    expect(BOT_PRESETS.map((b) => b.name)).toContain('Vanguard_GLD');
    expect(BOT_PRESETS.map((b) => b.name)).toContain('Apex_Zero');

    // Bug #1: Bot Dojo cards no longer wrap bot.name or bot.tagline with truncate
    const dojoBlock = homeSrc.slice(homeSrc.indexOf('bot-dojo-presets'));
    expect(dojoBlock.slice(0, 800)).not.toContain('truncate');

    // Bug #2: AvatarBadge, BoardsView RankedPodium/Mini-boards, and HomeView main podium allow wrapping
    // (Compact More Top 3 cards intentionally use ellipsis truncation per Fix 2)
    expect(avatarSrc).not.toContain('truncate');
    expect(boardsSrc).not.toContain('truncate font-bold text-ink');
    expect(boardsSrc).not.toContain('truncate text-xs font-bold text-ink');
    const mainPodiumBlock = homeSrc.slice(0, homeSrc.indexOf('home-more-boards'));
    expect(mainPodiumBlock).not.toContain('min-w-0 truncate font-bold text-ink');
  });

  it('replaces hardcoded 1v1 corner badge on keyboard with modeBadge and hides/updates for Solo Sprint & Today Solo', () => {
    const kbSrc = readFileSync(
      resolve(ROOT, 'src', 'client', 'components', 'MechanicalKeyboard3D.tsx'),
      'utf8'
    );
    const arenaSrc = readFileSync(resolve(ROOT, 'src', 'client', 'views', 'ArenaView.tsx'), 'utf8');

    expect(kbSrc).toContain('modeBadge');
    expect(kbSrc).toContain('data-testid="keyboard-mode-badge"');
    expect(arenaSrc).toContain("session.race.mode === 'sprint' ? 'SPRINT' : 'SOLO'");
  });

  it('positions Vex / caption banner cleanly out of Home cards with Skip and auto-hides after audio ends', () => {
    const gameSrc = readFileSync(resolve(ROOT, 'src', 'client', 'game.tsx'), 'utf8');
    const soundSrc = readFileSync(
      resolve(ROOT, 'src', 'client', 'engine', 'soundEngine.ts'),
      'utf8'
    );

    expect(gameSrc).toContain('data-testid="voice-caption-banner"');
    expect(gameSrc).toContain('sticky top-0 z-40');
    expect(gameSrc).toContain('data-testid="caption-skip-btn"');
    expect(soundSrc).toContain('this.clearActiveCaption();');
  });

  it('ignores keys during 3-2-1 countdown with 0 errors and 100% accuracy and shows Too early flash', () => {
    const arenaSrc = readFileSync(resolve(ROOT, 'src', 'client', 'views', 'ArenaView.tsx'), 'utf8');
    expect(arenaSrc).toContain('data-testid="countdown-too-early-flash"');
    expect(arenaSrc).toContain('Too early! Wait for GO!');

    let state = createTypingState(ALPHABET, 'countdown');
    for (let i = 0; i < 12; i++) {
      const outcome = processTypingKey(state, ALPHABET[i]!, 100 + i * 50);
      expect(outcome.type).toBe('ignored');
    }
    expect(state.mistakes).toBe(0);
    expect(computeAccuracy(state.cursor, state.mistakes)).toBe(100);
  });

  it('adds clean separators for Placement/Elo, Top 3/played count, and Elo/today across screens', () => {
    const careerSrc = readFileSync(
      resolve(ROOT, 'src', 'client', 'components', 'CareerView.tsx'),
      'utf8'
    );
    const boardsSrc = readFileSync(
      resolve(ROOT, 'src', 'client', 'components', 'BoardsView.tsx'),
      'utf8'
    );

    expect(careerSrc).toContain('{profile.rating} Elo');
    expect(careerSrc).toContain("±0 today");
    expect(careerSrc).toContain('<span className="text-ink-3" aria-hidden="true">·</span>');
    expect(boardsSrc).toContain("{boards[box.id].totalPlayers} played");
    expect(boardsSrc).toContain('<span className="sr-only"> · </span>');
  });
});
