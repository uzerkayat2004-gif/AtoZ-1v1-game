import type {
  BoardTabId,
  DailyMetadata,
  InitPayload,
  LeaderboardResponse,
  LeaderboardRow,
} from './types';

export const SPLASH_1V1_EMPTY_TEXT = 'No 1v1 winners yet. Be the first.';
export const SPLASH_TODAY_EMPTY_TEXT = 'No times yet. Be the first.';
export const SPLASH_STATS_EMPTY_TEXT = 'Nobody has played today. Set the time.';

export type SplashChallengePresentation = {
  title: string;
  ruleLine: string;
  patternTiles: string[];
  letterCountChip: string;
  effectChip: string;
  roundsChip: string;
};

export type SplashTodayStats = {
  playedCount: number;
  bestTimeDisplay: string | null;
  bestUsername: string | null;
};

export type SplashViewerBest = {
  timeDisplay: string;
  rank: number | null;
};

export type Splash1v1TopEntry = {
  rank: 1 | 2 | 3;
  userId: string;
  username: string;
  avatarUrl: string | null;
  displayValue: string;
  isCurrentUser: boolean;
};

const BOT_USER_ID_PREFIXES = [
  'bot_',
  'bot-',
  'cup_bot',
  'cup-bot',
  'ghost_',
  'preview_',
  'fake_',
  'pacer_',
] as const;

const KNOWN_BOT_NAMES = new Set<string>([
  'vanguard',
  'pulse',
  'rook',
  'smartbot',
  'the gremlin',
  'cup pacer',
  'rook_brz',
  'pulse_slv',
  'vanguard_gld',
  'volt_plt',
  'kaze_dmd',
  'viper_mst',
  'apex_zero',
  'bot-bronze',
  'bot-silver',
  'bot-gold',
  'bot-platinum',
  'bot-diamond',
  'bot-master',
  'bot-gm',
]);

export function isBotOrFakeLeaderboardRow(
  row: Pick<LeaderboardRow, 'userId' | 'username'> & { isBot?: boolean | undefined }
): boolean {
  if (row.isBot) return true;
  const uid = (row.userId ?? '').trim().toLowerCase();
  const uname = (row.username ?? '').trim().toLowerCase();
  if (!uid || !uname) return true;

  if (BOT_USER_ID_PREFIXES.some((prefix) => uid.startsWith(prefix))) {
    return true;
  }
  if (KNOWN_BOT_NAMES.has(uid) || KNOWN_BOT_NAMES.has(uname)) {
    return true;
  }
  if (/^(bot|pacer)\s+/i.test(uname) || /^bot[-_]/i.test(uname)) {
    return true;
  }
  return false;
}

/**
 * Selects up to 3 real human 1v1 winners for the inline feed card.
 * Uses ONLY 1v1 boards (`today-1v1` best winning time, falling back to
 * `wins-today` human 1v1 wins if no Daily 1v1 board entries exist yet).
 * Never includes Solo, Twist, Troll, Challenges, fake preview players, or bots.
 */
export function selectToday1v1Top3(
  boards?: Partial<Record<BoardTabId, LeaderboardResponse>> | null
): Splash1v1TopEntry[] {
  if (!boards) return [];

  const filterRealRows = (rows: LeaderboardRow[] | undefined): Splash1v1TopEntry[] => {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const seen = new Set<string>();
    const real: Splash1v1TopEntry[] = [];
    for (const row of rows) {
      if (isBotOrFakeLeaderboardRow(row)) continue;
      if (typeof row.score !== 'number' || !Number.isFinite(row.score) || row.score <= 0) continue;
      const displayValue = (row.displayValue ?? '').trim();
      if (!displayValue) continue;
      const key = row.userId.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      real.push({
        rank: (real.length + 1) as 1 | 2 | 3,
        userId: row.userId,
        username: row.username.trim(),
        avatarUrl: row.avatarUrl ?? null,
        displayValue,
        isCurrentUser: Boolean(row.isCurrentUser),
      });
      if (real.length >= 3) break;
    }
    return real;
  };

  const daily1v1 = filterRealRows(boards['today-1v1']?.rows);
  if (daily1v1.length > 0) return daily1v1;

  return filterRealRows(boards['wins-today']?.rows);
}

function filterRealChallengeRows(rows: LeaderboardRow[] | undefined): Splash1v1TopEntry[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const seen = new Set<string>();
  const real: Splash1v1TopEntry[] = [];
  for (const row of rows) {
    if (isBotOrFakeLeaderboardRow(row)) continue;
    if (typeof row.score !== 'number' || !Number.isFinite(row.score) || row.score <= 0) continue;
    const displayValue = (row.displayValue ?? '').trim();
    if (!displayValue) continue;
    const key = row.userId.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    real.push({
      rank: (real.length + 1) as 1 | 2 | 3,
      userId: row.userId,
      username: row.username.trim(),
      avatarUrl: row.avatarUrl ?? null,
      displayValue,
      isCurrentUser: Boolean(row.isCurrentUser),
    });
    if (real.length >= 3) break;
  }
  return real;
}

