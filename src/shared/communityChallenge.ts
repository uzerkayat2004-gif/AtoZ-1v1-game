import { ALPHABET } from './sequences';
import type {
  DailyMetadata,
  KeyLogEntry,
  SequenceMode,
  SoloDailyKind,
} from './types';

export type EmojiTile = '🟩' | '🟨' | '🟥';

export function buildWordleEmojiGrid(params: {
  sequence: readonly string[];
  keyLog: readonly KeyLogEntry[];
}): { rows: [string, string]; gridString: string; tiles: EmojiTile[] } {
  const { sequence, keyLog } = params;
  const mistakenLetters = new Set<string>();
  const letterGaps = new Map<string, number[]>();

  let prevMs = 0;
  for (const [idx, msSinceGo, correct] of keyLog) {
    const ch = (sequence[idx] ?? '').toUpperCase();
    if (!ch || ch < 'A' || ch > 'Z') continue;
    if (!correct) {
      mistakenLetters.add(ch);
      continue;
    }
    const gap = Math.max(1, msSinceGo - prevMs);
    prevMs = msSinceGo;
    const list = letterGaps.get(ch) ?? [];
    list.push(gap);
    letterGaps.set(ch, list);
  }

  const allAvgGaps: number[] = [];
  for (const [, gaps] of letterGaps.entries()) {
    const avg = gaps.reduce((s, v) => s + v, 0) / gaps.length;
    allAvgGaps.push(avg);
  }
  const sortedGaps = [...allAvgGaps].sort((a, b) => a - b);
  const medianGap =
    sortedGaps.length > 0 ? sortedGaps[Math.floor(sortedGaps.length / 2)]! : 260;
  const slowThreshold = Math.max(380, medianGap * 1.45);

  const tiles: EmojiTile[] = ALPHABET.map((letter) => {
    if (mistakenLetters.has(letter)) {
      return '🟥';
    }
    const gaps = letterGaps.get(letter);
    if (!gaps || gaps.length === 0) {
      // Unreached letter in sequence counts as red miss if present in sequence
      return sequence.includes(letter) ? '🟥' : '🟩';
    }
    const avg = gaps.reduce((s, v) => s + v, 0) / gaps.length;
    return avg >= slowThreshold ? '🟨' : '🟩';
  });

  const row1 = tiles.slice(0, 13).join('');
  const row2 = tiles.slice(13, 26).join('');
  return {
    rows: [row1, row2],
    gridString: `${row1}\n${row2}`,
    tiles,
  };
}

export function formatWordleResultComment(params: {
  postNumber: number;
  challengeName: string;
  timeMs: number | null;
  rank: number | null;
  streak: number;
  gridString: string;
  userNote?: string | undefined;
  username?: string | undefined;
  prefixUsername?: boolean | undefined;
}): string {
  const timeText =
    params.timeMs !== null ? `${(params.timeMs / 1000).toFixed(3)}s` : 'DNF';
  const rankPart = params.rank !== null ? ` · #${params.rank} today` : '';
  const streakPart = params.streak > 0 ? ` · 🔥 ${params.streak}` : '';
  const header =
    params.prefixUsername && params.username
      ? `${params.username} · AtoZ Day ${params.postNumber} · ${params.challengeName}`
      : `AtoZ Day ${params.postNumber} · ${params.challengeName}`;
  const core = `${header}\n⏱ ${timeText}${rankPart}${streakPart}\n${params.gridString}`;
  const note = params.userNote?.trim();
  return note ? `${note}\n\n${core}` : core;
}

export type PinnedLeaderboardEntry = {
  rank: number;
  username: string;
  displayValue: string;
};

export function formatPinnedDailyResultsComment(params: {
  postNumber: number;
  formattedDate: string;
  soloName: string;
  soloRows: readonly PinnedLeaderboardEntry[];
  twistName?: string | undefined;
  twistRows?: readonly PinnedLeaderboardEntry[] | undefined;
  isFinal: boolean;
}): string {
  const heading = params.isFinal
    ? `🏁 **Final results — AtoZ Day ${params.postNumber} (${params.formattedDate})**`
    : `🏁 **Today's results — AtoZ Day ${params.postNumber} (${params.formattedDate})**`;

  const subtitle = params.isFinal
    ? 'Day closed! Final Top 10 leaderboard below.'
    : 'Reply with your run from inside the game using **Post my result**!';

  const formatSection = (title: string, rows: readonly PinnedLeaderboardEntry[]) => {
    if (rows.length === 0) {
      return `**${title}**\n*No runs yet — claim #1!*`;
    }
    const lines = rows
      .slice(0, 10)
      .map((r) => `${r.rank}. ${r.username} — ${r.displayValue}`);
    return `**${title}**\n${lines.join('\n')}`;
  };

  const sections = [
    `${heading}\n${subtitle}`,
    formatSection(`Daily Solo · ${params.soloName} (Top 10)`, params.soloRows),
  ];

  if (params.twistRows && params.twistRows.length > 0) {
    sections.push(
      formatSection(
        `Daily Twist${params.twistName ? ` · ${params.twistName}` : ''} (Top 10)`,
        params.twistRows
      )
    );
  }

  return sections.join('\n\n');
}

