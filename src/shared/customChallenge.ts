import { formatLocalAndUtcTime, formatLocalTimeWithZone } from './calendar';
import {
  containsUnsafeLinkOrMarkup,
  isSafeChallengeText,
  sanitizeUserVisibleText,
} from './communityChallenge';
import { CUSTOM_RULES, type RuleDefinition } from './rules';
import { ALPHABET } from './sequences';
import { evaluateTwistKeyLog } from './twists';
import type {
  CustomChallenge,
  CustomChallengeDurationHours,
  CustomChallengeDurationUnit,
  CustomChallengeJoinStatus,
  CustomChallengeLimit,
  CustomChallengeParticipant,
  CustomChallengeRecordedGhost,
  CustomChallengeRuleId,
  CustomChallengeRuleSpec,
  CustomChallengeView,
  KeyLogEntry,
} from './types';

export const CUSTOM_CHALLENGE_DAILY_LIMIT = 3;
export const CUSTOM_CHALLENGE_HOST_ONLINE_MS = 90_000;
export const CUSTOM_CHALLENGE_LIVE_HOST_TIMEOUT_MS = 5 * 60_000;
export const CUSTOM_CHALLENGE_NEW_LEADER_BADGE_MS = 60 * 60_000;
export const CUSTOM_CHALLENGE_MIN_PLAYERS = 1;
export const CUSTOM_CHALLENGE_MAX_PLAYERS = 999;
export const CUSTOM_CHALLENGE_MIN_DURATION_MS = 5 * 60_000;
export const CUSTOM_CHALLENGE_MAX_DURATION_MS = 30 * 24 * 60 * 60_000;
export const CUSTOM_CHALLENGE_MIN_LIMIT_SEC = 2;
export const CUSTOM_CHALLENGE_MAX_LIMIT_SEC = 120;
export const CUSTOM_CHALLENGE_MIN_LETTERS = 5;
export const CUSTOM_CHALLENGE_MAX_LETTERS = 78;
export const CUSTOM_CHALLENGE_MAX_TITLE_LEN = 80;
export const CUSTOM_CHALLENGE_MAX_DESC_LEN = 160;

export const CUSTOM_CHALLENGE_LIMIT_SUGGESTIONS: readonly number[] = [5, 10, 25] as const;
export const CUSTOM_CHALLENGE_LIMIT_OPTIONS: readonly CustomChallengeLimit[] = [
  5,
  10,
  25,
  null,
] as const;

export const CUSTOM_CHALLENGE_DURATION_OPTIONS: readonly CustomChallengeDurationHours[] = [
  1,
  6,
  24,
] as const;

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function validateCustomPlayerLimit(
  rawInput: string | number | null | undefined,
  noLimit: boolean
): ValidationResult<number | null> {
  if (noLimit) return { ok: true, value: null };
  const str = String(rawInput ?? '').trim();
  if (!str) {
    return { ok: false, error: 'Enter a whole number from 1 to 999, or pick No limit.' };
  }
  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    return { ok: false, error: 'Player limit must be a whole number (1–999).' };
  }
  const num = Number(str);
  if (!Number.isInteger(num)) {
    return { ok: false, error: 'Decimals are not allowed — enter a whole number from 1 to 999.' };
  }
  if (num < CUSTOM_CHALLENGE_MIN_PLAYERS) {
    return { ok: false, error: 'Player limit must be at least 1 (no 0 or negative values).' };
  }
  if (num > CUSTOM_CHALLENGE_MAX_PLAYERS) {
    return { ok: false, error: 'Player limit cannot exceed 999.' };
  }
  return { ok: true, value: num };
}

