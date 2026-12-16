import { DurableObject } from 'cloudflare:workers';
import { LIVE_MATCH_CONFIG, MATCH_EMOTES } from '../../src/shared/config';
import { pickBotReadyDelayMs, markPlayerPresenceInState, markPlayerReadyInState } from '../../src/shared/readyStateMachine';
import { generateSmartBotRoundSchedule } from '../../src/shared/bots';
import { computeDuelSeriesLeaderboardScore, resolveRoundOutcome } from '../../src/shared/scoring';
import type {
  KeyLogEntry,
  MatchEmote,
  MatchRoundSummary,
  MatchState,
  RoundSubmission,
} from '../../src/shared/types';
import { applyServerMatchOutcomeD1, recordVerifiedDailyScoreD1 } from './d1Store';
import {
  buildBotParticipantForPlayer,
  buildServerEloChangeSummary,
  createInitialMatchState,
  generateSequenceForMatchRound,
  toPerLetterTimes,
  validateMatchRoundSubmission,
} from './matchHelpers';
import {
  MAX_WS_FOULS,
  MAX_WS_FRAME_BYTES,
  MAX_WS_MSGS_PER_SEC,
  internalJson,
  readBoundedJson,
  verifyPlayerToken,
} from './security';
import type { Env, MatchInitPayload, WsClientMsg, WsServerMsg } from './types';

type MatchWsAttachment = {
  userId: string | null;
  fouls: number;
  winStart: number;
  count: number;
  lastEmoteAt: number;
};

const VALID_EMOTES = new Set<string>(MATCH_EMOTES);
const FINISHED_CLEANUP_TTL_MS = 15 * 60_000;

function sanitizeMatchForClient(match: MatchState): MatchState {
  if (!match.botSchedules) return match;
  if (match.status === 'ready-check' || match.status === 'round-over') {
    const { botSchedules: _omitted, ...rest } = match;
    return rest;
  }
  const currentSched = match.botSchedules[match.currentRound];
  if (!currentSched) {
    const { botSchedules: _omitted, ...rest } = match;
    return rest;
  }
  return {
    ...match,
    botSchedules: { [match.currentRound]: currentSched },
  };
}

export class MatchDO extends DurableObject<Env> {
  private cachedMatch: MatchState | null = null;
  private lastWsUrl?: string;
  private rematchInFlight = false;
  private lastHttpEmoteAt = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async loadMatch(): Promise<MatchState | null> {
    if (this.cachedMatch) return this.cachedMatch;
    const stored = await this.ctx.storage.get<MatchState>('match');
    if (stored) this.cachedMatch = stored;
    return stored ?? null;
  }

  private async saveMatch(match: MatchState): Promise<void> {
    match.updatedAt = Date.now();
    this.cachedMatch = match;
    await this.ctx.storage.put('match', match);
  }

