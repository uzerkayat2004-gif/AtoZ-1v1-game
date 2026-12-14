import { DurableObject } from 'cloudflare:workers';
import { FRIEND_ROOM_CONFIG } from '../../src/shared/config';
import type { FriendRoom, MatchState, QueueParticipant } from '../../src/shared/types';
import {
  MAX_WS_FOULS,
  MAX_WS_FRAME_BYTES,
  MAX_WS_MSGS_PER_SEC,
  internalJson,
  readBoundedJson,
  verifyPlayerToken,
} from './security';
import type { Env, MatchInitPayload, RoomInitPayload, WsClientMsg, WsServerMsg } from './types';

type RoomWsAttachment = {
  userId: string | null;
  fouls: number;
  winStart: number;
  count: number;
};

export class RoomDO extends DurableObject<Env> {
  private joining = false;
  private lastWsUrl?: string;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async loadRoom(): Promise<FriendRoom | null> {
    const room = await this.ctx.storage.get<FriendRoom>('room');
    if (!room) return null;
    if (room.expiresAt && Date.now() > room.expiresAt) {
      await this.ctx.storage.deleteAll();
      return null;
    }
    return room;
  }

  private broadcast(msg: WsServerMsg): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as RoomWsAttachment | null;
      if (!meta?.userId) continue;
      try {
        ws.send(raw);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  override async alarm(): Promise<void> {
    const room = await this.ctx.storage.get<FriendRoom>('room');
    if (room?.expiresAt && Date.now() >= room.expiresAt) {
      await this.ctx.storage.deleteAll();
    }
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const now = Date.now();
    const meta = (ws.deserializeAttachment() as RoomWsAttachment | null) ?? {
      userId: null,
      fouls: 0,
      winStart: now,
      count: 0,
    };
    if (now - meta.winStart > 1000) {
      meta.winStart = now;
      meta.count = 0;
    }
    meta.count += 1;
    if (meta.count > MAX_WS_MSGS_PER_SEC) {
      meta.fouls += 1;
      ws.serializeAttachment(meta);
      if (meta.fouls >= MAX_WS_FOULS) ws.close(1008, 'rate_limit_exceeded');
      return;
    }

    const byteLen =
      typeof message === 'string' ? new TextEncoder().encode(message).byteLength : message.byteLength;
    if (byteLen > MAX_WS_FRAME_BYTES || typeof message !== 'string') {
      meta.fouls += 1;
      ws.serializeAttachment(meta);
      if (meta.fouls >= MAX_WS_FOULS) ws.close(1008, 'invalid_frame');
      return;
    }

    let parsed: WsClientMsg;
    try {
      parsed = JSON.parse(message) as WsClientMsg;
    } catch {
      meta.fouls += 1;
      ws.serializeAttachment(meta);
      if (meta.fouls >= MAX_WS_FOULS) ws.close(1008, 'invalid_json');
      return;
    }

    ws.serializeAttachment(meta);

    if (parsed.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', serverNow: now } satisfies WsServerMsg));
      return;
    }

    if (parsed.type === 'auth') {
      const claims = await verifyPlayerToken(parsed.token, this.env, this.lastWsUrl);
      if (!claims) {
        ws.close(1008, 'unauthorized');
        return;
      }
      meta.userId = claims.userId;
      ws.serializeAttachment(meta);
      ws.send(JSON.stringify({ type: 'authed', userId: claims.userId, serverNow: now } satisfies WsServerMsg));

      const room = await this.loadRoom();
      if (room) {
        ws.send(JSON.stringify({ type: 'room', room, serverNow: now } satisfies WsServerMsg));
        if (room.matchId) {
          const matchStub = this.env.MATCH.get(this.env.MATCH.idFromName(room.matchId));
          const mRes = await matchStub.fetch('http://do/state', {
            headers: { 'X-Verified-User': claims.userId },
          });
          if (mRes.ok) {
            const { match } = (await mRes.json()) as { match: MatchState };
            ws.send(JSON.stringify({ type: 'matched', match, serverNow: now } satisfies WsServerMsg));
          }
        }
      }
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // Ignore already-closed sockets
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/ws' && request.headers.get('Upgrade') === 'websocket') {
      this.lastWsUrl = request.url;
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({
        userId: null,
        fouls: 0,
        winStart: Date.now(),
        count: 0,
      } satisfies RoomWsAttachment);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/init' && request.method === 'POST') {
      const parsed = await readBoundedJson<RoomInitPayload>(request);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);

      const existing = await this.loadRoom();
      if (existing && existing.host.userId !== parsed.data.host.userId) {
        return internalJson({ error: 'Room code collision; retrying cleanly.' }, 409);
      }

      const now = Date.now();
      const expiresAt = now + FRIEND_ROOM_CONFIG.ttlSec * 1000;
      const room: FriendRoom = {
        code: parsed.data.code,
        host: parsed.data.host,
        sequenceMode: parsed.data.sequenceMode,
        seriesFormat: parsed.data.seriesFormat,
        matchId: null,
        createdAt: now,
        expiresAt,
        ...(parsed.data.taunts ? { taunts: parsed.data.taunts } : {}),
      };
      await this.ctx.storage.put('room', room);
      await this.ctx.storage.setAlarm(expiresAt);
      return internalJson({ room }, 201);
    }

    if (url.pathname === '/status' && request.method === 'GET') {
      const callerId = request.headers.get('X-Verified-User');
      const room = await this.loadRoom();
      if (!room) return internalJson({ room: null, match: null });
      let match: MatchState | null = null;
      if (room.matchId && callerId) {
        const matchStub = this.env.MATCH.get(this.env.MATCH.idFromName(room.matchId));
        const mRes = await matchStub.fetch('http://do/state', {
          headers: { 'X-Verified-User': callerId },
        });
        if (mRes.ok) {
          match = ((await mRes.json()) as { match: MatchState }).match;
        }
      }
      return internalJson({ room, match });
    }

    if (url.pathname === '/leave' && request.method === 'POST') {
      const callerId = request.headers.get('X-Verified-User');
      const room = await this.loadRoom();
      if (room && room.host.userId === callerId && !room.matchId) {
        await this.ctx.storage.deleteAll();
      }
      return internalJson({ ok: true });
    }

    if (url.pathname === '/ghost' && request.method === 'POST') {
      const callerId = request.headers.get('X-Verified-User');
      if (!callerId) {
        return internalJson({ error: 'Authentication required.' }, 401);
      }
      const room = await this.loadRoom();
      if (!room) {
        return internalJson({ error: 'Friend room expired or not found.' }, 404);
      }
      const parsed = await readBoundedJson<{
        timeMs?: number;
        offsetsMs?: number[];
        username?: string;
      }>(request, 8192);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);

      const timeMs =
        typeof parsed.data.timeMs === 'number' && Number.isFinite(parsed.data.timeMs)
          ? Math.round(parsed.data.timeMs)
          : 0;
      const rawOffsets = Array.isArray(parsed.data.offsetsMs) ? parsed.data.offsetsMs : [];
      if (timeMs < 1500 || timeMs > 120_000 || rawOffsets.length < 5 || rawOffsets.length > 80) {
        return internalJson({ error: 'Invalid friend ghost timing data.' }, 400);
      }
      const offsetsMs = rawOffsets.map((n) =>
        typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : 0
      );
      const isHost = callerId === room.host.userId;
      if (!isHost && room.guestGhost && room.guestGhost.userId !== callerId) {
        return internalJson({ error: 'Guest ghost slot is already claimed.' }, 403);
      }
      const safeGuestName =
        (parsed.data.username ?? '')
          .trim()
          .replace(/[^A-Za-z0-9_-]/g, '')
          .slice(0, 20) || 'Friend';
      const ghost = {
        userId: callerId,
        username: isHost ? room.host.username : safeGuestName,
        avatarUrl: isHost ? room.host.avatarUrl : null,
        totalMs: timeMs,
        offsetsMs,
        isOwnPb: isHost,
      };
      if (isHost) {
        room.hostGhost = ghost;
      } else {
        room.guestGhost = ghost;
      }
      await this.ctx.storage.put('room', room);
      return internalJson({ ok: true, room, ghost });
    }