export function validateCustomTimeOpen(
  rawValue: string | number | null | undefined,
  unit: CustomChallengeDurationUnit,
  noLimit: boolean
): ValidationResult<{ durationMs: number | null; label: string }> {
  if (noLimit) {
    return { ok: true, value: { durationMs: null, label: 'Open, no time limit' } };
  }
  const str = String(rawValue ?? '').trim();
  if (!str) {
    return { ok: false, error: 'Enter a duration (5 minutes to 30 days) or pick No limit.' };
  }
  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    return { ok: false, error: 'Time open must be a whole number.' };
  }
  const num = Number(str);
  if (!Number.isInteger(num)) {
    return { ok: false, error: 'Enter a whole number for time open (no decimals).' };
  }
  if (num <= 0) {
    return { ok: false, error: 'Duration must be greater than 0.' };
  }
  const unitMs =
    unit === 'minutes' ? 60_000 : unit === 'hours' ? 3_600_000 : 86_400_000;
  const durationMs = num * unitMs;
  if (durationMs < CUSTOM_CHALLENGE_MIN_DURATION_MS) {
    return { ok: false, error: 'Minimum time open is 5 minutes.' };
  }
  if (durationMs > CUSTOM_CHALLENGE_MAX_DURATION_MS) {
    return { ok: false, error: 'Maximum time open is 30 days.' };
  }
  const unitLabel = num === 1 ? unit.slice(0, -1) : unit;
  return { ok: true, value: { durationMs, label: `${num} ${unitLabel}` } };
}

function ruleToCustomSpec(rule: RuleDefinition): CustomChallengeRuleSpec {
  return {
    id: rule.legacyKind as CustomChallengeRuleId,
    canonicalRuleId: rule.ruleId,
    explainerClipId: rule.explainerClipId,
    label: rule.name,
    description: rule.description,
    clickOnly: Boolean(rule.clickOnly || rule.mirrored),
    suddenDeath: Boolean(rule.suddenDeath),
    blackoutImmediate: Boolean(rule.blackoutImmediate),
    mirrored: Boolean(rule.mirrored),
    limitMs: rule.limitMs,
    parMs: rule.parMs,
  };
}

export const CUSTOM_CHALLENGE_RULES: readonly CustomChallengeRuleSpec[] =
  CUSTOM_RULES.map(ruleToCustomSpec);

export function getCustomChallengeRule(ruleId: CustomChallengeRuleId): CustomChallengeRuleSpec {
  return CUSTOM_CHALLENGE_RULES.find((r) => r.id === ruleId) ?? CUSTOM_CHALLENGE_RULES[0]!;
}

export function getCustomChallengeSequence(ruleId: CustomChallengeRuleId): string[] {
  if (ruleId === 'first-half') return ALPHABET.slice(0, 13);
  if (ruleId === 'reverse') return [...ALPHABET].reverse();
  if (ruleId === 'skip') return ALPHABET.filter((_, idx) => idx % 2 === 0);
  if (ruleId === 'vowel-free') return ALPHABET.filter((ch) => !'AEIOU'.includes(ch));
  if (ruleId === 'double-vowels') {
    const out: string[] = [];
    for (const ch of ALPHABET) {
      out.push(ch);
      if ('AEIOU'.includes(ch)) out.push(ch);
    }
    return out;
  }
  return [...ALPHABET];
}

export function formatCustomChallengeTitle(hostUsername: string, ruleLabel: string): string {
  return `${hostUsername} challenges you: ${ruleLabel}`;
}

export function getCustomChallengeJoinedCount(challenge: CustomChallenge): number {
  return Object.values(challenge.participants).filter(
    (p) => p.userId !== challenge.hostUserId && p.status === 'approved'
  ).length;
}

export function formatCustomChallengeSlotsLabel(
  joinedCount: number,
  playerLimit: CustomChallengeLimit
): string {
  if (playerLimit !== null) {
    return `${joinedCount}/${playerLimit} challengers joined`;
  }
  return `${joinedCount} ${joinedCount === 1 ? 'challenger' : 'challengers'} joined`;
}

export function formatChallengeGapSeconds(gapMs: number): string {
  const safeMs = Math.max(1, Math.round(gapMs));
  return `${(safeMs / 1000).toFixed(3)}s`;
}

