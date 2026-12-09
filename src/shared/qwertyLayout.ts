export const QWERTY_ROWS = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M'],
] as const;

export function getQwertyRowsForDisplay(mirrored = false): string[][] {
  return QWERTY_ROWS.map((row) => (mirrored ? [...row].reverse() : [...row]));
}

export const QWERTY_PHONE_LAYOUT = {
  keyHeightPx: 42,
  gapPx: 4,
  /** Horizontal left/right row insets (%) creating authentic staggered QWERTY offsets */
  rowSideInsetPct: [0, 5, 15] as const,
} as const;

export type QwertyKeyVisualState =
  | 'active'
  | 'next'
  | 'just-hit'
  | 'done'
  | 'wrong'
  | 'idle';

export function getRunSliceInfo(sequence: readonly string[], cursor: number): {
  totalRuns: number;
  currentRun: number;
  sliceStart: number;
  visibleSlice: string[];
  localCursor: number;
  total: number;
} {
  const total = sequence.length;
  const totalRuns = Math.max(1, Math.ceil(total / 26));
  const currentRunZero = Math.min(totalRuns - 1, Math.floor(cursor / 26));
  const sliceStart = currentRunZero * 26;
  return {
    totalRuns,
    currentRun: currentRunZero + 1,
    sliceStart,
    visibleSlice: sequence.slice(sliceStart, sliceStart + 26),
    localCursor: Math.max(0, cursor - sliceStart),
    total,
  };
}

export function isKeyGuideAllowed(params: {
  isPracticeMode: boolean;
  practiceKeyGuideEnabled: boolean;
}): boolean {
  return Boolean(params.isPracticeMode && params.practiceKeyGuideEnabled);
}

export function computeQwertyKeyStates(params: {
  sequence: readonly string[];
  cursor: number;
  active: boolean;
  running: boolean;
  stunned: boolean;
  wrongLetter?: string | null | undefined;
  recentHitLetter?: string | null | undefined;
  showKeyGuide?: boolean | undefined;
}): Map<string, QwertyKeyVisualState> {
  const {
    sequence,
    cursor,
    active,
    running,
    stunned,
    wrongLetter,
    recentHitLetter,
    showKeyGuide = false,
  } = params;
  const slice = getRunSliceInfo(sequence, cursor);
  const completedSet = showKeyGuide
    ? new Set(slice.visibleSlice.slice(0, slice.localCursor))
    : new Set<string>();
  const targetLetter = active ? sequence[cursor] : undefined;
  const nextLetter = showKeyGuide && running && active ? sequence[cursor + 1] : undefined;
  const normalizedWrong = wrongLetter ? wrongLetter.toUpperCase() : null;
  const normalizedHit = recentHitLetter ? recentHitLetter.toUpperCase() : null;

  const states = new Map<string, QwertyKeyVisualState>();
  for (const row of QWERTY_ROWS) {
    for (const letter of row) {
      if (stunned && (normalizedWrong === letter || (!normalizedWrong && showKeyGuide && targetLetter === letter))) {
        states.set(letter, 'wrong');
      } else if (running && normalizedHit === letter && (!showKeyGuide || letter !== targetLetter)) {
        states.set(letter, 'just-hit');
      } else if (showKeyGuide && letter === targetLetter) {
        states.set(letter, 'active');
      } else if (showKeyGuide && completedSet.has(letter)) {
        states.set(letter, 'done');
      } else if (showKeyGuide && letter === nextLetter) {
        states.set(letter, 'next');
      } else {
        states.set(letter, 'idle');
      }
    }
  }
  return states;
}

export type ActiveKeyboardPrankState = {
  shuffledRows?: readonly (readonly string[])[] | null | undefined;
  keySwapPair?: readonly [string, string] | null | undefined;
  mirrored?: boolean | undefined;
};

/**
 * Resolves the exact 3-row QWERTY layout shown on screen when Troll pranks
 * (shuffle, key-swap, and/or mirror) are active.
 */
export function resolveEffectiveQwertyRows(prank: ActiveKeyboardPrankState): string[][] {
  let rows = (prank.shuffledRows ?? QWERTY_ROWS).map((row) => [...row]);
  if (prank.keySwapPair) {
    const a = prank.keySwapPair[0].toUpperCase();
    const b = prank.keySwapPair[1].toUpperCase();
    rows = rows.map((row) => row.map((ch) => (ch === a ? b : ch === b ? a : ch)));
  }
  if (prank.mirrored) {
    rows = rows.map((row) => [...row].reverse());
  }
  return rows;
}

/**
 * Maps a physical QWERTY letter press to the letter currently shown at that
 * physical slot on `displayedRows` so physical keys match the screen layout.
 */
export function remapPhysicalKeyForDisplayedRows(
  physicalLetter: string,
  displayedRows: readonly (readonly string[])[]
): string {
  const upper = physicalLetter.toUpperCase();
  for (let r = 0; r < QWERTY_ROWS.length; r++) {
    const stdRow = QWERTY_ROWS[r]!;
    const col = (stdRow as readonly string[]).indexOf(upper);
    if (col >= 0) {
      return displayedRows[r]?.[col]?.toUpperCase() ?? upper;
    }
  }
  return upper;
}
