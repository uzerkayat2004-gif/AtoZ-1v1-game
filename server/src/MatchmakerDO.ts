import { DurableObject } from 'cloudflare:workers';
import { ELO_CONFIG, MATCHMAKING_CONFIG } from '../../src/shared/config';
import type {
  MatchState,
  QueueParticipant,
  QueueStatusResponse,
  QueueType,
} from '../../src/shared/types';
import { buildBotParticipantForPlayer } from './matchHelpers';
import { internalJson, readBoundedJson } from './security';
import type { Env, MatchInitPayload } from './types';

type WaiterEntry = {
  userId: string;
  queue: QueueType;
  participant: QueueParticipant;
  joinedAt: number;
  lastSeenAt: number;
  away?: boolean | undefined;
};

type MatchedRecord = {
  matchId: string;
  queue: QueueType;
  joinedAt: number;
  matchedAt: number;
};

function getAllowedEloGap(waitedMs: number): number {
  let allowed = 100;
  for (const step of MATCHMAKING_CONFIG.gapSchedule) {
    if (waitedMs >= step.elapsedMs) {
      allowed = step.maxEloGap;
    }
  }
  return allowed;
}

const MAX_WAITERS = 500;

export class MatchmakerDO extends DurableObject<Env> {
  private loaded = false;
  private waiters = new Map<string, WaiterEntry>();
  private matched = new Map<string, MatchedRecord>();
  private spawningUsers = new Set<string>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const savedWaiters = await this.ctx.storage.get<[string, WaiterEntry][]>('waiters');
    const savedMatched = await this.ctx.storage.get<[string, MatchedRecord][]>('matched');
    if (savedWaiters) this.waiters = new Map(savedWaiters);
    if (savedMatched) this.matched = new Map(savedMatched);
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    await this.ctx.storage.put('waiters', [...this.waiters.entries()]);
    await this.ctx.storage.put('matched', [...this.matched.entries()]);
  }

  private pruneStale(now: number): void {
    for (const [uid, entry] of this.waiters.entries()) {
      if (
        now - entry.lastSeenAt > 120_000 ||
        now - entry.joinedAt > MATCHMAKING_CONFIG.staleQueueEntryMs
      ) {
        this.waiters.delete(uid);
      }
    }
    for (const [uid, rec] of this.matched.entries()) {
      if (now - rec.matchedAt > 60_000) {
        this.matched.delete(uid);
      }
    }
  }

  private async scheduleNextBotAlarm(): Promise<void> {
    if (this.waiters.size === 0) return;
    let earliest = Infinity;
    for (const w of this.waiters.values()) {
      const due = w.joinedAt + MATCHMAKING_CONFIG.botFallbackWaitMs;
      if (due < earliest) earliest = due;
    }
    if (Number.isFinite(earliest)) {
      await this.ctx.storage.setAlarm(earliest);
    }
  }

  override async alarm(): Promise<void> {
    await this.ensureLoaded();
    const now = Date.now();
    this.pruneStale(now);
    let changed = false;
    for (const [uid, waiter] of [...this.waiters.entries()]) {
      // Skip if this waiter was already matched by an earlier iteration in this pass
      if (!this.waiters.has(uid) || this.spawningUsers.has(uid)) continue;
      const opp = this.findCompatibleOpponent(waiter, now);
      if (opp && !this.spawningUsers.has(opp.userId)) {
        this.spawningUsers.add(uid);
        this.spawningUsers.add(opp.userId);
        this.waiters.delete(opp.userId);
        this.waiters.delete(uid);
        try {
          await this.spawnHumanMatch(waiter, opp, waiter.queue);
          changed = true;
        } finally {
          this.spawningUsers.delete(uid);
          this.spawningUsers.delete(opp.userId);
        }
        continue;
      }
      if (now - waiter.joinedAt >= MATCHMAKING_CONFIG.botFallbackWaitMs) {
        this.spawningUsers.add(uid);
        this.waiters.delete(uid);
        try {
          const match = await this.spawnSmartBotMatch(waiter.participant, waiter.queue, Boolean(waiter.away));
          this.matched.set(uid, {
            matchId: match.matchId,
            queue: waiter.queue,
            joinedAt: waiter.joinedAt,
            matchedAt: now,
          });
          changed = true;
        } finally {
          this.spawningUsers.delete(uid);
        }
      }
    }
    if (changed) {
      await this.persist();
    }
    await this.scheduleNextBotAlarm();
  }

  private async spawnHumanMatch(
    a: WaiterEntry,
    b: WaiterEntry,
    queue: QueueType
  ): Promise<MatchState> {
    const matchId = `qm_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const mode = queue === 'duel-daily' ? 'duel-daily' : 'ranked';
    const awayBy: Record<string, boolean> = {};
    if (a.away) awayBy[a.userId] = true;
    if (b.away) awayBy[b.userId] = true;
    const payload: MatchInitPayload = {
      matchId,
      mode,
      queueOrigin: queue,
      unrankedBotFallback: false,
      players: [a.participant, b.participant],
      ...(Object.keys(awayBy).length > 0 ? { awayBy } : {}),
    };
    const stub = this.env.MATCH.get(this.env.MATCH.idFromName(matchId));
    const res = await stub.fetch('http://do/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const { match } = (await res.json()) as { match: MatchState };
    const now = Date.now();
    this.matched.set(a.userId, { matchId, queue, joinedAt: a.joinedAt, matchedAt: now });
    this.matched.set(b.userId, { matchId, queue, joinedAt: b.joinedAt, matchedAt: now });
    return match;
  }

  private async spawnSmartBotMatch(
    participant: QueueParticipant,
    queue: QueueType,
    isAway = false
  ): Promise<MatchState> {
    const matchId = `qb_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const bot = buildBotParticipantForPlayer(participant, matchId);
    const mode = queue === 'duel-daily' ? 'duel-daily' : 'ranked';
    const payload: MatchInitPayload = {
      matchId,
      mode,
      queueOrigin: queue,
      unrankedBotFallback: queue === 'ranked' && participant.rating >= ELO_CONFIG.botCutoffElo,
      players: [participant, bot],
      startImmediately: false,
      ...(isAway ? { awayBy: { [participant.userId]: true } } : {}),
    };
    const stub = this.env.MATCH.get(this.env.MATCH.idFromName(matchId));
    const res = await stub.fetch('http://do/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const { match } = (await res.json()) as { match: MatchState };
    return match;
  }

  private findCompatibleOpponent(seeker: WaiterEntry, now: number): WaiterEntry | null {
    const seekerWait = Math.max(0, now - seeker.joinedAt);
    let best: WaiterEntry | null = null;
    let bestDiff = Number.POSITIVE_INFINITY;

    for (const candidate of this.waiters.values()) {
      if (candidate.userId === seeker.userId || candidate.queue !== seeker.queue) continue;
      const candWait = Math.max(0, now - candidate.joinedAt);
      const maxWait = Math.max(seekerWait, candWait);
      const allowedGap = getAllowedEloGap(maxWait);
      const diff = Math.abs(seeker.participant.rating - candidate.participant.rating);
      if (diff <= allowedGap && diff < bestDiff) {
        bestDiff = diff;
        best = candidate;
      }
    }
    return best;
  }

  override async fetch(request: Request): Promise<Response> {
    await this.ensureLoaded();
    const url = new URL(request.url);
    const now = Date.now();
    this.pruneStale(now);

    if (url.pathname === '/join' && request.method === 'POST') {
      const parsed = await readBoundedJson<{
        queue: QueueType;
        participant: QueueParticipant;
        away?: boolean;
      }>(request);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);

      const { queue, participant } = parsed.data;
      if (queue !== 'ranked' && queue !== 'duel-daily') {
        return internalJson({ error: 'Invalid queue type.' }, 400);
      }
      if (this.spawningUsers.has(participant.userId)) {
        return internalJson({ status: 'queued', queue, waitedMs: 0 } satisfies QueueStatusResponse);
      }
      if (!this.waiters.has(participant.userId) && this.waiters.size >= MAX_WAITERS) {
        return internalJson({ error: 'Matchmaking queue is temporarily full. Try again shortly.' }, 503);
      }

      this.matched.delete(participant.userId);
      const existingWaiter = this.waiters.get(participant.userId);
      const preservedJoinedAt =
        existingWaiter && existingWaiter.queue === queue ? existingWaiter.joinedAt : now;
      const seeker: WaiterEntry = {
        userId: participant.userId,
        queue,
        participant,
        joinedAt: preservedJoinedAt,
        lastSeenAt: now,
        away: Boolean(parsed.data.away),
      };

      const opponent = this.findCompatibleOpponent(seeker, now);
      if (opponent && !this.spawningUsers.has(opponent.userId)) {
        this.spawningUsers.add(seeker.userId);
        this.spawningUsers.add(opponent.userId);
        this.waiters.delete(opponent.userId);
        this.waiters.delete(seeker.userId);
        try {
          const match = await this.spawnHumanMatch(opponent, seeker, queue);
          await this.persist();
          await this.scheduleNextBotAlarm();
          const resp: QueueStatusResponse = {
            status: 'matched',
            queue,
            waitedMs: Math.max(0, now - preservedJoinedAt),
            match,
          };
          return internalJson(resp);
        } finally {
          this.spawningUsers.delete(seeker.userId);
          this.spawningUsers.delete(opponent.userId);
        }
      }

      this.waiters.set(seeker.userId, seeker);
      await this.persist();
      await this.scheduleNextBotAlarm();
      const resp: QueueStatusResponse = {
        status: 'queued',
        queue,
        waitedMs: Math.max(0, now - preservedJoinedAt),
      };
      return internalJson(resp);
    }

    if (url.pathname === '/status' && request.method === 'GET') {
      const userId = request.headers.get('X-Verified-User') ?? '';
      if (!userId) return internalJson({ error: 'Unauthorized' }, 401);
      const awayParam = url.searchParams.get('away');
      const isAway = awayParam === '1';

      const alreadyMatched = this.matched.get(userId);
      if (alreadyMatched) {
        const matchStub = this.env.MATCH.get(this.env.MATCH.idFromName(alreadyMatched.matchId));
        const mRes = await matchStub.fetch('http://do/state');
        if (mRes.ok) {
          const { match } = (await mRes.json()) as { match: MatchState };
          if (match.status !== 'cancelled' && match.status !== 'finished') {
            const resp: QueueStatusResponse = {
              status: 'matched',
              queue: alreadyMatched.queue,
              waitedMs: Math.max(0, alreadyMatched.matchedAt - alreadyMatched.joinedAt),
              match,
            };
            return internalJson(resp);
          }
        }
        this.matched.delete(userId);
        await this.persist();
      }

      const waiter = this.waiters.get(userId);
      if (!waiter) {
        const idle: QueueStatusResponse = { status: 'idle', queue: null, waitedMs: 0 };
        return internalJson(idle);
      }

      waiter.lastSeenAt = now;
      if (awayParam !== null) {
        waiter.away = isAway;
      }
      const waitedMs = Math.max(0, now - waiter.joinedAt);

      const opponent = this.findCompatibleOpponent(waiter, now);
      if (opponent && !this.spawningUsers.has(waiter.userId) && !this.spawningUsers.has(opponent.userId)) {
        this.spawningUsers.add(waiter.userId);
        this.spawningUsers.add(opponent.userId);
        this.waiters.delete(opponent.userId);
        this.waiters.delete(waiter.userId);
        try {
          const match = await this.spawnHumanMatch(waiter, opponent, waiter.queue);
          await this.persist();
          await this.scheduleNextBotAlarm();
          const resp: QueueStatusResponse = {
            status: 'matched',
            queue: waiter.queue,
            waitedMs,
            match,
          };
          return internalJson(resp);
        } finally {
          this.spawningUsers.delete(waiter.userId);
          this.spawningUsers.delete(opponent.userId);
        }
      }

      if (waitedMs >= MATCHMAKING_CONFIG.botFallbackWaitMs && !this.spawningUsers.has(waiter.userId)) {
        this.spawningUsers.add(waiter.userId);
        this.waiters.delete(waiter.userId);
        try {
          const match = await this.spawnSmartBotMatch(
            waiter.participant,
            waiter.queue,
            Boolean(waiter.away)
          );
          this.matched.set(waiter.userId, {
            matchId: match.matchId,
            queue: waiter.queue,
            joinedAt: waiter.joinedAt,
            matchedAt: now,
          });
          await this.persist();
          await this.scheduleNextBotAlarm();
          const resp: QueueStatusResponse = {
            status: 'matched',
            queue: waiter.queue,
            waitedMs,
            match,
          };
          return internalJson(resp);
        } finally {
          this.spawningUsers.delete(waiter.userId);
        }
      }

      await this.persist();
      await this.scheduleNextBotAlarm();
      const resp: QueueStatusResponse = {
        status: waiter.queue !== 'duel-daily' && waitedMs >= 4500 ? 'bot-available' : 'queued',
        queue: waiter.queue,
        waitedMs,
      };
      return internalJson(resp);
    }

    if (url.pathname === '/requeue' && request.method === 'POST') {
      const parsed = await readBoundedJson<{
        queue: QueueType;
        participant: QueueParticipant;
      }>(request);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);

      const { queue, participant } = parsed.data;
      if (queue !== 'ranked' && queue !== 'duel-daily') {
        return internalJson({ ok: false });
      }
      this.matched.delete(participant.userId);
      if (!this.waiters.has(participant.userId)) {
        this.waiters.set(participant.userId, {
          userId: participant.userId,
          queue,
          participant,
          joinedAt: now,
          lastSeenAt: now,
          away: false,
        });
      }
      await this.persist();
      await this.scheduleNextBotAlarm();
      return internalJson({ ok: true });
    }

    if (url.pathname === '/accept-bot' && request.method === 'POST') {
      const parsed = await readBoundedJson<{
        queue?: QueueType;
        participant?: QueueParticipant;
      }>(request);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);

      const callerId = request.headers.get('X-Verified-User') ?? '';
      const waiter = this.waiters.get(callerId);
      const queue = waiter?.queue ?? (parsed.data.queue === 'duel-daily' ? 'duel-daily' : 'ranked');
      const participant = waiter?.participant ?? parsed.data.participant;
      if (!participant || participant.userId !== callerId) {
        return internalJson({ error: 'Valid participant claim required.' }, 400);
      }

      this.waiters.delete(callerId);
      this.matched.delete(callerId);
      const match = await this.spawnSmartBotMatch(participant, queue);
      await this.persist();
      return internalJson({ match });
    }

    if (url.pathname === '/leave' && request.method === 'POST') {
      const callerId = request.headers.get('X-Verified-User') ?? '';
      this.waiters.delete(callerId);
      this.matched.delete(callerId);
      await this.persist();
      return internalJson({ ok: true });
    }

    return internalJson({ error: 'Not found' }, 404);
  }
}