export function formatCustomTimeLeft(
  expiresAt: number | null,
  nowMs: number = Date.now(),
  explicitTimeZone?: string | undefined
): string {
  if (expiresAt === null) return 'Open, no time limit';
  const remainingMs = expiresAt - nowMs;
  if (remainingMs <= 0) return 'Closed (time expired)';
  const totalMins = Math.ceil(remainingMs / 60_000);
  const days = Math.floor(totalMins / (24 * 60));
  const hours = Math.floor((totalMins % (24 * 60)) / 60);
  const mins = totalMins % 60;
  const span =
    days > 0
      ? `${days}d ${hours}h left`
      : hours > 0
        ? `${hours}h ${mins}m left`
        : `${mins}m left`;
  return `${span} · ends ${formatLocalTimeWithZone(expiresAt, explicitTimeZone)}`;
}

export function evaluateCustomChallengeKeyLog(params: {
  rule: CustomChallengeRuleSpec;
  sequence: readonly string[];
  keyLog: KeyLogEntry[];
}): { suddenDeathDied: boolean; deadAtLetter: string | null; reachedIndex: number } {
  return evaluateTwistKeyLog({
    twist: { suddenDeath: params.rule.suddenDeath },
    sequence: params.sequence,
    keyLog: params.keyLog,
  });
}

export function validateCustomChallengeTitle(
  raw: string | null | undefined
): ValidationResult<string | null> {
  if (raw !== null && raw !== undefined && typeof raw !== 'string') {
    return { ok: false, error: 'Challenge name must be text.' };
  }
  const trimmed = sanitizeUserVisibleText(raw);
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > CUSTOM_CHALLENGE_MAX_TITLE_LEN) {
    return {
      ok: false,
      error: `Challenge name must be ${CUSTOM_CHALLENGE_MAX_TITLE_LEN} characters or fewer.`,
    };
  }
  if (containsUnsafeLinkOrMarkup(trimmed)) {
    return { ok: false, error: 'Links and markup are not allowed in challenge names.' };
  }
  if (!isSafeChallengeText(trimmed)) {
    return { ok: false, error: 'Please keep challenge names friendly and safe.' };
  }
  return { ok: true, value: trimmed };
}

export function validateCustomChallengeDescription(
  raw: string | null | undefined
): ValidationResult<string | null> {
  if (raw !== null && raw !== undefined && typeof raw !== 'string') {
    return { ok: false, error: 'Description must be text.' };
  }
  const trimmed = sanitizeUserVisibleText(raw);
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > CUSTOM_CHALLENGE_MAX_DESC_LEN) {
    return {
      ok: false,
      error: `Description must be ${CUSTOM_CHALLENGE_MAX_DESC_LEN} characters or fewer.`,
    };
  }
  if (containsUnsafeLinkOrMarkup(trimmed)) {
    return { ok: false, error: 'Links and markup are not allowed in challenge descriptions.' };
  }
  if (!isSafeChallengeText(trimmed)) {
    return { ok: false, error: 'Please keep challenge descriptions friendly and safe.' };
  }
  return { ok: true, value: trimmed };
}

export function validateCustomTimeLimitSec(
  raw: string | number | null | undefined,
  fallbackMs: number
): ValidationResult<number> {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return { ok: true, value: fallbackMs };
  }
  const str = String(raw).trim();
  if (!/^-?\d+(\.\d+)?$/.test(str)) {
    return { ok: false, error: 'Time limit must be a whole number of seconds.' };
  }
  const sec = Number(str);
  if (!Number.isInteger(sec)) {
    return { ok: false, error: 'Time limit must be a whole number (no decimals).' };
  }
  if (sec < CUSTOM_CHALLENGE_MIN_LIMIT_SEC || sec > CUSTOM_CHALLENGE_MAX_LIMIT_SEC) {
    return {
      ok: false,
      error: `Time limit must be between ${CUSTOM_CHALLENGE_MIN_LIMIT_SEC}s and ${CUSTOM_CHALLENGE_MAX_LIMIT_SEC}s.`,
    };
  }
  return { ok: true, value: sec * 1000 };
}

