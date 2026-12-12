import type { Env, PlayerClaim } from './types';

export const MAX_HTTP_BODY_BYTES = 16_384;
export const MAX_WS_FRAME_BYTES = 4_096;
export const MAX_WS_MSGS_PER_SEC = 60;
export const MAX_WS_FOULS = 8;

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const encoder = new TextEncoder();

export function parseAllowedOrigins(env: Env): Set<string> {
  const raw = env.ALLOWED_ORIGINS ?? '';
  const origins = new Set<string>();
  for (const part of raw.split(',')) {
    const clean = part.trim().replace(/\/+$/, '');
    if (clean) origins.add(clean);
  }
  return origins;
}

export function getValidatedCorsOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  const normalized = origin.trim().replace(/\/+$/, '');
  const allowed = parseAllowedOrigins(env);
  if (allowed.has(normalized)) return normalized;
  try {
    if (normalized === new URL(request.url).origin) return normalized;
  } catch {
    // ignore malformed URL
  }
  return null;
}

export function isOriginPermitted(request: Request, env: Env, requireExplicitOrigin = false): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) {
    if (!requireExplicitOrigin) return true;
    const host = new URL(request.url).hostname;
    return host === 'localhost' || host === '127.0.0.1';
  }
  return getValidatedCorsOrigin(request, env) !== null;
}

export function buildCorsHeaders(request: Request, env: Env): Record<string, string> {
  const allowedOrigin = getValidatedCorsOrigin(request, env);
  if (!allowedOrigin) {
    return { Vary: 'Origin' };
  }
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export function jsonResponse(
  data: unknown,
  status: number,
  request: Request,
  env: Env
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...buildCorsHeaders(request, env),
    },
  });
}

export function internalJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function importHmacKey(env: Env): Promise<CryptoKey> {
  const secret = env.TOKEN_SECRET?.trim() || 'atoz-1v1-dev-ephemeral-secret';
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function issuePlayerToken(userId: string, env: Env): Promise<string> {
  const now = Date.now();
  const payloadBytes = encoder.encode(
    JSON.stringify({ u: userId, iat: now, exp: now + TOKEN_TTL_MS })
  );
  const payloadB64 = toBase64Url(payloadBytes);
  const key = await importHmacKey(env);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  return `${payloadB64}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyPlayerToken(
  token: string | null | undefined,
  env: Env
): Promise<{ userId: string } | null> {
  if (!token || typeof token !== 'string' || token.length > 512) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot >= token.length - 1) return null;
  const payloadB64 = token.slice(0, dot);
  const sigBytes = fromBase64Url(token.slice(dot + 1));
  const payloadBytes = fromBase64Url(payloadB64);
  if (!sigBytes || !payloadBytes) return null;

  try {
    const key = await importHmacKey(env);
    const ok = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payloadB64));
    if (!ok) return null;
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      u?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.u !== 'string' ||
      !parsed.u ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return { userId: parsed.u };
  } catch {
    return null;
  }
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('Authorization');
  if (!auth) return null;
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return m?.[1]?.trim() || null;
}

export async function readBoundedJson<T>(
  request: Request,
  maxBytes = MAX_HTTP_BODY_BYTES
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: `Payload exceeds ${maxBytes} bytes.` };
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return { ok: false, status: 413, error: `Payload exceeds ${maxBytes} bytes.` };
  }
  if (buf.byteLength === 0) {
    return { ok: false, status: 400, error: 'Empty JSON body.' };
  }
  try {
    const data = JSON.parse(new TextDecoder().decode(buf)) as T;
    if (!data || typeof data !== 'object') {
      return { ok: false, status: 400, error: 'Expected JSON object.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON body.' };
  }
}

export function sanitizePlayerClaim(raw: unknown): PlayerClaim | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawId = typeof obj.userId === 'string' ? obj.userId.trim() : '';
  const userId = rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!userId || userId.length < 3) return null;

  const rawName = typeof obj.username === 'string' ? obj.username.trim() : '';
  const username =
    rawName
      .replace(/^u\/+/i, '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24) || 'Player';

  const rawCountry = typeof obj.countryCode === 'string' ? obj.countryCode.trim().toUpperCase() : '';
  const countryCode = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : undefined;

  const rawRating = typeof obj.rating === 'number' && Number.isFinite(obj.rating) ? obj.rating : 1000;
  const rating = Math.max(100, Math.min(4000, Math.round(rawRating)));

  const recentTimes = Array.isArray(obj.recentTimes)
    ? obj.recentTimes
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
        .slice(0, 10)
    : undefined;

  return { userId, username, countryCode, rating, recentTimes };
}
