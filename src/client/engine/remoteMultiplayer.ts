import type {
  BoardTabId,
  CupFinishMatchResponse,
  CupParticipant,
  CupStartMatchResponse,
  CupMatch,
  CupTournamentView,
  CustomChallenge,
  CustomChallengeEntry,
  CustomChallengeParticipant,
  FriendRoom,
  FriendRoomCreateRequest,
  GhostRun,
  InputIntegrityTelemetry,
  KeyLogEntry,
  LeaderboardResponse,
  LivePulseData,
  MatchEmote,
  MatchState,
  QueueStatusResponse,
  QueueType,
} from '../../shared/types';
import { normalizeChallengeJoinCode } from '../../shared/shareLinks';

export type RemotePlayerClaim = {
  userId: string;
  username: string;
  countryCode?: string | undefined;
  rating: number;
  recentTimes?: number[] | undefined;
};

export type RoomSubscriptionHandlers = {
  onMatched: (match: MatchState, serverNow: number) => void;
};

export type MatchSubscriptionHandlers = {
  onMatch?: ((match: MatchState, serverNow: number) => void) | undefined;
  onProgress?: ((userId: string, index: number, serverNow: number) => void) | undefined;
  onEmote?: ((userId: string, emote: MatchEmote, at: number) => void) | undefined;
  onRematch?: ((rematchMatch: MatchState, parentMatch: MatchState, serverNow: number) => void) | undefined;
};

const META_ENV: Record<string, unknown> | undefined =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env as Record<string, unknown>)
    : undefined;

const RAW_ENV_URL =
  typeof META_ENV?.VITE_MULTIPLAYER_URL === 'string' ? META_ENV.VITE_MULTIPLAYER_URL : '';

export interface ResolveMultiplayerServerUrlOptions {
  rawEnvUrl?: string | null;
  isProd?: boolean;
  isVitest?: boolean;
  locationOrigin?: string | null;
}

export function normalizeMultiplayerBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^wss:\/\//i.test(trimmed)) return trimmed.replace(/^wss:/i, 'https:');
  if (/^ws:\/\//i.test(trimmed)) return trimmed.replace(/^ws:/i, 'http:');
  return '';
}

const DEFAULT_PAGES_API_URL = 'https://atoz-1v1.streamlaughs.workers.dev';

export function resolveMultiplayerServerUrl(
  options: ResolveMultiplayerServerUrlOptions,
): string {
  const explicit = normalizeMultiplayerBaseUrl(options.rawEnvUrl ?? '');
  if (explicit) return explicit;
  if (!options.isVitest && options.isProd && options.locationOrigin) {
    const normalizedOrigin = normalizeMultiplayerBaseUrl(options.locationOrigin);
    if (/^https:\/\/([a-z0-9-]+\.)?atoz-1v1\.pages\.dev$/i.test(normalizedOrigin)) {
      return DEFAULT_PAGES_API_URL;
    }
    return normalizedOrigin;
  }
  return '';
}

export function getMultiplayerServerUrl(): string {
  const liveEnv: Record<string, unknown> | undefined =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env as Record<string, unknown>)
      : META_ENV;
  const rawEnvUrl =
    typeof liveEnv?.VITE_MULTIPLAYER_URL === 'string' && liveEnv.VITE_MULTIPLAYER_URL
      ? liveEnv.VITE_MULTIPLAYER_URL
      : RAW_ENV_URL;
  return resolveMultiplayerServerUrl({
    rawEnvUrl,
    isProd: Boolean(liveEnv?.PROD ?? META_ENV?.PROD),
    isVitest: Boolean(liveEnv?.VITEST ?? META_ENV?.VITEST),
    locationOrigin: typeof window !== 'undefined' ? window.location.origin : '',
  });
}

export function isRemoteMultiplayerConfigured(): boolean {
  return getMultiplayerServerUrl().length > 0;
}

export function isRemoteMatchId(matchId: string): boolean {
  return /^(qm_|qb_|fr_|rm_)/.test(matchId);
}

function toWebSocketUrl(httpBaseUrl: string, path: string): string {
  const wsBase = httpBaseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  return `${wsBase}${path}`;
}