export function validateCustomLetters(
  raw: string | readonly string[] | null | undefined,
  fallbackSequence: readonly string[]
): ValidationResult<string[]> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: [...fallbackSequence] };
  }
  const joined = Array.isArray(raw) ? raw.join('') : String(raw);
  const cleaned = joined.toUpperCase().replace(/[\s,→\-–]+/g, '');
  if (!cleaned) {
    return { ok: true, value: [...fallbackSequence] };
  }
  if (!/^[A-Z]+$/.test(cleaned)) {
    return { ok: false, error: 'Letters must contain only A–Z characters.' };
  }
  if (
    cleaned.length < CUSTOM_CHALLENGE_MIN_LETTERS ||
    cleaned.length > CUSTOM_CHALLENGE_MAX_LETTERS
  ) {
    return {
      ok: false,
      error: `Letters must be between ${CUSTOM_CHALLENGE_MIN_LETTERS} and ${CUSTOM_CHALLENGE_MAX_LETTERS} characters.`,
    };
  }
  return { ok: true, value: cleaned.split('') };
}

export type CustomChallengeEditImpact = {
  gameplayChanged: boolean;
  ruleOrSequenceChanged: boolean;
  playedCount: number;
  requiresBoardReset: boolean;
  needsHostSetupRun: boolean;
};

export function evaluateCustomChallengeEditImpact(params: {
  existing: Pick<
    CustomChallenge,
    'mode' | 'ruleId' | 'limitMs' | 'sequence' | 'hostGhost'
  >;
  playedCount: number;
  next: {
    mode: CustomChallenge['mode'];
    ruleId: CustomChallengeRuleId;
    limitMs: number;
    sequence: readonly string[];
  };
}): CustomChallengeEditImpact {
  const { existing, playedCount, next } = params;
  const modeChanged = existing.mode !== next.mode;
  const ruleChanged = existing.ruleId !== next.ruleId;
  const limitChanged = existing.limitMs !== next.limitMs;
  const sequenceChanged = existing.sequence.join('') !== next.sequence.join('');
  const ruleOrSequenceChanged = ruleChanged || limitChanged || sequenceChanged;
  const gameplayChanged = modeChanged || ruleOrSequenceChanged;
  const requiresBoardReset = gameplayChanged && playedCount > 0;
  const needsHostSetupRun =
    next.mode === 'ghost' &&
    (ruleOrSequenceChanged || requiresBoardReset || (modeChanged && !existing.hostGhost));

  return {
    gameplayChanged,
    ruleOrSequenceChanged,
    playedCount,
    requiresBoardReset,
    needsHostSetupRun,
  };
}

export function formatCustomChallengeDisplayTitle(
  challenge: Pick<CustomChallenge, 'customTitle' | 'hostUsername' | 'ruleLabel'>
): string {
  const custom = challenge.customTitle?.trim();
  if (custom) return custom;
  return formatCustomChallengeTitle(challenge.hostUsername, challenge.ruleLabel);
}

