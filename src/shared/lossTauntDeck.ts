import { FRIEND_WIN_TAUNTS, getFriendTauntById } from './taunts';
import { LOSS_VOICE_CATEGORIES, isLossVoiceCategory } from './lossVoiceCategories';
import type { FriendTauntOption } from './types';
import type { VoiceCategory, VoiceCharacterId } from './voices';

export const LOSS_TAUNT_STORAGE_PREFIX = 'atoz:voice:lossDeck:v1';

export { LOSS_VOICE_CATEGORIES, isLossVoiceCategory };

export type LossDeckStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type LossTauntDeckState = {
  remaining: string[];
  lastPlayedId: string | null;
};

export type PreparedLossLine = {
  pickedId: string;
  usedInitialPick: boolean;
  storageKey: string;
  nextState: LossTauntDeckState;
};

export type DrawLossLineParams = {
  contextKey: string;
  category: VoiceCategory | string;
  voiceId: VoiceCharacterId | string;
  availableLineIds: readonly string[];
  initialPickedId?: string | null | undefined;
  storage?: LossDeckStorage | null | undefined;
  rng?: (() => number) | undefined;
};

export function getDefaultLossDeckStorage(): LossDeckStorage | null {
  try {
    const g = globalThis as {
      window?: { localStorage?: LossDeckStorage | undefined } | undefined;
      localStorage?: LossDeckStorage | undefined;
    };
    const ls = g.window?.localStorage ?? g.localStorage;
    if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') {
      return ls;
    }
  } catch {
    // Ignore storage access restriction errors
  }
  return null;
}

export function buildLossDeckStorageKey(
  contextKey: string,
  voiceId: string,
  category: string
): string {
  const cleanCtx = contextKey.trim() || 'default';
  const cleanVoice = voiceId.trim() || 'announcer';
  const cleanCat = category.trim() || 'loss';
  return `${LOSS_TAUNT_STORAGE_PREFIX}:${cleanCtx}:${cleanVoice}:${cleanCat}`;
}

export function shuffleLossLineIds(
  ids: readonly string[],
  rng: () => number = Math.random
): string[] {
  const out = [...ids];
  for (let i = out.length - 1; i > 0; i--) {
    const r = rng();
    const clamped = Number.isFinite(r) ? Math.min(0.9999999, Math.max(0, r)) : 0;
    const j = Math.floor(clamped * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * Builds a shuffled full-cycle deck of all unique line IDs.
 * When `ids.length > 1` and `lastPlayedId` is set, guarantees the first element
 * of the new cycle is never identical to `lastPlayedId` (zero back-to-back repeats
 * across reshuffle boundaries).
 */
export function buildNextCycleDeck(
  ids: readonly string[],
  lastPlayedId: string | null,
  rng: () => number = Math.random
): string[] {
  const shuffled = shuffleLossLineIds(ids, rng);
  if (shuffled.length > 1 && lastPlayedId && shuffled[0] === lastPlayedId) {
    const r = rng();
    const clamped = Number.isFinite(r) ? Math.min(0.9999999, Math.max(0, r)) : 0;
    const swapIdx = 1 + Math.floor(clamped * (shuffled.length - 1));
    const first = shuffled[0]!;
    shuffled[0] = shuffled[swapIdx]!;
    shuffled[swapIdx] = first;
  }
  return shuffled;
}

function dedupeLineIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function readDeckState(
  storage: LossDeckStorage | null | undefined,
  storageKey: string
): LossTauntDeckState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LossTauntDeckState> | null;
    if (!parsed || !Array.isArray(parsed.remaining)) return null;
    return {
      remaining: parsed.remaining.filter((x): x is string => typeof x === 'string' && x.length > 0),
      lastPlayedId: typeof parsed.lastPlayedId === 'string' ? parsed.lastPlayedId : null,
    };
  } catch {
    return null;
  }
}

export function commitLossLineDeck(
  storageKey: string,
  state: LossTauntDeckState,
  storage: LossDeckStorage | null | undefined = getDefaultLossDeckStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore quota / security errors
  }
}

/**
 * Computes the next loss line & updated deck state without writing to storage yet,
 * so async playback failures or superseded calls never waste an unused line.
 */
export function prepareLossLineFromDeck(params: DrawLossLineParams): PreparedLossLine | null {
  const uniqueIds = dedupeLineIds(params.availableLineIds);
  if (uniqueIds.length === 0) return null;

  const storage = params.storage === undefined ? getDefaultLossDeckStorage() : params.storage;
  const storageKey = buildLossDeckStorageKey(params.contextKey, params.voiceId, params.category);
  const rng = params.rng ?? Math.random;
  const existing = readDeckState(storage, storageKey);
  const validSet = new Set(uniqueIds);

  if (!existing && params.initialPickedId && validSet.has(params.initialPickedId)) {
    const pickedId = params.initialPickedId;
    const remaining = shuffleLossLineIds(
      uniqueIds.filter((id) => id !== pickedId),
      rng
    );
    return {
      pickedId,
      usedInitialPick: true,
      storageKey,
      nextState: {
        remaining,
        lastPlayedId: pickedId,
      },
    };
  }

  let remaining = existing ? existing.remaining.filter((id) => validSet.has(id)) : [];
  const lastPlayedId = existing?.lastPlayedId ?? null;
  if (remaining.length === 0) {
    remaining = buildNextCycleDeck(uniqueIds, lastPlayedId, rng);
  }

  const pickedId = remaining[0] ?? uniqueIds[0]!;
  return {
    pickedId,
    usedInitialPick: false,
    storageKey,
    nextState: {
      remaining: remaining.slice(1),
      lastPlayedId: pickedId,
    },
  };
}

export function drawLossLineFromDeck(
  params: DrawLossLineParams
): { pickedId: string; usedInitialPick: boolean } | null {
  const prepared = prepareLossLineFromDeck(params);
  if (!prepared) return null;
  const storage = params.storage === undefined ? getDefaultLossDeckStorage() : params.storage;
  commitLossLineDeck(prepared.storageKey, prepared.nextState, storage);
  return {
    pickedId: prepared.pickedId,
    usedInitialPick: prepared.usedInitialPick,
  };
}

export function resolveChallengeLossTaunt(params: {
  contextKey: string;
  initialWinId?: string | null | undefined;
  allowedIds?: readonly string[] | undefined;
  storage?: LossDeckStorage | null | undefined;
  rng?: (() => number) | undefined;
  commit?: boolean | undefined;
}): {
  taunt: FriendTauntOption;
  usedInitialPick: boolean;
  storageKey: string;
  nextState: LossTauntDeckState;
} | null {
  const availableIds =
    params.allowedIds && params.allowedIds.length > 0
      ? params.allowedIds
      : FRIEND_WIN_TAUNTS.map((t) => t.id);

  const prepared = prepareLossLineFromDeck({
    contextKey: params.contextKey,
    category: 'friend_win',
    voiceId: 'friend',
    availableLineIds: availableIds,
    initialPickedId: params.initialWinId,
    storage: params.storage,
    rng: params.rng,
  });
  if (!prepared) return null;

  if (params.commit !== false) {
    const storage = params.storage === undefined ? getDefaultLossDeckStorage() : params.storage;
    commitLossLineDeck(prepared.storageKey, prepared.nextState, storage);
  }

  const taunt = getFriendTauntById(prepared.pickedId) ?? FRIEND_WIN_TAUNTS[0];
  if (!taunt) return null;

  return {
    taunt,
    usedInitialPick: prepared.usedInitialPick,
    storageKey: prepared.storageKey,
    nextState: prepared.nextState,
  };
}
