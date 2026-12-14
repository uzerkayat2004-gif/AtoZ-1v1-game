import type {
  FriendRoom,
  FriendTauntConfig,
  MatchEmote,
  MatchMode,
  MatchState,
  QueueParticipant,
  QueueType,
  SequenceMode,
  SeriesFormat,
} from '../../src/shared/types';

export interface Env {
  MATCHMAKER: DurableObjectNamespace;
  ROOM: DurableObjectNamespace;
  MATCH: DurableObjectNamespace;
  CUP: DurableObjectNamespace;
  DB?: D1Database;
  ALLOWED_ORIGINS?: string;
  TOKEN_SECRET?: string;
  ADMIN_SECRET?: string;
}

export type PlayerClaim = {
  userId: string;
  username: string;
  countryCode?: string | undefined;
  rating: number;
  recentTimes?: number[] | undefined;
};

export type RoomInitPayload = {
  code: string;
  host: QueueParticipant;
  sequenceMode: SequenceMode;
  seriesFormat: 3 | 5;
  taunts?: FriendTauntConfig | undefined;
};

export type MatchInitPayload = {
  matchId: string;
  mode: MatchMode;
  queueOrigin: QueueType | 'friend';
  unrankedBotFallback: boolean;
  players: [QueueParticipant, QueueParticipant];
  sequenceMode?: SequenceMode | undefined;
  seriesFormat?: SeriesFormat | undefined;
  taunts?: FriendTauntConfig | undefined;
  startImmediately?: boolean | undefined;
  awayBy?: Record<string, boolean> | undefined;
};

export type WsClientMsg =
  | { type: 'auth'; token: string }
  | { type: 'progress'; index: number }
  | { type: 'emote'; emote: MatchEmote }
  | { type: 'ping' };

export type WsServerMsg =
  | { type: 'authed'; userId: string; serverNow: number }
  | { type: 'room'; room: FriendRoom; serverNow: number }
  | { type: 'matched'; match: MatchState; serverNow: number }
  | { type: 'match'; match: MatchState; serverNow: number }
  | { type: 'progress'; userId: string; index: number; serverNow: number }
  | { type: 'emote'; userId: string; emote: MatchEmote; at: number }
  | { type: 'rematch'; match: MatchState; rematchMatch: MatchState; serverNow: number }
  | { type: 'pong'; serverNow: number }
  | { type: 'error'; code: string; message: string };