export function buildCustomChallengeView(params: {
  challenge: CustomChallenge;
  viewerUserId: string | null;
  remainingDailyQuota: number;
  nowMs?: number | undefined;
}): CustomChallengeView {
  const { challenge, viewerUserId, remainingDailyQuota } = params;
  const nowMs = params.nowMs ?? Date.now();
  const joinedCount = getCustomChallengeJoinedCount(challenge);
  const isFull =
    challenge.playerLimit !== null && joinedCount >= challenge.playerLimit;
  const isExpired = challenge.expiresAt !== null && nowMs >= challenge.expiresAt;
  const hostOnline =
    challenge.status !== 'closed' &&
    nowMs - challenge.hostLastActiveAt <= CUSTOM_CHALLENGE_HOST_ONLINE_MS;

  const hostAbsentOver5Min =
    challenge.mode === 'live' &&
    challenge.status === 'open' &&
    nowMs - challenge.hostLastActiveAt >= CUSTOM_CHALLENGE_LIVE_HOST_TIMEOUT_MS;

  const isClosed =
    challenge.status === 'closed' ||
    isExpired ||
    (hostAbsentOver5Min && !challenge.hostGhost);

  const viewerIsHost = Boolean(viewerUserId && viewerUserId === challenge.hostUserId);
  const participant = viewerUserId ? challenge.participants[viewerUserId] : undefined;
  const viewerJoinStatus: CustomChallengeJoinStatus = participant ? participant.status : 'none';

  const allPendingParticipants: CustomChallengeParticipant[] = Object.values(challenge.participants)
    .filter((p) => p.status === 'pending')
    .sort((a, b) => a.requestedAt - b.requestedAt);
  const pendingParticipants: CustomChallengeParticipant[] = viewerIsHost
    ? allPendingParticipants
    : viewerUserId
      ? allPendingParticipants.filter((p) => p.userId === viewerUserId)
      : [];

  const approvedParticipants: CustomChallengeParticipant[] = Object.values(challenge.participants)
    .filter((p) => p.status === 'approved')
    .sort((a, b) => a.requestedAt - b.requestedAt);

  const sortedEntries = [...challenge.entries].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? -1 : 1;
    const at = a.bestTimeMs ?? Number.MAX_SAFE_INTEGER;
    const bt = b.bestTimeMs ?? Number.MAX_SAFE_INTEGER;
    if (at !== bt) return at - bt;
    return a.updatedAt - b.updatedAt;
  });

  const firstCompleted = sortedEntries.find((e) => e.completed && e.bestTimeMs !== null) ?? null;
  const firstBestTimeMs = firstCompleted?.bestTimeMs ?? null;

  const standings = sortedEntries.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
    gapToFirstMs:
      idx > 0 && entry.completed && entry.bestTimeMs !== null && firstBestTimeMs !== null
        ? Math.max(0, entry.bestTimeMs - firstBestTimeMs)
        : null,
  }));

  const viewerStanding = viewerUserId
    ? standings.find((e) => e.userId === viewerUserId)
    : undefined;

  const leaderUserId = firstCompleted?.userId ?? null;
  const leaderUsername = firstCompleted?.username ?? null;
  const leaderTimeMs = firstBestTimeMs;
  const leaderChangedAt = challenge.leaderChangedAt ?? null;
  const isNewLeaderRecent = Boolean(
    leaderUserId &&
      leaderChangedAt !== null &&
      nowMs - leaderChangedAt >= 0 &&
      nowMs - leaderChangedAt < CUSTOM_CHALLENGE_NEW_LEADER_BADGE_MS
  );

  const challengerLeaderBeatHost = Boolean(
    firstCompleted &&
      firstCompleted.userId !== challenge.hostUserId &&
      firstCompleted.bestTimeMs !== null &&
      challenge.hostTimeMs !== null &&
      firstCompleted.bestTimeMs < challenge.hostTimeMs
  );
  const hostBeatenByUsername = challengerLeaderBeatHost ? firstCompleted!.username : null;
  const hostBeatenByTimeMs = challengerLeaderBeatHost ? firstCompleted!.bestTimeMs : null;
  const hostBeatenByGapMs =
    challengerLeaderBeatHost &&
    firstCompleted?.bestTimeMs !== null &&
    firstCompleted?.bestTimeMs !== undefined &&
    challenge.hostTimeMs !== null
      ? Math.max(1, challenge.hostTimeMs - firstCompleted.bestTimeMs)
      : null;

  const leaderBannerText = challengerLeaderBeatHost && hostBeatenByUsername && hostBeatenByGapMs !== null
    ? `${hostBeatenByUsername} beat the host by ${formatChallengeGapSeconds(hostBeatenByGapMs)}`
    : firstCompleted &&
        firstCompleted.userId === challenge.hostUserId &&
        challenge.hostReclaimedAt
      ? 'Host took the crown back'
      : null;

  const rest = { ...challenge };
  delete (rest as { entries?: unknown }).entries;
  if (!viewerIsHost) {
    // Strip private live invite room codes so third parties cannot hijack another player's room
    delete (rest as { liveInviteRoomByUser?: unknown }).liveInviteRoomByUser;
  }

  return {
    challenge: rest,
    title: formatCustomChallengeDisplayTitle(challenge),
    slotsLabel: formatCustomChallengeSlotsLabel(joinedCount, challenge.playerLimit),
    timeLeftLabel: formatCustomTimeLeft(challenge.expiresAt, nowMs),
    joinedCount,
    isFull,
    isExpired,
    isClosed,
    hostOnline,
    hostAbsentFallbackTriggered: Boolean(challenge.liveAutoFellBackToGhost || hostAbsentOver5Min),
    viewerIsHost,
    viewerJoinStatus,
    viewerBestTimeMs: viewerStanding?.bestTimeMs ?? null,
    viewerRank: viewerStanding?.completed ? viewerStanding.rank : null,
    viewerLiveInviteRoomCode:
      viewerUserId && challenge.liveInviteRoomByUser
        ? (challenge.liveInviteRoomByUser[viewerUserId] ?? null)
        : null,
    pendingParticipants,
    approvedParticipants,
    standings,
    leaderUserId,
    leaderUsername,
    leaderTimeMs,
    leaderChangedAt,
    isNewLeaderRecent,
    leaderBannerText,
    hostBeatenByUsername,
    hostBeatenByTimeMs,
    hostBeatenByGapMs,
    remainingDailyQuota: Math.max(0, remainingDailyQuota),
  };
}