/**
 * Selects up to 3 real human players for Today's Challenge on the inline feed card.
 * Uses `today-solo` (today's challenge times), falling back to `today-1v1` only if empty.
 * Never includes bots or fake preview players.
 */
export function selectTodayChallengeTop3(
  boards?: Partial<Record<BoardTabId, LeaderboardResponse>> | null
): Splash1v1TopEntry[] {
  if (!boards) return [];
  const soloTop = filterRealChallengeRows(boards['today-solo']?.rows);
  if (soloTop.length > 0) return soloTop;
  return filterRealChallengeRows(boards['today-1v1']?.rows);
}

export function selectTodayChallengeStats(
  boards?: Partial<Record<BoardTabId, LeaderboardResponse>> | null
): SplashTodayStats {
  if (!boards) {
    return { playedCount: 0, bestTimeDisplay: null, bestUsername: null };
  }
  const soloBoard = boards['today-solo'];
  const soloTop = filterRealChallengeRows(soloBoard?.rows);
  if (soloTop.length > 0) {
    const best = soloTop[0]!;
    const realRowCount = (soloBoard?.rows ?? []).filter((r) => !isBotOrFakeLeaderboardRow(r)).length;
    const playedCount = Math.max(realRowCount, soloBoard?.totalPlayers ?? 0);
    return {
      playedCount,
      bestTimeDisplay: best.displayValue,
      bestUsername: best.username,
    };
  }
  const duelBoard = boards['today-1v1'];
  const duelTop = filterRealChallengeRows(duelBoard?.rows);
  if (duelTop.length > 0) {
    const best = duelTop[0]!;
    const realRowCount = (duelBoard?.rows ?? []).filter((r) => !isBotOrFakeLeaderboardRow(r)).length;
    const playedCount = Math.max(realRowCount, duelBoard?.totalPlayers ?? 0);
    return {
      playedCount,
      bestTimeDisplay: best.displayValue,
      bestUsername: best.username,
    };
  }
  return { playedCount: 0, bestTimeDisplay: null, bestUsername: null };
}

function formatSplashMs(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const seconds = Math.floor(safe / 1000);
  const millis = String(safe % 1000).padStart(3, '0');
  return `${seconds}.${millis}s`;
}

export function selectViewerBestToday(init?: InitPayload | null): SplashViewerBest | null {
  if (!init) return null;
  if (init.soloStatus?.completed) {
    if (
      init.soloStatus.scoreUnit === 'letters' &&
      typeof init.soloStatus.officialLettersCount === 'number'
    ) {
      return {
        timeDisplay: `${Math.round(init.soloStatus.officialLettersCount)} letters`,
        rank: init.soloStatus.rank ?? null,
      };
    }
    if (typeof init.soloStatus.officialTimeMs === 'number') {
      return {
        timeDisplay: formatSplashMs(init.soloStatus.officialTimeMs),
        rank: init.soloStatus.rank ?? null,
      };
    }
  }
  const curRow = init.boards?.['today-solo']?.currentUserRow;
  if (curRow && !isBotOrFakeLeaderboardRow(curRow) && curRow.displayValue) {
    return {
      timeDisplay: curRow.displayValue,
      rank: curRow.rank > 0 ? curRow.rank : null,
    };
  }
  return null;
}