const BLOCKED_WORDS = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dick',
  'pussy',
  'whore',
  'slut',
  'faggot',
  'fag',
  'nigger',
  'nigga',
  'retard',
  'kike',
  'chink',
  'spic',
  'tranny',
  'rape',
  'kys',
  'kill yourself',
  'porn',
  'hentai',
  'nude',
  'nsfw',
  'http://',
  'https://',
] as const;

const BIDI_AND_ZERO_WIDTH_RE = /[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const MARKDOWN_LINK_RE = /\[[^\]]*\]\s*\([^)]*\)/;
const LINK_OR_DOMAIN_RE =
  /(?:https?:\/\/|www\.|\/\/[a-z0-9-]+|\b[a-z0-9-]+\.(?:com|net|org|io|co|gg|me|tv|xyz|info|biz|ru|cn|tk|ml|ga|cf|ly|to|cc|app|dev|site|online|link|click|club|top|shop|pro|ai)\b)/i;
const HTML_TAG_RE = /<\/?[a-z][^>]*>/i;

/**
 * Strips invisible control, zero-width, and BiDi override characters so obfuscation
 * cannot bypass link/profanity checks or corrupt card rendering.
 */
export function sanitizeUserVisibleText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let stripped = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      stripped += raw[i];
    } else if (code === 0x09 || code === 0x0a || code === 0x0d) {
      stripped += ' ';
    }
  }
  return stripped.replace(BIDI_AND_ZERO_WIDTH_RE, '').replace(/\s+/g, ' ').trim();
}

export function containsUnsafeLinkOrMarkup(text: string): boolean {
  const cleaned = sanitizeUserVisibleText(text);
  if (!cleaned) return false;
  return (
    MARKDOWN_LINK_RE.test(cleaned) ||
    LINK_OR_DOMAIN_RE.test(cleaned) ||
    HTML_TAG_RE.test(cleaned)
  );
}

export function isSafeChallengeText(text: string): boolean {
  const normalized = sanitizeUserVisibleText(text).toLowerCase();
  if (!normalized) return false;
  if (containsUnsafeLinkOrMarkup(normalized)) return false;
  for (const word of BLOCKED_WORDS) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = word.includes('://') || word.includes(' ')
      ? new RegExp(escaped, 'i')
      : new RegExp(`\\b${escaped}\\b`, 'i');
    if (re.test(normalized)) {
      return false;
    }
  }
  return true;
}

export type SuggestedChallengeRule = 'classic' | 'reverse' | 'shuffled' | 'double' | 'triple';

export type CommunityChallengeSpec = {
  kind: 'solo' | 'duel';
  rule: SuggestedChallengeRule;
  limitSec: number;
  name: string;
  authorUsername: string;
  authorUserId?: string | undefined;
  commentId?: string | undefined;
  score: number;
};

export type ChallengeParseResult =
  | { valid: true; spec: CommunityChallengeSpec }
  | { valid: false; reason: 'missing-prefix' | 'unsafe-language' | 'invalid-rule' | 'invalid-limit' | 'invalid-name' };

const RULE_LABELS: Record<SuggestedChallengeRule, { name: string; sequenceMode: SequenceMode; runs: number; soloKind: SoloDailyKind }> = {
  classic: { name: 'Community Classic', sequenceMode: 'classic', runs: 1, soloKind: 'beat-the-clock' },
  reverse: { name: 'Community Reverse', sequenceMode: 'reverse', runs: 1, soloKind: 'reverse' },
  shuffled: { name: 'Community Shuffle', sequenceMode: 'shuffled', runs: 1, soloKind: 'random-letters' },
  double: { name: 'Community Double A→Z', sequenceMode: 'classic', runs: 2, soloKind: 'double-run' },
  triple: { name: 'Community Double Sprint', sequenceMode: 'classic', runs: 2, soloKind: 'double-run' },
};

export function formatChallengeSuggestionComment(input: {
  kind: 'solo' | 'duel';
  rule: SuggestedChallengeRule;
  limitSec: number;
  name?: string | undefined;
}): string {
  const cleanName = (input.name ?? '').replace(/[\r\n|]/g, ' ').trim().slice(0, 32);
  const parts = [
    `!challenge mode=${input.kind}`,
    `rule=${input.rule}`,
    `limit=${input.limitSec}s`,
  ];
  if (cleanName) {
    parts.push(`name=${cleanName}`);
  }
  return parts.join(' | ');
}