export function formatCustomChallengeExpiryLabel(expiresAt: number | null): string {
  if (expiresAt === null) return 'Open, no time limit';
  return formatLocalAndUtcTime(expiresAt);
}

export interface RecordedDraftGhostFitInput {
  recordedGhost: CustomChallengeRecordedGhost | null | undefined;
  ruleId: CustomChallengeRuleId;
  limitMs: number;
  sequence: readonly string[];
}

export type RecordedDraftGhostFitResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'missing' | 'rule-or-letters-changed' | 'exceeds-time-limit';
      message: string | null;
    };

/**
 * Checks whether an already-recorded draft base run remains valid when challenge
 * parameters are edited. Changing only non-rule fields (time limit, player cap,
 * duration, title) keeps the draft run as long as the challenge rule/sequence
 * match and recorded finish time still beats or equals the selected time limit.
 */
export function evaluateRecordedDraftGhostFit(
  input: RecordedDraftGhostFitInput
): RecordedDraftGhostFitResult {
  const { recordedGhost, ruleId, limitMs, sequence } = input;
  if (!recordedGhost) {
    return { ok: false, reason: 'missing', message: null };
  }
  if (
    recordedGhost.ruleId !== ruleId ||
    recordedGhost.sequence.join('') !== sequence.join('')
  ) {
    return {
      ok: false,
      reason: 'rule-or-letters-changed',
      message: 'Challenge rule or letters changed — record a fresh base time for these settings.',
    };
  }
  if (recordedGhost.timeMs > limitMs) {
    const recordedSec = (recordedGhost.timeMs / 1000).toFixed(2);
    const limitSec = Math.round(limitMs / 1000);
    return {
      ok: false,
      reason: 'exceeds-time-limit',
      message: `Your recorded base time (${recordedSec}s) is slower than the ${limitSec}s time limit — record a faster base run under ${limitSec}s.`,
    };
  }
  return { ok: true };
}