export class RemoteNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemoteNetworkError';
  }
}

export class RemoteHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'RemoteHttpError';
  }
}

let cachedSession: { baseUrl: string; userId: string; token: string; issuedAt: number } | null =
  null;
let sessionPromise: Promise<string> | null = null;
let onIdentityRejected: (() => string) | null = null;

const DEVICE_SECRET_STORAGE_KEY = 'atoz:device:secret:v1';
let memoryDeviceSecret: string | null = null;

export function setOnSessionIdentityRejected(handler: (() => string) | null): void {
  onIdentityRejected = handler;
}

function generateRandomDeviceSecret(): string {
  const bytes = new Uint8Array(24);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

function getOrCreateDeviceSecret(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(DEVICE_SECRET_STORAGE_KEY)?.trim();
      if (existing && existing.length >= 32) {
        return existing;
      }
      const fresh = generateRandomDeviceSecret();
      window.localStorage.setItem(DEVICE_SECRET_STORAGE_KEY, fresh);
      return fresh;
    }
  } catch {
    // Fall back to in-memory secret
  }
  if (!memoryDeviceSecret) {
    memoryDeviceSecret = generateRandomDeviceSecret();
  }
  return memoryDeviceSecret;
}

async function parseWorkerJson<T>(res: Response): Promise<T & { error?: string }> {
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType && !/\b(?:application\/json|[^\s;]+\+json)\b/i.test(contentType)) {
    throw new RemoteNetworkError('Multiplayer endpoint did not return JSON.');
  }
  const text = await res.text().catch(() => '');
  if (!text) return {} as T & { error?: string };
  try {
    return JSON.parse(text) as T & { error?: string };
  } catch {
    throw new RemoteNetworkError('Multiplayer endpoint returned invalid JSON.');
  }
}

