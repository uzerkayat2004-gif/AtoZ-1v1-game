import { containsUnsafeLinkOrMarkup, sanitizeUserVisibleText } from './communityChallenge';
import rawTaunts from './friendTaunts.json';
import type { FriendTauntConfig, FriendTauntOption } from './types';

export const FRIEND_TAUNTS: readonly FriendTauntOption[] = rawTaunts as FriendTauntOption[];

export const FRIEND_INTRO_TAUNTS: readonly FriendTauntOption[] = FRIEND_TAUNTS.filter(
  (t) => t.category === 'friend_intro'
);

export const FRIEND_WIN_TAUNTS: readonly FriendTauntOption[] = FRIEND_TAUNTS.filter(
  (t) => t.category === 'friend_win'
);

export const FRIEND_RESPECT_TAUNTS: readonly FriendTauntOption[] = FRIEND_TAUNTS.filter(
  (t) => t.category === 'friend_respect'
);

const TAUNT_BY_ID = new Map<string, FriendTauntOption>(FRIEND_TAUNTS.map((t) => [t.id, t]));

export function getFriendTauntById(id: string | null | undefined): FriendTauntOption | undefined {
  if (!id) return undefined;
  return TAUNT_BY_ID.get(id);
}

export function pickRandomRespectTaunt(seed?: string): FriendTauntOption {
  if (FRIEND_RESPECT_TAUNTS.length === 0) {
    return { id: 'friend_respect_01', category: 'friend_respect', text: 'Fair play! You got me.' };
  }
  if (seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    return FRIEND_RESPECT_TAUNTS[hash % FRIEND_RESPECT_TAUNTS.length]!;
  }
  const idx = Math.floor(Math.random() * FRIEND_RESPECT_TAUNTS.length);
  return FRIEND_RESPECT_TAUNTS[idx] ?? FRIEND_RESPECT_TAUNTS[0]!;
}

export const CUSTOM_TAUNT_NOTE_MAX_CHARS = 80;

const BLOCKED_LINK_RE =
  /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|io|gg|tv|me|co|edu|gov|xyz|app|dev|ly|be)\b)/i;

const BLOCKED_MENTION_RE = /(^|[\s(])(@[a-z0-9_-]{2,}|\/?u\/[a-z0-9_-]{2,}|\/?r\/[a-z0-9_-]{2,})/i;

const BLOCKED_PROFANITY_RE =
  /\b(fuck|fucking|fucked|fucker|shit|shitty|bitch|asshole|bastard|cunt|dick|cock|pussy|whore|slut|fag|faggot|retard|retarded|nigger|nigga|kike|spic|chink|tranny|kys|kill\s*yourself|die\s+in|rape|nazi|hitler)\b/i;

export type SanitizeCustomNoteResult =
  | { ok: true; value: string | null }
  | { ok: false; error: string };

export function sanitizeCustomTauntMessage(
  raw: string | null | undefined
): SanitizeCustomNoteResult {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Custom note must be text.' };
  }
  const cleaned = sanitizeUserVisibleText(raw);
  if (!cleaned) return { ok: true, value: null };

  if (cleaned.length > CUSTOM_TAUNT_NOTE_MAX_CHARS) {
    return {
      ok: false,
      error: `Keep custom note under ${CUSTOM_TAUNT_NOTE_MAX_CHARS} characters.`,
    };
  }
  if (BLOCKED_LINK_RE.test(cleaned) || containsUnsafeLinkOrMarkup(cleaned)) {
    return { ok: false, error: 'Links and URLs are not allowed in trash talk notes.' };
  }
  if (BLOCKED_MENTION_RE.test(cleaned)) {
    return { ok: false, error: '@mentions and user tags are not allowed in trash talk notes.' };
  }
  if (BLOCKED_PROFANITY_RE.test(cleaned)) {
    return { ok: false, error: 'Keep it playful and friendly — no profanity or abuse.' };
  }
  return { ok: true, value: cleaned };
}

export function sanitizeFriendTauntConfig(
  raw: FriendTauntConfig | null | undefined
): { ok: true; value: FriendTauntConfig | undefined } | { ok: false; error: string } {
  if (!raw) return { ok: true, value: undefined };
  const intro = raw.introId ? getFriendTauntById(raw.introId) : undefined;
  const win = raw.winId ? getFriendTauntById(raw.winId) : undefined;
  const noteCheck = sanitizeCustomTauntMessage(raw.customNote);
  if (!noteCheck.ok) return noteCheck;

  const introId = intro && intro.category === 'friend_intro' ? intro.id : null;
  const winId = win && win.category === 'friend_win' ? win.id : null;
  const customNote = noteCheck.value;

  if (!introId && !winId && !customNote) {
    return { ok: true, value: undefined };
  }
  return {
    ok: true,
    value: {
      ...(introId ? { introId } : {}),
      ...(winId ? { winId } : {}),
      ...(customNote ? { customNote } : {}),
    },
  };
}