    if (url.pathname === '/join' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ guest: QueueParticipant }>(request);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);

      if (this.joining) {
        return internalJson({ error: 'Room join already in progress. Please retry.' }, 409);
      }
      const room = await this.loadRoom();
      if (!room) {
        return internalJson({ error: 'Friend room expired or not found.' }, 404);
      }

      const guest = parsed.data.guest;
      if (room.matchId) {
        const matchStub = this.env.MATCH.get(this.env.MATCH.idFromName(room.matchId));
        const mRes = await matchStub.fetch('http://do/state', {
          headers: { 'X-Verified-User': guest.userId },
        });
        if (mRes.ok) {
          const { match: existingMatch } = (await mRes.json()) as { match: MatchState };
          if (existingMatch.playerIds.includes(guest.userId)) {
            return internalJson({ match: existingMatch });
          }
        }
        return internalJson({ error: 'This Friend Duel room is already full.' }, 409);
      }

      if (guest.userId === room.host.userId) {
        return internalJson(
          { error: 'You created this room — share the invite link or code with a friend.' },
          409
        );
      }

      this.joining = true;
      try {
        const matchId = `fr_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
        const initPayload: MatchInitPayload = {
          matchId,
          mode: 'friend',
          queueOrigin: 'friend',
          unrankedBotFallback: false,
          players: [room.host, guest],
          sequenceMode: room.sequenceMode,
          seriesFormat: room.seriesFormat,
          taunts: room.taunts,
        };
        const matchStub = this.env.MATCH.get(this.env.MATCH.idFromName(matchId));
        const mRes = await matchStub.fetch('http://do/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(initPayload),
        });
        if (!mRes.ok) {
          return internalJson({ error: 'Failed to start Friend Duel match room.' }, 500);
        }
        const { match } = (await mRes.json()) as { match: MatchState };

        room.matchId = match.matchId;
        await this.ctx.storage.put('room', room);
        this.broadcast({ type: 'matched', match, serverNow: Date.now() });

        return internalJson({ match });
      } finally {
        this.joining = false;
      }
    }

    return internalJson({ error: 'Not found' }, 404);
  }
}