async function mintSessionToken(baseUrl: string, claim: RemotePlayerClaim): Promise<string> {
  if (
    cachedSession &&
    cachedSession.baseUrl === baseUrl &&
    cachedSession.userId === claim.userId &&
    Date.now() - cachedSession.issuedAt < 6 * 60 * 60 * 1000
  ) {
    return cachedSession.token;
  }
  if (sessionPromise) return sessionPromise;

  sessionPromise = (async () => {
    const deviceSecret = getOrCreateDeviceSecret();
    const requestSession = async (activeClaim: RemotePlayerClaim): Promise<Response> => {
      try {
        return await globalThis.fetch(`${baseUrl}/api/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ player: activeClaim, deviceSecret }),
        });
      } catch {
        throw new RemoteNetworkError('Could not connect to multiplayer server.');
      }
    };

    let activeClaim = claim;
    let res = await requestSession(activeClaim);
    // Seamlessly rotate legacy pre-migration guest IDs if server locked an older player row
    if (res.status === 403 && onIdentityRejected) {
      const nextUserId = onIdentityRejected();
      if (nextUserId && nextUserId !== activeClaim.userId) {
        activeClaim = { ...activeClaim, userId: nextUserId };
        claim.userId = nextUserId;
        res = await requestSession(activeClaim);
      }
    }

    const data = await parseWorkerJson<{ token?: string }>(res);
    if (!res.ok || !data.token) {
      throw new RemoteHttpError(data.error ?? 'Failed to start multiplayer session.', res.status);
    }
    cachedSession = {
      baseUrl,
      userId: activeClaim.userId,
      token: data.token,
      issuedAt: Date.now(),
    };
    return data.token;
  })().finally(() => {
    sessionPromise = null;
  });

  return sessionPromise;
}

async function workerFetch<T>(
  path: string,
  opts: {
    method?: 'GET' | 'POST';
    body?: unknown;
    claim?: RemotePlayerClaim;
    authRequired?: boolean;
  } = {}
): Promise<T> {
  const baseUrl = getMultiplayerServerUrl();
  if (!baseUrl) throw new RemoteNetworkError('Multiplayer server URL not configured.');

  const authRequired = opts.authRequired ?? true;
  let token = '';
  if (opts.claim) {
    token = authRequired
      ? await mintSessionToken(baseUrl, opts.claim)
      : await mintSessionToken(baseUrl, opts.claim).catch(() => '');
  } else if (cachedSession?.baseUrl === baseUrl) {
    token = cachedSession.token;
  }

  const doCall = async (bearer: string): Promise<Response> => {
    try {
      return await globalThis.fetch(`${baseUrl}${path}`, {
        method: opts.method ?? 'GET',
        headers: {
          ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      });
    } catch {
      throw new RemoteNetworkError('Multiplayer server unreachable.');
    }
  };

  let res = await doCall(token);
  if (res.status === 401 && opts.claim) {
    cachedSession = null;
    token = await mintSessionToken(baseUrl, opts.claim);
    res = await doCall(token);
  }

  const payload = await parseWorkerJson<T>(res);
  if (!res.ok) {
    throw new RemoteHttpError(
      (payload as { error?: string }).error ?? `Multiplayer error (${res.status})`,
      res.status
    );
  }
  return payload;
}

const activeMatchSockets = new Map<
  string,
  { ws: WebSocket; authed: boolean }
>();

const activeRoomSockets = new Map<
  string,
  { ws: WebSocket; authed: boolean }
>();

export function isMatchSocketConnected(matchId: string): boolean {
  const rec = activeMatchSockets.get(matchId);
  return Boolean(rec && rec.authed && rec.ws.readyState === WebSocket.OPEN);
}

export function isRoomSocketConnected(code: string): boolean {
  const clean = normalizeChallengeJoinCode(code);
  const rec = activeRoomSockets.get(clean);
  return Boolean(rec && rec.authed && rec.ws.readyState === WebSocket.OPEN);
}

export function trySendWsPing(matchId: string): boolean {
  const rec = activeMatchSockets.get(matchId);
  if (!rec || !rec.authed || rec.ws.readyState !== WebSocket.OPEN) return false;
  try {
    rec.ws.send(JSON.stringify({ type: 'ping' }));
    return true;
  } catch {
    return false;
  }
}

export function trySendWsProgress(matchId: string, index: number): boolean {
  const rec = activeMatchSockets.get(matchId);
  if (!rec || !rec.authed || rec.ws.readyState !== WebSocket.OPEN) return false;
  try {
    rec.ws.send(JSON.stringify({ type: 'progress', index }));
    return true;
  } catch {
    return false;
  }
}

export function trySendWsEmote(matchId: string, emote: MatchEmote): boolean {
  const rec = activeMatchSockets.get(matchId);
  if (!rec || !rec.authed || rec.ws.readyState !== WebSocket.OPEN) return false;
  try {
    rec.ws.send(JSON.stringify({ type: 'emote', emote }));
    return true;
  } catch {
    return false;
  }
}

export function subscribeRemoteRoom(
  code: string,
  claim: RemotePlayerClaim,
  handlers: RoomSubscriptionHandlers
): () => void {
  const baseUrl = getMultiplayerServerUrl();
  if (!baseUrl) return () => undefined;

  const clean = normalizeChallengeJoinCode(code);
  let closed = false;
  let ws: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const scheduleReconnect = () => {
    if (closed) return;
    const delay = Math.min(4000, 400 * Math.pow(2, attempt++));
    retryTimer = setTimeout(() => void connect(), delay);
  };

  const connect = async () => {
    if (closed) return;
    let token = '';
    try {
      token = await mintSessionToken(baseUrl, claim);
    } catch {
      scheduleReconnect();
      return;
    }
    if (closed) return;

    try {
      ws = new WebSocket(toWebSocketUrl(baseUrl, `/api/rooms/${encodeURIComponent(clean)}/ws`));
    } catch {
      scheduleReconnect();
      return;
    }

    const entry = { ws, authed: false };
    activeRoomSockets.set(clean, entry);

    ws.onopen = () => {
      attempt = 0;
      ws?.send(JSON.stringify({ type: 'auth', token }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type?: string;
          match?: MatchState;
          serverNow?: number;
        };
        if (msg.type === 'authed') {
          entry.authed = true;
          return;
        }
        if (msg.type === 'matched' && msg.match) {
          handlers.onMatched(msg.match, msg.serverNow ?? Date.now());
        }
      } catch {
        // Ignore malformed server event
      }
    };

    ws.onclose = (ev) => {
      if (activeRoomSockets.get(clean)?.ws === ws) {
        activeRoomSockets.delete(clean);
      }
      ws = null;
      if (ev.code === 1008) {
        cachedSession = null;
      }
      scheduleReconnect();
    };
  };

  void connect();

  return () => {
    closed = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
    if (activeRoomSockets.get(clean)?.ws === ws) {
      activeRoomSockets.delete(clean);
    }
    try {
      ws?.close();
    } catch {
      // Ignore close error
    }
  };
}

export function subscribeRemoteMatch(
  matchId: string,
  claim: RemotePlayerClaim,
  handlers: MatchSubscriptionHandlers
): () => void {
  const baseUrl = getMultiplayerServerUrl();
  if (!baseUrl || !isRemoteMatchId(matchId)) return () => undefined;

  let closed = false;
  let ws: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const scheduleReconnect = () => {
    if (closed) return;
    const delay = Math.min(4000, 400 * Math.pow(2, attempt++));
    retryTimer = setTimeout(() => void connect(), delay);
  };

  const connect = async () => {
    if (closed) return;
    let token = '';
    try {
      token = await mintSessionToken(baseUrl, claim);
    } catch {
      scheduleReconnect();
      return;
    }
    if (closed) return;

    try {
      ws = new WebSocket(
        toWebSocketUrl(baseUrl, `/api/matches/${encodeURIComponent(matchId)}/ws`)
      );
    } catch {
      scheduleReconnect();
      return;
    }

    const entry = { ws, authed: false };
    activeMatchSockets.set(matchId, entry);

    ws.onopen = () => {
      attempt = 0;
      ws?.send(JSON.stringify({ type: 'auth', token }));
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type?: string;
          userId?: string;
          index?: number;
          emote?: MatchEmote;
          at?: number;
          match?: MatchState;
          rematchMatch?: MatchState;
          serverNow?: number;
        };
        if (msg.type === 'authed') {
          entry.authed = true;
          return;
        }
        if (msg.type === 'match' && msg.match) {
          handlers.onMatch?.(msg.match, msg.serverNow ?? Date.now());
          return;
        }
        if (msg.type === 'progress' && typeof msg.userId === 'string' && typeof msg.index === 'number') {
          handlers.onProgress?.(msg.userId, msg.index, msg.serverNow ?? Date.now());
          return;
        }
        if (msg.type === 'emote' && typeof msg.userId === 'string' && msg.emote) {
          handlers.onEmote?.(msg.userId, msg.emote, msg.at ?? Date.now());
          return;
        }
        if (msg.type === 'rematch' && msg.rematchMatch && msg.match) {
          handlers.onRematch?.(msg.rematchMatch, msg.match, msg.serverNow ?? Date.now());
        }
      } catch {
        // Ignore malformed server frame
      }
    };

    ws.onclose = (ev) => {
      if (activeMatchSockets.get(matchId)?.ws === ws) {
        activeMatchSockets.delete(matchId);
      }
      ws = null;
      if (ev.code === 1008) {
        cachedSession = null;
      }
      scheduleReconnect();
    };
  };

  void connect();

  return () => {
    closed = true;
    if (retryTimer !== null) clearTimeout(retryTimer);
    if (activeMatchSockets.get(matchId)?.ws === ws) {
      activeMatchSockets.delete(matchId);
    }
    try {
      ws?.close();
    } catch {
      // Ignore close error
    }
  };
}

export const remoteMultiplayer = {
  async joinQueue(
    queue: QueueType,
    claim: RemotePlayerClaim,
    opts?: { away?: boolean | undefined }
  ): Promise<QueueStatusResponse> {
    return workerFetch<QueueStatusResponse>('/api/queue/join', {
      method: 'POST',
      body: { queue, player: claim, ...(typeof opts?.away === 'boolean' ? { away: opts.away } : {}) },
      claim,
    });
  },

  async getQueueStatus(
    claim: RemotePlayerClaim,
    opts?: { away?: boolean | undefined }
  ): Promise<QueueStatusResponse> {
    const qs = typeof opts?.away === 'boolean' ? `?away=${opts.away ? '1' : '0'}` : '';
    return workerFetch<QueueStatusResponse>(`/api/queue/status${qs}`, {
      method: 'GET',
      claim,
    });
  },

  leaveQueueKeepalive(): void {
    const baseUrl = getMultiplayerServerUrl();
    if (!baseUrl || !cachedSession) return;
    try {
      void globalThis.fetch(`${baseUrl}/api/queue/leave`, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cachedSession.token}`,
        },
        body: '{}',
      });
    } catch {
      // Ignore keepalive unload errors
    }
  },

  async acceptBotMatch(queue: QueueType, claim: RemotePlayerClaim): Promise<{ match: MatchState }> {
    return workerFetch<{ match: MatchState }>('/api/queue/accept-bot', {
      method: 'POST',
      body: { queue, player: claim },
      claim,
    });
  },

  async leaveQueue(claim: RemotePlayerClaim): Promise<{ ok: boolean }> {
    return workerFetch<{ ok: boolean }>('/api/queue/leave', {
      method: 'POST',
      body: {},
      claim,
    });
  },

  async createRoom(body: FriendRoomCreateRequest, claim: RemotePlayerClaim): Promise<FriendRoom> {
    return workerFetch<FriendRoom>('/api/rooms', {
      method: 'POST',
      body: { ...body, player: claim },
      claim,
    });
  },

  async getRoomStatus(
    code: string,
    claim?: RemotePlayerClaim | undefined
  ): Promise<{ room: FriendRoom | null; match: MatchState | null }> {
    const clean = normalizeChallengeJoinCode(code);
    return workerFetch<{ room: FriendRoom | null; match: MatchState | null }>(
      `/api/rooms/${encodeURIComponent(clean)}`,
      { method: 'GET', ...(claim ? { claim } : { authRequired: false }) }
    );
  },

  async saveRoomGhost(
    code: string,
    payload: { timeMs: number; offsetsMs: number[]; username?: string | undefined },
    claim: RemotePlayerClaim
  ): Promise<{ ok: boolean; room?: FriendRoom; ghost?: GhostRun }> {
    const clean = normalizeChallengeJoinCode(code);
    return workerFetch<{ ok: boolean; room?: FriendRoom; ghost?: GhostRun }>(
      `/api/rooms/${encodeURIComponent(clean)}/ghost`,
      { method: 'POST', body: payload, claim }
    );
  },

  async joinRoom(code: string, claim: RemotePlayerClaim): Promise<{ match: MatchState }> {
    const clean = normalizeChallengeJoinCode(code);
    return workerFetch<{ match: MatchState }>(`/api/rooms/${encodeURIComponent(clean)}/join`, {
      method: 'POST',
      body: { player: claim },
      claim,
    });
  },

  async leaveRoom(code: string, claim: RemotePlayerClaim): Promise<{ ok: boolean }> {
    const clean = normalizeChallengeJoinCode(code);
    return workerFetch<{ ok: boolean }>(`/api/rooms/${encodeURIComponent(clean)}/leave`, {
      method: 'POST',
      body: {},
      claim,
    });
  },

  async getMatchState(
    matchId: string,
    claim: RemotePlayerClaim
  ): Promise<{ match: MatchState; serverNow: number }> {
    return workerFetch<{ match: MatchState; serverNow: number }>(
      `/api/matches/${encodeURIComponent(matchId)}`,
      { method: 'GET', claim }
    );
  },

  async readyMatch(
    matchId: string,
    claim: RemotePlayerClaim
  ): Promise<{ match: MatchState; serverNow: number }> {
    return workerFetch<{ match: MatchState; serverNow: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/ready`,
      { method: 'POST', body: {}, claim }
    );
  },

  async setMatchPresence(
    matchId: string,
    hidden: boolean,
    claim: RemotePlayerClaim
  ): Promise<{ match: MatchState; serverNow: number }> {
    return workerFetch<{ match: MatchState; serverNow: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/presence`,
      { method: 'POST', body: { hidden }, claim }
    );
  },

  async sendProgress(
    matchId: string,
    index: number,
    claim: RemotePlayerClaim
  ): Promise<{ ok: boolean }> {
    if (trySendWsProgress(matchId, index)) {
      return { ok: true };
    }
    return workerFetch<{ ok: boolean }>(`/api/matches/${encodeURIComponent(matchId)}/progress`, {
      method: 'POST',
      body: { index },
      claim,
    });
  },

  async sendHeartbeat(
    matchId: string,
    claim: RemotePlayerClaim
  ): Promise<{ match: MatchState; serverNow: number }> {
    return workerFetch<{ match: MatchState; serverNow: number }>(
      `/api/matches/${encodeURIComponent(matchId)}/heartbeat`,
      { method: 'POST', body: {}, claim }
    );
  },

  async finishMatchRound(
    body: {
      matchId: string;
      round: number;
      keyLog: KeyLogEntry[];
      mistakes?: number;
      falseStarted: boolean;
      timedOut?: boolean;
      inputMode?: 'keyboard' | 'pointer' | 'mixed';
      inputIntegrity?: InputIntegrityTelemetry | undefined;
    },
    claim: RemotePlayerClaim
  ): Promise<{ match: MatchState; serverNow: number }> {
    return workerFetch<{ match: MatchState; serverNow: number }>(
      `/api/matches/${encodeURIComponent(body.matchId)}/finish-round`,
      { method: 'POST', body, claim }
    );
  },

  async forfeitMatch(
    matchId: string,
    claim: RemotePlayerClaim
  ): Promise<{ match: MatchState }> {
    return workerFetch<{ match: MatchState }>(
      `/api/matches/${encodeURIComponent(matchId)}/forfeit`,
      { method: 'POST', body: {}, claim }
    );
  },

  async sendEmote(
    matchId: string,
    emote: MatchEmote,
    claim: RemotePlayerClaim
  ): Promise<{ ok: boolean }> {
    if (trySendWsEmote(matchId, emote)) {
      return { ok: true };
    }
    return workerFetch<{ ok: boolean }>(`/api/matches/${encodeURIComponent(matchId)}/emote`, {
      method: 'POST',
      body: { emote },
      claim,
    });
  },

  async requestRematch(
    matchId: string,
    claim: RemotePlayerClaim
  ): Promise<{ match: MatchState; rematchMatch: MatchState; rematchStarted: boolean }> {
    return workerFetch<{ match: MatchState; rematchMatch: MatchState; rematchStarted: boolean }>(
      `/api/matches/${encodeURIComponent(matchId)}/rematch`,
      { method: 'POST', body: {}, claim }
    );
  },

  async syncProfile(
    payload: {
      username: string;
      countryCode?: string | undefined;
    },
    claim: RemotePlayerClaim
  ): Promise<{ ok: boolean }> {
    return workerFetch<{ ok: boolean }>('/api/profile/sync', {
      method: 'POST',
      body: payload,
      claim,
    });
  },

  async startRaceReceipt(
    payload: {
      raceId: string;
      boardId: 'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll' | 'sprint';
      dayKey: string;
    },
    claim: RemotePlayerClaim
  ): Promise<{ raceId: string; startedAt: number }> {
    return workerFetch<{ raceId: string; startedAt: number }>('/api/races/start', {
      method: 'POST',
      body: payload,
      claim,
    });
  },

  async submitGlobalScore(
    payload: {
      username: string;
      countryCode?: string | undefined;
      raceId: string;
      boardId: 'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll' | 'sprint';
      dayKey: string;
      monthKey: string;
      keyLog: KeyLogEntry[];
      inputMode?: 'keyboard' | 'pointer' | 'mixed' | undefined;
      inputIntegrity?: InputIntegrityTelemetry | undefined;
      falseStarted?: boolean | undefined;
    },
    claim: RemotePlayerClaim
  ): Promise<{ ok: boolean; duplicate?: boolean }> {
    return workerFetch<{ ok: boolean; duplicate?: boolean }>('/api/scores/submit', {
      method: 'POST',
      body: payload,
      claim,
    });
  },

  async fetchGlobalBoards(
    params: {
      dayKey: string;
      monthKey: string;
      scope: string;
      countryCode?: string | undefined;
      userId?: string | undefined;
    },
    claim: RemotePlayerClaim
  ): Promise<{ boards: Record<BoardTabId, LeaderboardResponse>; serverNow: number }> {
    const qs = new URLSearchParams({
      dayKey: params.dayKey,
      monthKey: params.monthKey,
      scope: params.scope || 'world',
      ...(params.countryCode ? { countryCode: params.countryCode } : {}),
      ...(params.userId ? { userId: params.userId } : {}),
    });
    return workerFetch<{ boards: Record<BoardTabId, LeaderboardResponse>; serverNow: number }>(
      `/api/boards?${qs.toString()}`,
      { method: 'GET', claim, authRequired: false }
    );
  },

  async saveCustomChallenge(
    challenge: CustomChallenge,
    claim: RemotePlayerClaim
  ): Promise<{ challenge: CustomChallenge }> {
    return workerFetch<{ challenge: CustomChallenge }>('/api/challenges', {
      method: 'POST',
      body: { challenge },
      claim,
    });
  },

  async fetchCustomChallenge(
    codeOrId: string
  ): Promise<{ challenge: CustomChallenge }> {
    return workerFetch<{ challenge: CustomChallenge }>(
      `/api/challenges/${encodeURIComponent(codeOrId)}`,
      { method: 'GET', authRequired: false }
    );
  },

  async fetchMyCustomChallenges(
    claim: RemotePlayerClaim
  ): Promise<{ challenges: CustomChallenge[] }> {
    return workerFetch<{ challenges: CustomChallenge[] }>('/api/challenges/mine', {
      method: 'GET',
      claim,
    });
  },

  async syncCustomChallengeAttempt(
    challengeId: string,
    payload: {
      entry?: CustomChallengeEntry | undefined;
      participant?: CustomChallengeParticipant | undefined;
      keyLog?: KeyLogEntry[] | undefined;
      inputMode?: 'keyboard' | 'pointer' | 'mixed' | undefined;
      inputIntegrity?: InputIntegrityTelemetry | undefined;
      falseStarted?: boolean | undefined;
    },
    claim: RemotePlayerClaim
  ): Promise<{ challenge: CustomChallenge }> {
    return workerFetch<{ challenge: CustomChallenge }>(
      `/api/challenges/${encodeURIComponent(challengeId)}/attempt`,
      { method: 'POST', body: payload, claim }
    );
  },

  async fetchLivePulse(
    params: { dayKey: string; userId?: string | undefined },
    claim: RemotePlayerClaim
  ): Promise<{ pulse: LivePulseData; serverNow: number }> {
    const qs = new URLSearchParams({
      dayKey: params.dayKey,
      ...(params.userId ? { userId: params.userId } : {}),
    });
    return workerFetch<{ pulse: LivePulseData; serverNow: number }>(
      `/api/pulse?${qs.toString()}`,
      { method: 'GET', claim, authRequired: false }
    );
  },

  async saveSyncProfile(
    payload: { profile: Record<string, unknown>; settings?: Record<string, unknown> | undefined },
    claim: RemotePlayerClaim
  ): Promise<{ ok: boolean; syncCode: string; updatedAt: number }> {
    return workerFetch<{ ok: boolean; syncCode: string; updatedAt: number }>('/api/sync/save', {
      method: 'POST',
      body: payload,
      claim,
    });
  },

  async restoreSyncProfile(syncCode: string): Promise<{
    ok: boolean;
    profile?: Record<string, unknown>;
    settings?: Record<string, unknown>;
    updatedAt?: number;
    error?: string;
  }> {
    return workerFetch('/api/sync/restore', {
      method: 'POST',
      body: { syncCode },
      authRequired: false,
    });
  },

  trackMetricEvent(event: string): void {
    const base = getMultiplayerServerUrl();
    if (!base || typeof fetch !== 'function') return;
    void fetch(`${base}/api/metrics/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event }),
      keepalive: true,
    }).catch(() => undefined);
  },

  async fetchCupState(
    dayKey: string,
    claim: RemotePlayerClaim
  ): Promise<{ cup: CupTournamentView; serverNow: number }> {
    return workerFetch<{ cup: CupTournamentView; serverNow: number }>(
      `/api/cup/state?dayKey=${encodeURIComponent(dayKey)}`,
      { method: 'GET', claim, authRequired: false }
    );
  },

  async joinCup(
    dayKey: string,
    claim: RemotePlayerClaim
  ): Promise<{ cup: CupTournamentView; serverNow: number }> {
    return workerFetch<{ cup: CupTournamentView; serverNow: number }>('/api/cup/join', {
      method: 'POST',
      body: { dayKey, player: claim },
      claim,
    });
  },

  async startCupMatch(
    dayKey: string,
    matchId: string,
    claim: RemotePlayerClaim
  ): Promise<CupStartMatchResponse> {
    return workerFetch<CupStartMatchResponse>('/api/cup/match/start', {
      method: 'POST',
      body: { dayKey, matchId },
      claim,
    });
  },

  async getCupMatchState(
    dayKey: string,
    matchId: string,
    claim: RemotePlayerClaim
  ): Promise<{ session: CupStartMatchResponse; serverNow: number }> {
    return workerFetch<{ session: CupStartMatchResponse; serverNow: number }>(
      `/api/cup/match/state?dayKey=${encodeURIComponent(dayKey)}&matchId=${encodeURIComponent(matchId)}`,
      { method: 'GET', claim }
    );
  },

  async readyCupMatch(
    dayKey: string,
    matchId: string,
    claim: RemotePlayerClaim
  ): Promise<{ session: CupStartMatchResponse; serverNow: number }> {
    return workerFetch<{ session: CupStartMatchResponse; serverNow: number }>(
      '/api/cup/match/ready',
      { method: 'POST', body: { dayKey, matchId }, claim }
    );
  },

  async startCupRound(
    dayKey: string,
    matchId: string,
    round: number,
    claim: RemotePlayerClaim
  ): Promise<{ session: CupStartMatchResponse; serverNow: number }> {
    return workerFetch<{ session: CupStartMatchResponse; serverNow: number }>(
      '/api/cup/match/start-round',
      { method: 'POST', body: { dayKey, matchId, round }, claim }
    );
  },

  async finishCupRound(
    body: {
      dayKey: string;
      matchId: string;
      round: number;
      keyLog: KeyLogEntry[];
      falseStarted: boolean;
      timedOut: boolean;
      practiceGuideUsed?: boolean;
      inputMode?: 'keyboard' | 'pointer' | 'mixed' | undefined;
      inputIntegrity?: InputIntegrityTelemetry | undefined;
    },
    claim: RemotePlayerClaim
  ): Promise<{
    finished: boolean;
    session: CupStartMatchResponse;
    finishResponse?: CupFinishMatchResponse | undefined;
    serverNow: number;
  }> {
    return workerFetch('/api/cup/match/finish-round', {
      method: 'POST',
      body,
      claim,
    });
  },

  async abandonCupMatch(
    dayKey: string,
    matchId: string | undefined,
    claim: RemotePlayerClaim
  ): Promise<{ ok: boolean }> {
    return workerFetch<{ ok: boolean }>('/api/cup/match/abandon', {
      method: 'POST',
      body: { dayKey, ...(matchId ? { matchId } : {}) },
      claim,
    });
  },

  async getCupWatch(
    dayKey: string,
    matchId: string,
    claim: RemotePlayerClaim
  ): Promise<{ ok: true; match: CupMatch; champion: CupParticipant | null; serverNow: number }> {
    return workerFetch(
      `/api/cup/watch?dayKey=${encodeURIComponent(dayKey)}&matchId=${encodeURIComponent(matchId)}`,
      { method: 'GET', claim }
    );
  },
};
