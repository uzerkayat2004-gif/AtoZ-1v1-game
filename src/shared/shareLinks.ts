import { formatMs } from './formatTime';

export const CHALLENGE_JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CHALLENGE_JOIN_CODE_LENGTH = 6;

export function isForbiddenShareUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /javascript:/i.test(raw);
}

export function normalizeChallengeJoinCode(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CHALLENGE_JOIN_CODE_LENGTH);
}

export function isValidChallengeJoinCode(raw: string | null | undefined): boolean {
  const clean = normalizeChallengeJoinCode(raw);
  return clean.length === CHALLENGE_JOIN_CODE_LENGTH && /^[A-Z0-9]{6}$/.test(clean);
}

export function generateChallengeJoinCode(seed?: string): string {
  const chars = CHALLENGE_JOIN_CODE_ALPHABET;
  let out = '';
  if (seed) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    for (let i = 0; i < CHALLENGE_JOIN_CODE_LENGTH; i++) {
      h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
      h = (h + 0x9e3779b9) >>> 0;
      out += chars[h % chars.length]!;
    }
    return out;
  }

  const bytes = new Uint8Array(CHALLENGE_JOIN_CODE_LENGTH);
  const gCrypto = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } })
    .crypto;
  if (typeof gCrypto?.getRandomValues === 'function') {
    gCrypto.getRandomValues(bytes);
    for (let i = 0; i < CHALLENGE_JOIN_CODE_LENGTH; i++) {
      out += chars[bytes[i]! % chars.length]!;
    }
    return out;
  }

  for (let i = 0; i < CHALLENGE_JOIN_CODE_LENGTH; i++) {
    out += chars[Math.floor(Math.random() * chars.length)]!;
  }
  return out;
}

export function buildDesktopInviteUrl(code: string, baseUrl?: string | null | undefined): string {
  const cleanCode = normalizeChallengeJoinCode(code);
  const loc = (globalThis as { location?: { origin?: string; pathname?: string } }).location;
  const rawBase =
    baseUrl?.trim() ||
    (loc?.origin ? `${loc.origin}${loc.pathname ?? '/'}` : 'https://atoz-1v1.streamlaughs.workers.dev/play');
  try {
    const u = new URL(rawBase);
    u.search = '';
    u.hash = '';
    if (cleanCode) {
      u.searchParams.set('join', cleanCode);
    }
    return u.toString();
  } catch {
    return cleanCode ? `?join=${encodeURIComponent(cleanCode)}` : '/';
  }
}

export function sanitizePublicUrl(rawUrl: string | null | undefined): string | null {
  const trimmed = rawUrl?.trim() ?? '';
  if (!trimmed || isForbiddenShareUrl(trimmed)) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

export type CustomChallengeSharePayload = {
  title: string;
  text: string;
  url: string;
  copyLink: string;
  fullShareText: string;
  isPostPermalink: boolean;
};

export function buildCustomChallengeSharePayload(params: {
  title: string;
  ruleLabel: string;
  hostUsername: string;
  hostTimeMs: number | null;
  timeLeftLabel: string;
  postUrl?: string | null | undefined;
  joinCode: string;
  mainPostUrl?: string | null | undefined;
}): CustomChallengeSharePayload {
  const cleanCode = normalizeChallengeJoinCode(params.joinCode);
  const directUrl =
    sanitizePublicUrl(params.postUrl) ??
    buildDesktopInviteUrl(cleanCode, params.mainPostUrl);
  const targetText =
    params.hostTimeMs !== null ? `${formatMs(params.hostTimeMs)} to beat` : 'Live lobby race';
  const timeLeft = params.timeLeftLabel || 'Open';
  const text = `Join my AtoZ 1v1 challenge (${cleanCode}) — ${params.ruleLabel} · ${targetText} · ${timeLeft}`;
  return {
    title: params.title,
    text,
    url: directUrl,
    copyLink: directUrl,
    fullShareText: `${text}\n${directUrl}`,
    isPostPermalink: Boolean(directUrl),
  };
}

export function buildFriendRoomSharePayload(params: {
  code: string;
  inviteUrl?: string | null | undefined;
  todayPostUrl?: string | null | undefined;
}): {
  title: string;
  text: string;
  url: string;
  copyLink: string;
} {
  const cleanCode = params.code.trim().toUpperCase();
  const url =
    sanitizePublicUrl(params.inviteUrl) ??
    buildDesktopInviteUrl(cleanCode, params.todayPostUrl);
  const title = `AtoZ 1v1 Friend Duel (${cleanCode})`;
  const text = `Join my AtoZ 1v1 lobby: code ${cleanCode}`;
  return {
    title,
    text,
    url,
    copyLink: `${text}\n${url}`,
  };
}
