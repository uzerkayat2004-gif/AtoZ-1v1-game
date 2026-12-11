import { formatMs } from './formatTime';
import { ALPHABET } from './sequences';
import type { KeyLogEntry } from './types';

export type BeatChallengePayload = {
  v: 1;
  name: string;
  countryCode: string;
  timeMs: number;
  modeLabel: string;
  sequence: string[];
  offsetsMs: number[];
};

type CompactWire = {
  v: 1;
  n: string;
  c?: string;
  t: number;
  m: string;
  s?: string; // omitted when standard A-Z
  o: number[]; // per-step offsets in centiseconds (10ms units) to keep URL short
};

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  const b64 = btoa(bin);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(raw: string): string | null {
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function extractOffsetsFromKeyLog(
  sequence: readonly string[],
  keyLog: readonly KeyLogEntry[] | undefined,
  totalMs: number
): number[] {
  const n = Math.max(1, sequence.length);
  const out = new Array<number>(n).fill(0);
  if (keyLog && keyLog.length > 0) {
    let lastValid = 0;
    for (const [idx, ms, ok] of keyLog) {
      if (!ok) continue;
      if (idx >= 0 && idx < n) {
        const clamped = Math.max(lastValid, Math.min(totalMs, Math.round(ms)));
        out[idx] = clamped;
        lastValid = clamped;
      }
    }
  }
  // Fill any missing slots linearly so the ghost always moves smoothly to totalMs
  let prevVal = 0;
  for (let i = 0; i < n; i++) {
    if (out[i]! <= 0) {
      out[i] = Math.round(((i + 1) / n) * totalMs);
    }
    if (out[i]! < prevVal) out[i] = prevVal;
    prevVal = out[i]!;
  }
  out[n - 1] = Math.max(prevVal, Math.round(totalMs));
  return out;
}

export function encodeBeatChallenge(payload: BeatChallengePayload): string {
  const cleanName = (payload.name || 'Player').trim().replace(/[^\w -]/g, '').slice(0, 18) || 'Player';
  const cleanMode = (payload.modeLabel || 'Sprint').trim().slice(0, 28) || 'Sprint';
  const timeMs = Math.max(1000, Math.min(180000, Math.round(payload.timeMs)));
  const seq = payload.sequence.length > 0 ? payload.sequence.map((ch) => ch.toUpperCase()) : [...ALPHABET];
  const isClassic = seq.length === ALPHABET.length && seq.every((ch, i) => ch === ALPHABET[i]);
  const offsets =
    payload.offsetsMs.length === seq.length
      ? payload.offsetsMs
      : extractOffsetsFromKeyLog(seq, undefined, timeMs);

  const wire: CompactWire = {
    v: 1,
    n: cleanName,
    ...(payload.countryCode ? { c: payload.countryCode.slice(0, 2).toUpperCase() } : {}),
    t: timeMs,
    m: cleanMode,
    ...(isClassic ? {} : { s: seq.join('') }),
    o: offsets.map((ms) => Math.max(1, Math.round(ms / 10))),
  };
  return toBase64Url(JSON.stringify(wire));
}

export function decodeBeatChallenge(raw: string | null | undefined): BeatChallengePayload | null {
  if (!raw || raw.length < 8 || raw.length > 2048) return null;
  const json = fromBase64Url(raw.trim());
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Partial<CompactWire>;
    if (parsed.v !== 1 || typeof parsed.t !== 'number' || !Number.isFinite(parsed.t)) return null;
    const timeMs = Math.max(1000, Math.min(180000, Math.round(parsed.t)));
    const seq =
      typeof parsed.s === 'string' && parsed.s.length >= 4 && parsed.s.length <= 60 && /^[A-Z]+$/.test(parsed.s)
        ? parsed.s.split('')
        : [...ALPHABET];
    const rawOffsets = Array.isArray(parsed.o) ? parsed.o : [];
    const offsetsMs =
      rawOffsets.length === seq.length && rawOffsets.every((v) => typeof v === 'number' && Number.isFinite(v))
        ? rawOffsets.map((cs) => Math.max(10, Math.round(cs * 10)))
        : extractOffsetsFromKeyLog(seq, undefined, timeMs);
    offsetsMs[offsetsMs.length - 1] = timeMs;
    const name =
      typeof parsed.n === 'string' && parsed.n.trim().length > 0
        ? parsed.n.trim().slice(0, 18)
        : 'Rival';
    const modeLabel =
      typeof parsed.m === 'string' && parsed.m.trim().length > 0
        ? parsed.m.trim().slice(0, 28)
        : 'A→Z Ghost';
    const countryCode =
      typeof parsed.c === 'string' && /^[A-Z]{2}$/.test(parsed.c) ? parsed.c : 'US';
    return {
      v: 1,
      name,
      countryCode,
      timeMs,
      modeLabel,
      sequence: seq,
      offsetsMs,
    };
  } catch {
    return null;
  }
}

export function buildBeatChallengeUrl(origin: string, payload: BeatChallengePayload): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}/play?beat=${encodeBeatChallenge(payload)}`;
}

export function buildBeatChallengeShareText(origin: string, payload: BeatChallengePayload): string {
  const url = buildBeatChallengeUrl(origin, payload);
  return `⚡ Can you beat my ${formatMs(payload.timeMs)} on AtoZ 1v1 (${payload.modeLabel})? Race my live ghost right now:\n${url}`;
}