export function parseAndValidateChallengeComment(params: {
  body: string;
  authorUsername: string;
  authorUserId?: string | undefined;
  commentId?: string | undefined;
  score?: number | undefined;
}): ChallengeParseResult {
  const trimmed = params.body.trim();
  if (!/^!challenge\b/i.test(trimmed)) {
    return { valid: false, reason: 'missing-prefix' };
  }

  const afterPrefix = trimmed.replace(/^!challenge\b[:\s-]*/i, '').trim();
  if (!afterPrefix || !isSafeChallengeText(afterPrefix)) {
    return { valid: false, reason: 'unsafe-language' };
  }

  let kind: 'solo' | 'duel' = 'solo';
  if (/\b(?:mode=)?duel\b|\b1v1\b/i.test(afterPrefix)) {
    kind = 'duel';
  }

  let rule: SuggestedChallengeRule | null = null;
  const explicitRule = /rule=([a-z-]+)/i.exec(afterPrefix)?.[1]?.toLowerCase();
  if (explicitRule === 'classic' || explicitRule === 'reverse' || explicitRule === 'shuffled' || explicitRule === 'double' || explicitRule === 'triple') {
    rule = explicitRule;
  } else if (/\btriple\b|\b78\b/i.test(afterPrefix)) {
    rule = 'triple';
  } else if (/\bdouble\b|\b52\b/i.test(afterPrefix)) {
    rule = 'double';
  } else if (/\breverse\b|\bz\s*to\s*a\b|\bbackwards\b/i.test(afterPrefix)) {
    rule = 'reverse';
  } else if (/\bshuffle(?:d)?\b|\brandom\b/i.test(afterPrefix)) {
    rule = 'shuffled';
  } else if (/\bclassic\b|\ba\s*to\s*z\b/i.test(afterPrefix)) {
    rule = 'classic';
  }

  if (!rule) {
    return { valid: false, reason: 'invalid-rule' };
  }

  let limitSec = 25;
  const limitMatch = /(?:limit=)?(\d{1,3})\s*s\b/i.exec(afterPrefix) ?? /limit=(\d{1,3})\b/i.exec(afterPrefix);
  if (limitMatch?.[1]) {
    const parsed = Number.parseInt(limitMatch[1], 10);
    if (!Number.isFinite(parsed) || parsed < 8 || parsed > 90) {
      return { valid: false, reason: 'invalid-limit' };
    }
    limitSec = parsed;
  }

  let customName = RULE_LABELS[rule].name;
  const nameMatch = /name=([^|\n\r]+)/i.exec(afterPrefix) ?? /"([^"]{2,32})"/.exec(afterPrefix);
  if (nameMatch?.[1]) {
    const rawName = nameMatch[1].trim().replace(/\s+/g, ' ');
    if (rawName.length < 2 || rawName.length > 36 || /[^a-zA-Z0-9 '\-!?→]/.test(rawName)) {
      return { valid: false, reason: 'invalid-name' };
    }
    if (!isSafeChallengeText(rawName)) {
      return { valid: false, reason: 'unsafe-language' };
    }
    customName = rawName;
  }

  return {
    valid: true,
    spec: {
      kind,
      rule,
      limitSec,
      name: customName,
      authorUsername: params.authorUsername,
      authorUserId: params.authorUserId,
      commentId: params.commentId,
      score: params.score ?? 1,
    },
  };
}

export function applyCommunityChallengeToMetadata(
  base: DailyMetadata,
  spec: CommunityChallengeSpec | null | undefined
): DailyMetadata {
  if (!spec) return base;
  const meta = RULE_LABELS[spec.rule];
  const limitMs = spec.limitSec * 1000;
  const letterCount = 26 * meta.runs;

  if (spec.kind === 'solo') {
    const trollLine = `Community pick by ${spec.authorUsername}: ${spec.name} (${letterCount} letters, ${spec.limitSec}s).`;
    const postTitle = `AtoZ Day ${base.postNumber}: ${spec.name} (by ${spec.authorUsername}) • ${spec.name} + ${base.duel.name}`;
    return {
      ...base,
      postTitle: postTitle.length <= 300 ? postTitle : `${postTitle.slice(0, 297)}...`,
      trollLine,
      communityAuthorUsername: spec.authorUsername,
      solo: {
        ...base.solo,
        kind: meta.soloKind,
        name: spec.name,
        description: `Community-voted challenge by ${spec.authorUsername}`,
        sequenceMode: meta.sequenceMode,
        runs: meta.runs,
        letterCount,
        limitMs,
      },
    };
  }

  const duelHook = `Community 1v1 pick by ${spec.authorUsername}: ${spec.name}!`;
  const postTitle = `AtoZ Day ${base.postNumber}: ${base.trollLine} • ${base.solo.name} + ${spec.name} (by ${spec.authorUsername})`;
  return {
    ...base,
    postTitle: postTitle.length <= 300 ? postTitle : `${postTitle.slice(0, 297)}...`,
    duelHook,
    communityAuthorUsername: spec.authorUsername,
    duel: {
      ...base.duel,
      kind: spec.rule === 'reverse' ? 'reverse' : spec.rule === 'shuffled' ? 'random-letters' : 'double-atoz',
      name: spec.name,
      description: `Community-voted 1v1 challenge by ${spec.authorUsername}`,
      sequenceMode: meta.sequenceMode,
      runs: meta.runs,
      letterCount,
      roundLimitMs: limitMs,
    },
  };
}