function pickSplashPatternTiles(daily?: DailyMetadata | null): string[] {
  const soloKind = daily?.solo.kind;
  const duelKind = daily?.duel.kind;
  if (duelKind === 'relay') {
    return ['A', 'B', 'C', 'D', 'E', '…', 'X', 'Y', 'Z', 'Y', 'X', '…', 'C', 'B', 'A'];
  }
  if (soloKind === 'reverse' || duelKind === 'reverse') {
    return ['Z', 'Y', 'X', 'W', 'V', 'U', 'T', '…', 'G', 'F', 'E', 'D', 'C', 'B', 'A'];
  }
  if (soloKind === 'every-other') {
    return ['A', 'C', 'E', 'G', 'I', 'K', 'M', 'O', 'Q', 'S', 'U', 'W', 'Y'];
  }
  if (soloKind === 'skip-two') {
    return ['A', 'D', 'G', 'J', 'M', 'P', 'S', 'V', 'Y'];
  }
  if (soloKind === 'alphabet-sandwich') {
    return ['A', 'Z', 'B', 'Y', 'C', 'X', 'D', 'W', 'E', 'V', '…', 'M', 'N'];
  }
  if (soloKind === 'double-vowels') {
    return ['A', 'A', 'B', 'C', 'D', 'E', 'E', 'F', 'G', 'H', 'I', 'I', '…', 'Z'];
  }
  if (soloKind === 'speed-ladder') {
    return ['A', 'B', 'C', '…', 'M', '→', 'A', 'B', 'C', '…', 'X', 'Y', 'Z'];
  }
  if (soloKind === 'first-half-sprint' || duelKind === 'half-blitz') {
    return ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M'];
  }
  if (soloKind === 'second-half-sprint') {
    return ['N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];
  }
  if (soloKind === 'consonant-cruise') {
    return ['B', 'C', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', '…', 'Z'];
  }
  if (soloKind === 'half-reverse') {
    return ['A', 'B', 'C', '…', 'M', '→', 'Z', 'Y', 'X', '…', 'P', 'O', 'N'];
  }
  if (soloKind === 'random-letters' || duelKind === 'random-letters') {
    return ['Q', 'M', 'A', 'Z', 'R', 'K', 'T', 'B', 'X', 'L', 'E', 'V', 'P'];
  }
  return ['A', 'B', 'C', 'D', 'E', 'F', 'G', '…', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'];
}

function buildEffectChip(daily?: DailyMetadata | null): string {
  const solo = daily?.solo;
  const duel = daily?.duel;
  if (solo?.typoTaxMs) return `+${(solo.typoTaxMs / 1000).toFixed(1)}s per typo`;
  if (solo?.suddenDeath || duel?.suddenDeath) return '1 typo = out';
  if (duel?.mirrored) return 'Flipped keys';
  if (solo?.blindAfterIndex) return 'Blind after E';
  if (solo?.requireShift) return 'Hold Shift';
  if (solo?.memoryFlashMs) return '3s memory';
  if (solo?.countdownSprint) return '10s blitz';
  if (duel?.stealOnMistake) return 'Typo gifts rival';
  if (duel?.tugOfWar) return 'Tug of War';
  if (duel?.pressureShrink) return 'Shrinking keys';
  if (duel?.handicapEnabled) return 'Elo balanced';
  if (solo?.kind === 'beat-the-clock') return `${Math.round((solo.limitMs ?? 10000) / 1000)}s clock`;
  return 'Pure speed';
}

function buildPlainRuleLine(daily?: DailyMetadata | null): string {
  if (!daily) {
    return 'Type A to Z as fast as you can. Beat today’s board.';
  }
  const { solo, duel } = daily;
  if (solo.kind === 'typo-tax' && duel.kind === 'relay') {
    return 'Type A to Z, then Z back to A. Every typo adds +0.5s.';
  }
  if (duel.kind === 'relay') {
    return `Type A to Z, then Z back to A. Solo: ${solo.description}`;
  }
  if (solo.kind === 'reverse') {
    return 'Type Z to A backward as fast as you can.';
  }
  if (solo.kind === 'typo-tax') {
    return 'Type A to Z fast. Every typo adds +0.5s.';
  }
  if (solo.kind === 'first-half-sprint') {
    return 'Sprint A to M only — 13 fast letters of pure opening speed.';
  }
  if (solo.kind === 'second-half-sprint') {
    return 'Start at N and dash straight to Z — 13 fast letters.';
  }
  if (solo.kind === 'consonant-cruise') {
    return 'Skip A, E, I, O, and U — race through all 21 consonants.';
  }
  if (solo.kind === 'every-other') {
    return 'Skip every second letter: A, C, E, G to Y.';
  }
  if (solo.kind === 'skip-two') {
    return 'Type every third letter only: A, D, G to Y.';
  }
  if (solo.kind === 'double-vowels') {
    return 'Type A to Z and hit every vowel (A E I O U) twice.';
  }
  if (solo.kind === 'alphabet-sandwich') {
    return 'Alternate outside-in: A, Z, B, Y, C, X to M, N.';
  }
  if (solo.kind === 'half-reverse') {
    return 'Type A to M forward, then flip around and race Z down to N.';
  }
  return solo.description;
}

export function buildSplashChallengePresentation(
  daily?: DailyMetadata | null
): SplashChallengePresentation {
  if (!daily) {
    return {
      title: 'Classic A–Z',
      ruleLine: 'Type A to Z faster than the clock and rival ghosts.',
      patternTiles: pickSplashPatternTiles(null),
      letterCountChip: '26 letters',
      effectChip: 'Pure speed',
      roundsChip: 'Best of 3',
    };
  }
  const { solo, duel } = daily;
  const title =
    solo.name.toLowerCase() === duel.name.toLowerCase()
      ? solo.name
      : `${solo.name} + ${duel.name}`;
  const letterCount =
    duel.kind === 'relay' ? duel.letterCount : Math.max(solo.letterCount, duel.letterCount);
  const roundsChip =
    duel.seriesFormat === 1
      ? '1 round'
      : duel.seriesFormat === 5
        ? 'Best of 5'
        : duel.seriesFormat === 7
          ? 'Best of 7'
          : 'Best of 3';

  return {
    title,
    ruleLine: buildPlainRuleLine(daily),
    patternTiles: pickSplashPatternTiles(daily),
    letterCountChip: `${letterCount} letters`,
    effectChip: buildEffectChip(daily),
    roundsChip,
  };
}