  private broadcast(msg: WsServerMsg): void {
    const safeMsg: WsServerMsg =
      msg.type === 'match' || msg.type === 'matched'
        ? { ...msg, match: sanitizeMatchForClient(msg.match) }
        : msg.type === 'rematch'
          ? {
              ...msg,
              match: sanitizeMatchForClient(msg.match),
              rematchMatch: sanitizeMatchForClient(msg.rematchMatch),
            }
          : msg;
    const raw = JSON.stringify(safeMsg);
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as MatchWsAttachment | null;
      if (!meta?.userId) continue;
      try {
        ws.send(raw);
      } catch {
        // Ignore broken sockets; webSocketClose handles cleanup
      }
    }
  }

  private broadcastExcept(senderUserId: string, msg: WsServerMsg): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as MatchWsAttachment | null;
      if (!meta?.userId || meta.userId === senderUserId) continue;
      try {
        ws.send(raw);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  private async scheduleNextAlarm(match: MatchState): Promise<void> {
    if (match.status === 'finished' || match.status === 'cancelled') {
      await this.ctx.storage.setAlarm(Date.now() + FINISHED_CLEANUP_TTL_MS);
      return;
    }
    if (match.status === 'ready-check') {
      const deadline =
        match.awayDeadlineAt && match.awayDeadlineAt > 0
          ? Math.min(match.readyDeadlineAt, match.awayDeadlineAt)
          : match.readyDeadlineAt;
      if (deadline > 0) {
        await this.ctx.storage.setAlarm(deadline);
      }
      return;
    }
    if (match.status === 'round-over') {
      const pendingBotTimes = Object.entries(match.botReadyAt ?? {})
        .filter(([uid, at]) => !match.readyBy[uid] && at > 0)
        .map(([, at]) => at);
      const nextAt = Math.min(
        ...(pendingBotTimes.length > 0 ? pendingBotTimes : [Infinity]),
        match.readyDeadlineAt > 0 ? match.readyDeadlineAt : Infinity
      );
      if (Number.isFinite(nextAt)) {
        await this.ctx.storage.setAlarm(nextAt);
      }
      return;
    }
    if (match.status === 'countdown' && match.roundStartAt > 0) {
      await this.ctx.storage.setAlarm(match.roundStartAt);
      return;
    }
    if (match.status === 'racing') {
      const subs = Object.keys(match.submissions).length;
      const limitDeadline = match.roundStartAt + match.roundLimitMs + LIVE_MATCH_CONFIG.roundResolutionGraceMs;
      const nextAt =
        subs === 1 && !match.players.some((p) => p.isBot)
          ? Math.min(limitDeadline, Date.now() + LIVE_MATCH_CONFIG.roundResolutionGraceMs + 1500)
          : limitDeadline;
      await this.ctx.storage.setAlarm(Math.max(Date.now() + 500, nextAt));
    }
  }

  private async persistMatchOutcomeToD1(match: MatchState, nowMs: number): Promise<void> {
    if (!this.env.DB || match.status !== 'finished') return;
    const isRanked = match.mode === 'ranked' && !match.unrankedBotFallback;
    const isHumanVsHuman = match.players.every((p) => !p.isBot);
    for (const p of match.players) {
      if (p.isBot) continue;
      const won = match.winnerUserId === p.userId;
      const eloAfter = match.eloChanges?.[p.userId]?.after;
      await applyServerMatchOutcomeD1(this.env.DB, {
        userId: p.userId,
        username: p.username,
        countryCode: p.countryCode,
        newRating: eloAfter,
        won,
        isRanked,
        recordDailyWin: isHumanVsHuman || match.mode === 'duel-daily',
        nowMs,
      }).catch(() => undefined);

      if (match.mode === 'duel-daily' && won) {
        const seriesScore = computeDuelSeriesLeaderboardScore({
          roundHistory: match.roundHistory,
          userId: p.userId,
          seriesFormat: match.seriesFormat,
          winnerUserId: match.winnerUserId,
        });
        if (seriesScore.combinedTimeMs !== null) {
          await recordVerifiedDailyScoreD1(this.env.DB, {
            userId: p.userId,
            username: p.username,
            countryCode: p.countryCode,
            boardId: 'today-1v1',
            dayKey: match.dayKey,
            bestMs: seriesScore.combinedTimeMs,
            accuracyPct: seriesScore.accuracyPct,
            nowMs,
          }).catch(() => undefined);
        }
      }
    }
  }

  private async resolveCompletedRound(match: MatchState, nowMs: number): Promise<boolean> {
    const [p1, p2] = match.players;
    const sub1 = match.submissions[p1.userId];
    const sub2 = match.submissions[p2.userId];
    if (!sub1 || !sub2) return false;

    const resolution = resolveRoundOutcome(sub1, sub2, {
      sequenceLength: match.sequence.length,
      stealOnMistake: Boolean(match.stealOnMistake),
      handicapMsByUser: match.handicapMsByUser,
    });
    const eff1 = resolution.effectiveTimeMsByUser?.[p1.userId];
    const eff2 = resolution.effectiveTimeMsByUser?.[p2.userId];
    const enrichedSubs: Record<string, RoundSubmission> = {
      [p1.userId]: {
        ...sub1,
        ...(typeof eff1 === 'number' ? { effectiveTimeMs: eff1 } : {}),
        ...(resolution.stolenLettersByUser?.[p1.userId] !== undefined
          ? { stolenLetters: resolution.stolenLettersByUser[p1.userId] }
          : {}),
      },
      [p2.userId]: {
        ...sub2,
        ...(typeof eff2 === 'number' ? { effectiveTimeMs: eff2 } : {}),
        ...(resolution.stolenLettersByUser?.[p2.userId] !== undefined
          ? { stolenLetters: resolution.stolenLettersByUser[p2.userId] }
          : {}),
      },
    };
    match.submissions = enrichedSubs;

    if (resolution.winnerUserId) {
      match.scores[resolution.winnerUserId] = (match.scores[resolution.winnerUserId] ?? 0) + 1;
    }

    const summary: MatchRoundSummary = {
      roundNumber: match.currentRound,
      winnerUserId: resolution.winnerUserId,
      replayed: resolution.replayed,
      sequenceMode: match.sequenceMode,
      ...(match.nextRoundRuleLabel ? { roundRuleLabel: match.nextRoundRuleLabel } : {}),
      letterCount: match.sequence.length,
      players: { ...enrichedSubs },
    };
    match.roundHistory = [...match.roundHistory, summary];

    const neededWins = Math.ceil(match.seriesFormat / 2);
    const s1 = match.scores[p1.userId] ?? 0;
    const s2 = match.scores[p2.userId] ?? 0;
    const hitTieCap = resolution.replayed && match.roundHistory.length >= match.seriesFormat + 2;

    if (
      s1 >= neededWins ||
      s2 >= neededWins ||
      (!resolution.replayed && match.currentRound >= match.seriesFormat) ||
      hitTieCap
    ) {
      match.status = 'finished';
      if (s1 !== s2) {
        match.winnerUserId = s1 > s2 ? p1.userId : p2.userId;
      } else {
        // Fair tie-breaker on hitTieCap: faster cumulative valid round time across series
        const sumValid = (uid: string): number => {
          let total = 0;
          let count = 0;
          for (const rh of match.roundHistory) {
            const t = rh.players[uid]?.validTimeMs;
            if (typeof t === 'number' && t > 0) {
              total += t;
              count++;
            }
          }
          return count > 0 ? total / count : Number.POSITIVE_INFINITY;
        };
        const avg1 = sumValid(p1.userId);
        const avg2 = sumValid(p2.userId);
        if (avg1 !== avg2) {
          match.winnerUserId = avg1 < avg2 ? p1.userId : p2.userId;
        } else {
          match.winnerUserId = (nowMs & 1) === 0 ? p1.userId : p2.userId;
        }
      }
      match.rematchDeadlineAt = nowMs + LIVE_MATCH_CONFIG.rematchWindowMs;

      if (match.mode === 'ranked' && !match.unrankedBotFallback) {
        const p1Won = match.winnerUserId === p1.userId;
        match.eloChanges = {
          [p1.userId]: buildServerEloChangeSummary({
            playerElo: p1.rating,
            opponentElo: p2.rating,
            won: p1Won,
            isSweepWin: p1Won && s2 === 0,
            isBot: p2.isBot,
          }),
          [p2.userId]: buildServerEloChangeSummary({
            playerElo: p2.rating,
            opponentElo: p1.rating,
            won: !p1Won,
            isSweepWin: !p1Won && s1 === 0,
            isBot: p1.isBot,
          }),
        };
      }
      await this.saveMatch(match);
      await this.persistMatchOutcomeToD1(match, nowMs);
      await this.scheduleNextAlarm(match);
      this.broadcast({ type: 'match', match, serverNow: nowMs });
      return true;
    }

    // Advance to next round in series (or replay exact tie on currentRound)
    const nextRound = resolution.replayed ? match.currentRound : match.currentRound + 1;
    const nextSeqSpec = generateSequenceForMatchRound(match, nextRound);
    match.currentRound = nextRound;
    match.sequence = nextSeqSpec.sequence;
    match.sequenceMode = nextSeqSpec.sequenceMode;
    match.nextRoundRuleLabel = nextSeqSpec.ruleLabel;
    match.letterCount = nextSeqSpec.sequence.length;
    match.roundSeed = `${match.matchId}:r${nextRound}${resolution.replayed ? `:t${match.roundHistory.length}` : ''}`;
    match.submissions = {};
    match.lastProgressIndex = { [p1.userId]: 0, [p2.userId]: 0 };

    const nextReady: Record<string, boolean> = {
      [p1.userId]: false,
      [p2.userId]: false,
    };
    const nextBotReadyAt: Record<string, number> = {};
    if (p1.isBot) nextBotReadyAt[p1.userId] = nowMs + pickBotReadyDelayMs();
    if (p2.isBot) nextBotReadyAt[p2.userId] = nowMs + pickBotReadyDelayMs();
    match.readyBy = nextReady;
    match.botReadyAt = Object.keys(nextBotReadyAt).length > 0 ? nextBotReadyAt : undefined;

    const botPlayer = p1.isBot ? p1 : p2.isBot ? p2 : null;
    const humanPlayer = p1.isBot ? p2 : p1;
    if (botPlayer) {
      const botSched = generateSmartBotRoundSchedule({
        roundNumber: nextRound,
        recentTimesMsPerLetter: toPerLetterTimes(humanPlayer.recentTimes, nextSeqSpec.sequence.length),
        letterCount: nextSeqSpec.sequence.length,
        sequenceMode: nextSeqSpec.sequenceMode,
        seed: match.roundSeed,
      });
      match.botSchedules = { ...(match.botSchedules ?? {}), [nextRound]: botSched };
    }

    match.status = 'round-over';
    match.readyDeadlineAt = nowMs + LIVE_MATCH_CONFIG.interRoundBreakMs;
    match.roundStartAt = 0;

    await this.saveMatch(match);
    await this.scheduleNextAlarm(match);
    this.broadcast({ type: 'match', match, serverNow: nowMs });
    return true;
  }

  private async requeuePresentPlayersAfterAwayCancel(match: MatchState): Promise<void> {
    if (match.queueOrigin !== 'ranked' && match.queueOrigin !== 'duel-daily') return;
    const reqIds = match.requeueUserIds ?? [];
    if (reqIds.length === 0) return;
    const mmStub = this.env.MATCHMAKER.get(this.env.MATCHMAKER.idFromName('global'));
    for (const p of match.players) {
      if (p.isBot || !reqIds.includes(p.userId)) continue;
      await mmStub
        .fetch('http://do/requeue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ queue: match.queueOrigin, participant: p }),
        })
        .catch(() => undefined);
    }
  }

  private async advanceTimersIfDue(match: MatchState): Promise<boolean> {
    const now = Date.now();
    const readyCheckDeadline =
      match.awayDeadlineAt && match.awayDeadlineAt > 0
        ? Math.min(match.readyDeadlineAt, match.awayDeadlineAt)
        : match.readyDeadlineAt;
    if (match.status === 'ready-check' && readyCheckDeadline > 0 && now >= readyCheckDeadline) {
      const anyAway = match.players.some((p) => !p.isBot && Boolean(match.awayBy?.[p.userId]));
      const hadAwayTimeout = anyAway || Boolean(match.awayDeadlineAt && now >= match.awayDeadlineAt);
      const presentHumans = match.players
        .filter((p) => !p.isBot && !match.awayBy?.[p.userId] && Boolean(match.readyBy[p.userId]))
        .map((p) => p.userId);
      const nonAwayHumans =
        presentHumans.length > 0
          ? presentHumans
          : match.players
              .filter((p) => !p.isBot && !match.awayBy?.[p.userId])
              .map((p) => p.userId);

      // Fair cancel during ready-check: no win/loss/Elo penalty for either player, requeue present human.
      match.status = 'cancelled';
      match.winnerUserId = null;
      match.reason = hadAwayTimeout ? 'away-timeout' : 'Ready check expired';
      if (nonAwayHumans.length > 0 && !match.players.every((p) => p.isBot || match.awayBy?.[p.userId])) {
        match.requeueUserIds = nonAwayHumans;
      }
      await this.saveMatch(match);
      await this.scheduleNextAlarm(match);
      await this.requeuePresentPlayersAfterAwayCancel(match);
      this.broadcast({ type: 'match', match, serverNow: now });
      return true;
    }

    if (match.status === 'round-over') {
      let botChanged = false;
      for (const [botId, readyAt] of Object.entries(match.botReadyAt ?? {})) {
        if (!match.readyBy[botId] && now >= readyAt) {
          match.readyBy[botId] = true;
          botChanged = true;
        }
      }
      const allReady = match.players.every((p) => Boolean(match.readyBy[p.userId]));
      if (allReady || (match.readyDeadlineAt > 0 && now >= match.readyDeadlineAt)) {
        match.status = 'countdown';
        match.roundStartAt = now + LIVE_MATCH_CONFIG.readyCountdownMs;
        await this.saveMatch(match);
        await this.scheduleNextAlarm(match);
        this.broadcast({ type: 'match', match, serverNow: now });
        return true;
      }
      if (botChanged) {
        await this.saveMatch(match);
        await this.scheduleNextAlarm(match);
        this.broadcast({ type: 'match', match, serverNow: now });
        return true;
      }
    }

    if (match.status === 'countdown' && match.roundStartAt > 0 && now >= match.roundStartAt) {
      match.status = 'racing';
      await this.saveMatch(match);
      await this.scheduleNextAlarm(match);
      this.broadcast({ type: 'match', match, serverNow: now });
      return true;
    }

    if (match.status === 'racing') {
      const subsCount = Object.keys(match.submissions).length;
      const hardTimeout = match.roundStartAt + match.roundLimitMs + 2500;
      const singleGraceDone =
        subsCount === 1 &&
        !match.players.some((p) => p.isBot) &&
        Math.max(...Object.values(match.submissions).map((s) => s.submittedAtMs)) +
          LIVE_MATCH_CONFIG.roundResolutionGraceMs +
          1500 <=
          now;

      if (now >= hardTimeout || singleGraceDone) {
        for (const p of match.players) {
          if (!match.submissions[p.userId]) {
            if (p.isBot) {
              const sched = match.botSchedules?.[match.currentRound];
              match.submissions[p.userId] = {
                userId: p.userId,
                finished: true,
                validTimeMs: sched?.totalMs ?? 15_000,
                cursor: match.sequence.length,
                mistakes: sched?.mistakes ?? 0,
                accuracyPct: sched?.accuracyPct ?? 100,
                forfeited: false,
                unverified: false,
                submittedAtMs: now,
              };
            } else {
              match.submissions[p.userId] = {
                userId: p.userId,
                finished: true,
                validTimeMs: null,
                cursor: match.lastProgressIndex[p.userId] ?? 0,
                mistakes: 0,
                accuracyPct: 0,
                forfeited: false,
                unverified: false,
                submittedAtMs: now,
              };
            }
          }
        }
        await this.resolveCompletedRound(match, now);
        return true;
      }
    }

    return false;
  }

  override async alarm(): Promise<void> {
    const match = await this.loadMatch();
    if (!match) return;
    if (
      (match.status === 'finished' || match.status === 'cancelled') &&
      Date.now() >= match.updatedAt + FINISHED_CLEANUP_TTL_MS - 1000
    ) {
      this.cachedMatch = null;
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.advanceTimersIfDue(match);
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const meta = (ws.deserializeAttachment() as MatchWsAttachment | null) ?? {
      userId: null,
      fouls: 0,
      winStart: Date.now(),
      count: 0,
      lastEmoteAt: 0,
    };

    const recordFoul = (reason: string) => {
      meta.fouls += 1;
      console.warn(`[MatchDO] ws drop (${reason}), fouls=${meta.fouls}`);
      ws.serializeAttachment(meta);
      if (meta.fouls >= MAX_WS_FOULS) {
        ws.close(1008, reason);
      } else {
        try {
          ws.send(JSON.stringify({ type: 'error', code: 'ws_policy', message: reason }));
        } catch {
          // Ignore broken send
        }
      }
    };

    const byteLen =
      typeof message === 'string' ? new TextEncoder().encode(message).byteLength : message.byteLength;
    if (byteLen > MAX_WS_FRAME_BYTES) {
      recordFoul('frame_too_large');
      return;
    }

    const now = Date.now();
    if (now - meta.winStart > 1000) {
      meta.winStart = now;
      meta.count = 0;
    }
    meta.count += 1;
    if (meta.count > MAX_WS_MSGS_PER_SEC) {
      recordFoul('rate_limit_exceeded');
      return;
    }

    if (typeof message !== 'string') {
      recordFoul('binary_frame_unsupported');
      return;
    }

    let parsed: WsClientMsg;
    try {
      parsed = JSON.parse(message) as WsClientMsg;
    } catch {
      recordFoul('invalid_json');
      return;
    }

    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
      recordFoul('invalid_message_shape');
      return;
    }

    if (parsed.type === 'ping') {
      ws.serializeAttachment(meta);
      if (meta.userId) {
        const current = await this.loadMatch();
        if (current && current.playerIds.includes(meta.userId)) {
          current.lastHeartbeatAt[meta.userId] = now;
          await this.advanceTimersIfDue(current);
        }
      }
      ws.send(JSON.stringify({ type: 'pong', serverNow: now } satisfies WsServerMsg));
      return;
    }

    const match = await this.loadMatch();
    if (!match) {
      ws.close(1008, 'match_not_found');
      return;
    }

    if (parsed.type === 'auth') {
      const claims = await verifyPlayerToken(parsed.token, this.env, this.lastWsUrl);
      if (!claims || !match.playerIds.includes(claims.userId)) {
        recordFoul('unauthorized_token');
        return;
      }
      meta.userId = claims.userId;
      ws.serializeAttachment(meta);
      ws.send(
        JSON.stringify({
          type: 'authed',
          userId: claims.userId,
          serverNow: now,
        } satisfies WsServerMsg)
      );
      ws.send(
        JSON.stringify({
          type: 'match',
          match: sanitizeMatchForClient(match),
          serverNow: now,
        } satisfies WsServerMsg)
      );
      return;
    }

    if (!meta.userId) {
      recordFoul('auth_required');
      return;
    }

    ws.serializeAttachment(meta);

    if (parsed.type === 'progress') {
      await this.advanceTimersIfDue(match);
      if (match.status !== 'racing') {
        return;
      }
      if (
        typeof parsed.index !== 'number' ||
        !Number.isInteger(parsed.index) ||
        parsed.index < 0 ||
        parsed.index > match.sequence.length
      ) {
        recordFoul('invalid_progress_index');
        return;
      }
      const prev = match.lastProgressIndex[meta.userId] ?? 0;
      const nextIdx = Math.max(prev, parsed.index);
      match.lastProgressIndex[meta.userId] = nextIdx;
      match.lastProgressAt[meta.userId] = now;
      await this.saveMatch(match);
      this.broadcastExcept(meta.userId, {
        type: 'progress',
        userId: meta.userId,
        index: nextIdx,
        serverNow: now,
      });
      return;
    }

    if (parsed.type === 'emote') {
      if (typeof parsed.emote !== 'string' || !VALID_EMOTES.has(parsed.emote)) {
        recordFoul('invalid_emote');
        return;
      }
      if (now - meta.lastEmoteAt < LIVE_MATCH_CONFIG.emoteCooldownMs - 200) {
        return;
      }
      meta.lastEmoteAt = now;
      ws.serializeAttachment(meta);
      this.broadcastExcept(meta.userId, {
        type: 'emote',
        userId: meta.userId,
        emote: parsed.emote as MatchEmote,
        at: now,
      });
      return;
    }

    recordFoul('unknown_message_type');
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

    if (url.pathname === '/init' && request.method === 'POST') {
      const body = await readBoundedJson<MatchInitPayload>(request);
      if (!body.ok) return internalJson({ error: body.error }, body.status);
      const match = createInitialMatchState(body.data);
      await this.saveMatch(match);
      await this.scheduleNextAlarm(match);
      return internalJson({ match: sanitizeMatchForClient(match), serverNow: Date.now() }, 201);
    }

    if (url.pathname === '/ws' && request.headers.get('Upgrade') === 'websocket') {
      this.lastWsUrl = request.url;
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      this.ctx.acceptWebSocket(server);
      const initMeta: MatchWsAttachment = {
        userId: null,
        fouls: 0,
        winStart: Date.now(),
        count: 0,
        lastEmoteAt: 0,
      };
      server.serializeAttachment(initMeta);
      return new Response(null, { status: 101, webSocket: client });
    }

    const match = await this.loadMatch();
    if (!match) return internalJson({ error: 'Match session expired.' }, 404);
    await this.advanceTimersIfDue(match);

    if (url.pathname === '/state' && request.method === 'GET') {
      const callerHeader = request.headers.get('X-Verified-User');
      if (callerHeader !== null && !match.playerIds.includes(callerHeader)) {
        return internalJson({ error: 'Unauthorized match participant.' }, 403);
      }
      return internalJson({ match: sanitizeMatchForClient(match), serverNow: Date.now() });
    }

    const callerId = request.headers.get('X-Verified-User');
    if (!callerId || !match.playerIds.includes(callerId)) {
      return internalJson({ error: 'Unauthorized match participant.' }, 403);
    }

    if (url.pathname === '/heartbeat' && request.method === 'POST') {
      match.lastHeartbeatAt[callerId] = Date.now();
      await this.saveMatch(match);
      return internalJson({ match: sanitizeMatchForClient(match), serverNow: Date.now() });
    }

    if (url.pathname === '/presence' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ hidden?: boolean }>(request, 512);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const now = Date.now();
      const hidden = Boolean(parsed.data.hidden);
      const next = markPlayerPresenceInState({
        state: {
          status: match.status,
          playerIds: match.playerIds,
          readyBy: match.readyBy,
          awayBy: match.awayBy,
          awayDeadlineAt: match.awayDeadlineAt,
          botReadyAtByUser: match.botReadyAt,
          readyDeadlineAt: match.readyDeadlineAt,
          roundStartAt: match.roundStartAt,
        },
        userId: callerId,
        hidden,
        botUserIds: match.players.filter((p) => p.isBot).map((p) => p.userId),
        nowMs: now,
        countdownMs: match.players.some((p) => p.isBot)
          ? LIVE_MATCH_CONFIG.countdownMs
          : LIVE_MATCH_CONFIG.readyCountdownMs,
      });
      match.status = next.status;
      match.readyBy = next.readyBy;
      match.awayBy = next.awayBy;
      match.awayDeadlineAt = next.awayDeadlineAt;
      match.readyDeadlineAt = next.readyDeadlineAt;
      match.roundStartAt = next.roundStartAt;
      await this.saveMatch(match);
      await this.scheduleNextAlarm(match);
      this.broadcast({ type: 'match', match, serverNow: now });
      return internalJson({ match: sanitizeMatchForClient(match), serverNow: now });
    }

    if (url.pathname === '/ready' && request.method === 'POST') {
      const now = Date.now();
      if (match.status === 'ready-check' || match.status === 'round-over') {
        const next = markPlayerReadyInState({
          state: {
            status: match.status,
            playerIds: match.playerIds,
            readyBy: match.readyBy,
            awayBy: match.awayBy,
            awayDeadlineAt: match.awayDeadlineAt,
            botReadyAtByUser: match.botReadyAt,
            readyDeadlineAt: match.readyDeadlineAt,
            roundStartAt: match.roundStartAt,
          },
          userId: callerId,
          nowMs: now,
          countdownMs: match.players.some((p) => p.isBot)
            ? LIVE_MATCH_CONFIG.countdownMs
            : LIVE_MATCH_CONFIG.readyCountdownMs,
        });
        match.status = next.status;
        match.readyBy = next.readyBy;
        match.awayBy = next.awayBy;
        match.awayDeadlineAt = next.awayDeadlineAt;
        match.roundStartAt = next.roundStartAt;
        if (next.status === 'cancelled') {
          match.winnerUserId = null;
          match.reason = next.cancelReason ?? 'ready-timeout';
        }
        await this.saveMatch(match);
        await this.scheduleNextAlarm(match);
        this.broadcast({ type: 'match', match, serverNow: now });
      }
      return internalJson({ match: sanitizeMatchForClient(match), serverNow: now });
    }

    if (url.pathname === '/progress' && request.method === 'POST') {
      if (match.status !== 'racing') {
        return internalJson({ ok: true });
      }
      const parsed = await readBoundedJson<{ index: number }>(request, 1024);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      const idx = parsed.data.index;
      if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx > match.sequence.length) {
        return internalJson({ error: 'Invalid progress index.' }, 400);
      }
      const now = Date.now();
      const nextIdx = Math.max(match.lastProgressIndex[callerId] ?? 0, idx);
      match.lastProgressIndex[callerId] = nextIdx;
      match.lastProgressAt[callerId] = now;
      await this.saveMatch(match);
      this.broadcastExcept(callerId, {
        type: 'progress',
        userId: callerId,
        index: nextIdx,
        serverNow: now,
      });
      return internalJson({ ok: true });
    }

    if (url.pathname === '/emote' && request.method === 'POST') {
      const parsed = await readBoundedJson<{ emote: string }>(request, 512);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);
      if (!VALID_EMOTES.has(parsed.data.emote)) {
        return internalJson({ error: 'Invalid emote.' }, 400);
      }
      const now = Date.now();
      const lastAt = this.lastHttpEmoteAt.get(callerId) ?? 0;
      if (now - lastAt < LIVE_MATCH_CONFIG.emoteCooldownMs - 200) {
        return internalJson({ ok: false, throttled: true }, 429);
      }
      this.lastHttpEmoteAt.set(callerId, now);
      this.broadcastExcept(callerId, {
        type: 'emote',
        userId: callerId,
        emote: parsed.data.emote as MatchEmote,
        at: now,
      });
      return internalJson({ ok: true });
    }

    if (url.pathname === '/finish-round' && request.method === 'POST') {
      const parsed = await readBoundedJson<{
        round: number;
        keyLog: KeyLogEntry[];
        mistakes?: number;
        falseStarted: boolean;
        timedOut?: boolean;
        inputMode?: 'keyboard' | 'pointer' | 'mixed';
        inputIntegrity?: unknown;
      }>(request);
      if (!parsed.ok) return internalJson({ error: parsed.error }, parsed.status);

      const now = Date.now();
      if (match.status === 'finished' || match.status === 'cancelled') {
        return internalJson({ match: sanitizeMatchForClient(match), serverNow: now });
      }
      if (parsed.data.round !== match.currentRound) {
        return internalJson({ match: sanitizeMatchForClient(match), serverNow: now });
      }
      if (match.submissions[callerId]) {
        return internalJson({ match: sanitizeMatchForClient(match), serverNow: now });
      }
      if (match.status !== 'racing' || !match.roundStartAt || now < match.roundStartAt) {
        return internalJson({ error: 'Round has not started yet.' }, 409);
      }

      const sub = validateMatchRoundSubmission({
        match,
        userId: callerId,
        keyLog: parsed.data.keyLog,
        falseStarted: Boolean(parsed.data.falseStarted),
        timedOut: Boolean(parsed.data.timedOut),
        inputMode: parsed.data.inputMode,
        inputIntegrity: parsed.data.inputIntegrity as
          | import('../../src/shared/types').InputIntegrityTelemetry
          | undefined,
        strictBotHeuristics: true,
        nowMs: now,
      });
      match.submissions[callerId] = sub;

      const opp = match.players.find((p) => p.userId !== callerId);
      if (opp?.isBot && !match.submissions[opp.userId]) {
        const sched =
          match.botSchedules?.[match.currentRound] ??
          generateSmartBotRoundSchedule({
            roundNumber: match.currentRound,
            recentTimesMsPerLetter: toPerLetterTimes(
              match.players.find((p) => !p.isBot)?.recentTimes,
              match.sequence.length
            ),
            letterCount: match.sequence.length,
            sequenceMode: match.sequenceMode,
            seed: match.roundSeed,
          });
        match.submissions[opp.userId] = {
          userId: opp.userId,
          finished: true,
          validTimeMs: sched.totalMs,
          cursor: match.sequence.length,
          mistakes: sched.mistakes,
          accuracyPct: sched.accuracyPct,
          forfeited: false,
          unverified: false,
          submittedAtMs: now,
        };
      }

      const bothDone = match.players.every((p) => Boolean(match.submissions[p.userId]));
      if (bothDone) {
        await this.resolveCompletedRound(match, now);
      } else {
        await this.saveMatch(match);
        await this.scheduleNextAlarm(match);
        this.broadcast({ type: 'match', match, serverNow: now });
      }

      return internalJson({ match: sanitizeMatchForClient(match), serverNow: now });
    }

    if (url.pathname === '/forfeit' && request.method === 'POST') {
      const now = Date.now();
      if (match.status !== 'finished' && match.status !== 'cancelled') {
        const [p1, p2] = match.players;
        const opp = match.players.find((p) => p.userId !== callerId);
        match.status = 'finished';
        match.winnerUserId = opp?.userId ?? null;
        match.reason = 'Forfeited';
        if (match.mode === 'ranked' && !match.unrankedBotFallback && match.winnerUserId) {
          const p1Won = match.winnerUserId === p1.userId;
          match.eloChanges = {
            [p1.userId]: buildServerEloChangeSummary({
              playerElo: p1.rating,
              opponentElo: p2.rating,
              won: p1Won,
              isSweepWin: false,
              isBot: p2.isBot,
            }),
            [p2.userId]: buildServerEloChangeSummary({
              playerElo: p2.rating,
              opponentElo: p1.rating,
              won: !p1Won,
              isSweepWin: false,
              isBot: p1.isBot,
            }),
          };
        }
        await this.saveMatch(match);
        await this.persistMatchOutcomeToD1(match, now);
        await this.scheduleNextAlarm(match);
        this.broadcast({ type: 'match', match, serverNow: now });
      }
      return internalJson({ match: sanitizeMatchForClient(match) });
    }

    if (url.pathname === '/rematch' && request.method === 'POST') {
      const now = Date.now();
      if (match.status !== 'finished') {
        return internalJson({ error: 'Match is not finished yet.' }, 409);
      }
      if (match.rematchDeadlineAt && now > match.rematchDeadlineAt && !match.rematchMatchId) {
        return internalJson({ error: 'Rematch window expired.' }, 410);
      }

      if (match.rematchMatchId) {
        const existingStub = this.env.MATCH.get(this.env.MATCH.idFromName(match.rematchMatchId));
        const res = await existingStub.fetch('http://do/state');
        if (res.ok) {
          const { match: existingRematch } = (await res.json()) as { match: MatchState };
          return internalJson({
            match: sanitizeMatchForClient(match),
            rematchMatch: sanitizeMatchForClient(existingRematch),
            rematchStarted: true,
          });
        }
      }

      const votes: Record<string, boolean> = { ...(match.rematchVotes ?? {}), [callerId]: true };
      const opp = match.players.find((p) => p.userId !== callerId);
      if (opp?.isBot) votes[opp.userId] = true;
      match.rematchVotes = votes;

      const allVoted = match.players.every((p) => p.isBot || votes[p.userId]);
      if (!allVoted) {
        await this.saveMatch(match);
        this.broadcast({ type: 'match', match, serverNow: now });
        return internalJson({
          match: sanitizeMatchForClient(match),
          rematchMatch: sanitizeMatchForClient(match),
          rematchStarted: false,
        });
      }

      if (this.rematchInFlight) {
        return internalJson({ error: 'Rematch creation already in progress.' }, 409);
      }
      this.rematchInFlight = true;
      try {
        const rematchId = `rm_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
        const p0 = match.players[0];
        const p1 = match.players[1].isBot
          ? buildBotParticipantForPlayer(p0, rematchId)
          : match.players[1];

        const rematchPayload: MatchInitPayload = {
          matchId: rematchId,
          mode: match.mode,
          queueOrigin: match.queueOrigin,
          unrankedBotFallback: match.unrankedBotFallback,
          players: [p0, p1],
          sequenceMode: match.sequenceMode,
          seriesFormat: match.seriesFormat,
          taunts: match.taunts,
          startImmediately: true,
        };
        const stub = this.env.MATCH.get(this.env.MATCH.idFromName(rematchId));
        const createdRes = await stub.fetch('http://do/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(rematchPayload),
        });
        const { match: rematchMatch } = (await createdRes.json()) as { match: MatchState };

        match.rematchMatchId = rematchMatch.matchId;
        await this.saveMatch(match);
        this.broadcast({ type: 'rematch', match, rematchMatch, serverNow: now });
        return internalJson({
          match: sanitizeMatchForClient(match),
          rematchMatch: sanitizeMatchForClient(rematchMatch),
          rematchStarted: true,
        });
      } finally {
        this.rematchInFlight = false;
      }
    }

    return internalJson({ error: 'Not found' }, 404);
  }
}
