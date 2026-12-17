import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Crown,
  Flame,
  Image as ImageIcon,
  Link2,
  RotateCcw,
  Sparkles,
  Swords,
  Target,
  Trophy,
  X,
} from 'lucide-react';
import { showToast } from '../utils/toast';
import {
  buildBeatChallengeShareText,
  extractOffsetsFromKeyLog,
  type BeatChallengePayload,
} from '../../shared/beatChallenge';
import { buildWordleEmojiGrid } from '../../shared/communityChallenge';
import { LIVE_MATCH_CONFIG, MATCH_EMOTES } from '../../shared/config';
import { formatChallengeGapSeconds } from '../../shared/customChallenge';
import { formatPlacementLabel, getTierInfo, isPlaced } from '../../shared/elo';
import { analyzeKeyLogHeatmap } from '../../shared/ghosts';
import { ALPHABET } from '../../shared/sequences';
import { pickRandomRespectTaunt } from '../../shared/taunts';
import { copyTextToClipboard } from '../engine/shareCard';
import type {
  AudioProfile,
  CupFinishMatchResponse,
  CustomChallengeRecordedGhost,
  CustomChallengeView,
  FriendTauntConfig,
  GhostRun,
  KeyLogEntry,
  MatchEmote,
  MatchState,
  PlayerProfile,
  SequenceMode,
  SoloFinishResponse,
  ThemeMode,
  TrollFinishResponse,
  TrollStartResponse,
  TwistFinishResponse,
  TwistStartResponse,
} from '../../shared/types';
import { buildFriendRoomSharePayload } from '../../shared/shareLinks';
import { computeDuelSeriesLeaderboardScore } from '../../shared/scoring';
import { isCupMatchPlayableNow } from '../../shared/cup';
import type {
  CustomChallengeFinishPayload,
  CustomChallengeStartPayload,
} from './ArenaView';
import { AvatarBadge } from '../components/AvatarBadge';
import { ResultImageActions } from '../components/ResultImageActions';
import type { ShareImageCardSpec } from '../utils/shareImage';
import { ShareCardModal } from '../components/ShareCardModal';
import { TierBadge } from '../components/TierBadge';
import { apiClient, getServerNowMs } from '../engine/apiClient';
import {
  copyShareCardOrText,
  renderShareCardBlob,
  type ShareCardParams,
} from '../engine/shareCard';
import { soundEngine } from '../engine/soundEngine';
import { formatLimitSeconds, formatMs } from '../engine/typingEngine';

export type SoloResultPayload = {
  kind: 'solo';
  mode: 'solo-daily' | 'sprint';
  challengeName: string;
  data: SoloFinishResponse;
  dayKey: string;
  postNumber: number;
  sequence?: string[] | undefined;
  keyLog?: KeyLogEntry[] | undefined;
  viewer?: PlayerProfile | null | undefined;
  leftEarly?: boolean | undefined;
};

export type MatchResultPayload = {
  kind: 'match';
  match: MatchState;
  viewerUserId: string;
  streakAfter: number;
  postNumber: number;
  lastRoundSequence?: string[] | undefined;
  lastRoundKeyLog?: KeyLogEntry[] | undefined;
};

export type DojoResultPayload = {
  kind: 'dojo';
  botName: string;
  botElo: number;
  won: boolean;
  playerScore: number;
  opponentScore: number;
  bestSplitMs: number;
  avgAccuracyPct: number;
  leftEarly?: boolean | undefined;
};

export type CupResultPayload = {
  kind: 'cup';
  response: CupFinishMatchResponse;
  viewer: PlayerProfile;
  postNumber: number;
  bestSplitMs: number;
  avgAccuracyPct: number;
  lastRoundSequence?: string[] | undefined;
  lastRoundKeyLog?: KeyLogEntry[] | undefined;
};

export type TwistResultPayload = {
  kind: 'twist';
  data: TwistFinishResponse;
  twistSession: TwistStartResponse;
  dayKey: string;
  postNumber: number;
  sequence?: string[] | undefined;
  keyLog?: KeyLogEntry[] | undefined;
  viewer?: PlayerProfile | null | undefined;
  leftEarly?: boolean | undefined;
};

export type TrollResultPayload = {
  kind: 'troll';
  data: TrollFinishResponse;
  trollSession: TrollStartResponse;
  dayKey: string;
  postNumber: number;
  sequence?: string[] | undefined;
  keyLog?: KeyLogEntry[] | undefined;
  viewer?: PlayerProfile | null | undefined;
  leftEarly?: boolean | undefined;
};

export type CustomChallengeResultPayload = {
  kind: 'custom-challenge';
  data: CustomChallengeFinishPayload;
  customSession: CustomChallengeStartPayload;
  leftEarly?: boolean | undefined;
};

export type FriendGhostResultPayload = {
  kind: 'friend-ghost';
  code: string;
  mode: 'race' | 'record';
  sequenceMode?: SequenceMode | undefined;
  friendName: string;
  friendGhost: GhostRun | null;
  timeMs: number | null;
  won: boolean | null;
  accuracyPct: number;
  completed: boolean;
  sequence?: string[] | undefined;
  keyLog?: KeyLogEntry[] | undefined;
  taunts?: FriendTauntConfig | undefined;
  leftEarly?: boolean | undefined;
};

export type AnyResultPayload =
  | SoloResultPayload
  | MatchResultPayload
  | DojoResultPayload
  | CupResultPayload
  | TwistResultPayload
  | TrollResultPayload
  | CustomChallengeResultPayload
  | FriendGhostResultPayload;

type ResultViewProps = {
  result: AnyResultPayload;
  theme: ThemeMode;
  audioProfile: AudioProfile;
  todayPostUrl?: string | null | undefined;
  activeBeatChallenge?: BeatChallengePayload | null | undefined;
  postedResultToday?: boolean | undefined;
  onResultPostedToday?: (() => void) | undefined;
  onRematchReady?: ((newMatch: MatchState) => void) | undefined;
  onOpenCustomChallenge?: ((view: CustomChallengeView) => void) | undefined;
  sessionBestDraftGhost?: CustomChallengeRecordedGhost | null | undefined;
  onConfirmDraftGhost?: ((ghost: CustomChallengeRecordedGhost) => void) | undefined;
  onConfirmExistingHostGhost?: ((challengeId: string, ghost: CustomChallengeRecordedGhost) => Promise<void> | void) | undefined;
  onBackToDraftForm?: (() => void) | undefined;
  onPlayAgain: () => void;
  onNextOpponent?: (() => void) | undefined;
  onOpenBoards: () => void;
  onBackHome: () => void;
};

function ResultPlayBox({
  topSlot,
  onPlayAgain,
  playLabel = 'Play again',
  playIcon,
  onSecondaryAction,
  secondaryLabel = 'Boards',
  onBackHome,
}: {
  topSlot?: ReactNode | undefined;
  onPlayAgain?: (() => void) | undefined;
  playLabel?: string | undefined;
  playIcon?: ReactNode | undefined;
  onSecondaryAction?: (() => void) | undefined;
  secondaryLabel?: string | undefined;
  onBackHome: () => void;
}) {
  return (
    <div
      className="subtile space-y-2 rounded-2xl p-3 text-left"
      data-testid="result-primary-actions"
    >
      <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-3">
        PLAY
      </div>
      {topSlot}
      {onPlayAgain ? (
        <div
          className={
            onSecondaryAction && playLabel.length <= 12
              ? 'grid grid-cols-2 gap-2'
              : 'flex flex-col gap-2'
          }
        >
          <button
            type="button"
            onClick={onPlayAgain}
            className="btn btn-primary min-w-0"
            data-testid="result-play-again-btn"
          >
            {playIcon ?? <RotateCcw className="h-4 w-4 shrink-0" />}
            <span className="truncate">{playLabel}</span>
          </button>
          {onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="btn btn-secondary min-w-0"
              data-testid="result-boards-btn"
            >
              <Trophy className="h-4 w-4 shrink-0" />
              <span className="truncate">{secondaryLabel}</span>
            </button>
          )}
        </div>
      ) : onSecondaryAction ? (
        <button
          type="button"
          onClick={onSecondaryAction}
          className="btn btn-secondary w-full"
          data-testid="result-boards-btn"
        >
          <Trophy className="h-4 w-4 shrink-0" />
          <span className="truncate">{secondaryLabel}</span>
        </button>
      ) : null}
      <button
        type="button"
        onClick={onBackHome}
        className="btn btn-primary w-full"
        data-testid="result-back-btn"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </button>
    </div>
  );
}

function ChasingRankBanner({
  rank,
  timeMs,
  scoreUnit,
  lettersCount,
  rows,
  onPlayAgain,
}: {
  rank: number | null;
  timeMs: number | null;
  scoreUnit?: 'ms' | 'letters' | undefined;
  lettersCount?: number | null | undefined;
  rows?: ReadonlyArray<{ rank: number; username: string; score: number }> | undefined;
  onPlayAgain: () => void;
}) {
  if (rank === null) return null;
  if (scoreUnit !== 'letters' && timeMs === null) return null;
  if (scoreUnit === 'letters' && (lettersCount === null || lettersCount === undefined)) return null;
  if (rank === 1) {
    return (
      <div
        data-testid="result-chasing-hook"
        className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/40 bg-amber-500/12 px-3 py-2 text-left text-xs font-bold text-amber-800 dark:text-amber-200"
      >
        <span className="flex items-center gap-1.5">
          <Crown className="h-4 w-4 shrink-0 text-amber-500" />
          <span>#1 on the Global Board! Share your grid to dare a friend.</span>
        </span>
      </div>
    );
  }
  const ahead = rows?.find((r) => r.rank === rank - 1);
  if (!ahead || ahead.score <= 0) return null;
  if (scoreUnit === 'letters') {
    const mine = lettersCount ?? 0;
    if (ahead.score <= mine) return null;
    const gapLetters = Math.max(1, Math.round(ahead.score - mine));
    return (
      <button
        type="button"
        onClick={onPlayAgain}
        data-testid="result-chasing-hook"
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border border-accent/35 bg-accent/10 px-3 py-2 text-left text-xs font-bold text-ink transition hover:border-accent hover:bg-accent/15"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Target className="h-4 w-4 shrink-0 text-accent" />
          <span className="truncate">
            <strong className="font-mono text-accent">
              {gapLetters} {gapLetters === 1 ? 'letter' : 'letters'}
            </strong>{' '}
            behind{' '}
            <strong className="text-ink">
              #{ahead.rank} {ahead.username}
            </strong>
          </span>
        </span>
        <span className="shrink-0 font-mono text-[11px] font-extrabold text-accent">Retry →</span>
      </button>
    );
  }
  if (timeMs === null || timeMs <= ahead.score) return null;
  const gapSec = ((timeMs - ahead.score) / 1000).toFixed(2);
  return (
    <button
      type="button"
      onClick={onPlayAgain}
      data-testid="result-chasing-hook"
      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border border-accent/35 bg-accent/10 px-3 py-2 text-left text-xs font-bold text-ink transition hover:border-accent hover:bg-accent/15"
    >
      <span className="flex min-w-0 items-center gap-2">
        <Target className="h-4 w-4 shrink-0 text-accent" />
        <span className="truncate">
          <strong className="font-mono text-accent">{gapSec}s</strong> behind{' '}
          <strong className="text-ink">
            #{ahead.rank} {ahead.username}
          </strong>
        </span>
      </span>
      <span className="shrink-0 font-mono text-[11px] font-extrabold text-accent">Retry →</span>
    </button>
  );
}

function buildResultEmojiPayload(params: {
  sequence?: readonly string[] | undefined;
  keyLog?: readonly KeyLogEntry[] | undefined;
  header: string;
  statsLine: string;
}): { rows: [string, string]; shareText: string } | undefined {
  if (!params.sequence?.length || !params.keyLog?.length) return undefined;
  const grid = buildWordleEmojiGrid({ sequence: params.sequence, keyLog: params.keyLog });
  const liveUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://atoz-1v1.pages.dev';
  return {
    rows: grid.rows,
    shareText: `${params.header}\n${params.statsLine}\n${grid.gridString}\n${liveUrl}`,
  };
}

function buildBeatPayload(params: {
  name: string;
  countryCode?: string | undefined;
  timeMs: number | null;
  modeLabel: string;
  sequence?: readonly string[] | undefined;
  keyLog?: readonly KeyLogEntry[] | undefined;
}): BeatChallengePayload | undefined {
  if (params.timeMs === null || !Number.isFinite(params.timeMs) || params.timeMs < 1000) {
    return undefined;
  }
  const seq = params.sequence && params.sequence.length >= 4 ? [...params.sequence] : [...ALPHABET];
  return {
    v: 1,
    name: params.name || 'Player',
    countryCode: params.countryCode || 'US',
    timeMs: Math.round(params.timeMs),
    modeLabel: params.modeLabel,
    sequence: seq,
    offsetsMs: extractOffsetsFromKeyLog(seq, params.keyLog, params.timeMs),
  };
}

function ResultShareBox({
  spec,
  onPreviewCard,
  previewLabel = 'Preview Result Card (1080×1350)',
  copyingCard = false,
  emojiGrid,
  beatChallenge,
}: {
  spec: ShareImageCardSpec;
  onPreviewCard?: (() => void) | undefined;
  previewLabel?: string | undefined;
  copyingCard?: boolean | undefined;
  emojiGrid?: { rows: [string, string]; shareText: string } | undefined;
  beatChallenge?: BeatChallengePayload | undefined;
}) {
  const [copiedEmoji, setCopiedEmoji] = useState(false);
  const [copiedBeatLink, setCopiedBeatLink] = useState(false);

  const handleCopyEmoji = async () => {
    if (!emojiGrid) return;
    try {
      await navigator.clipboard.writeText(emojiGrid.shareText);
      setCopiedEmoji(true);
      showToast('Emoji speed grid copied! Paste in WhatsApp, Discord, or X.');
      window.setTimeout(() => setCopiedEmoji(false), 2000);
    } catch {
      showToast('Could not copy automatically — try Share or Download.');
    }
  };

  const handleCopyBeatLink = async () => {
    if (!beatChallenge) return;
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://atoz-1v1.pages.dev';
    const text = buildBeatChallengeShareText(origin, beatChallenge);
    apiClient.trackFunnelEvent('beat_link_created');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedBeatLink(true);
        showToast('Ghost challenge link copied! Send it to a friend to race your live ghost.');
        window.setTimeout(() => setCopiedBeatLink(false), 2400);
        return;
      }
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: 'Beat my time on AtoZ 1v1!', text });
        setCopiedBeatLink(true);
        window.setTimeout(() => setCopiedBeatLink(false), 2400);
        return;
      }
      showToast('Could not copy automatically — try again.');
    } catch {
      showToast('Could not copy automatically — try again.');
    }
  };

  return (
    <div
      className="subtile space-y-2.5 rounded-2xl p-3 text-left"
      data-testid="result-share-actions"
    >
      <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-3">
        SHARE &amp; CHALLENGE
      </div>
      {beatChallenge && (
        <button
          type="button"
          onClick={() => void handleCopyBeatLink()}
          className="btn btn-primary w-full"
          data-testid="result-beat-link-btn"
        >
          {copiedBeatLink ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
          {copiedBeatLink
            ? 'Ghost Link Copied — Send to a Friend!'
            : `Challenge Friend to Beat ${formatMs(beatChallenge.timeMs)}`}
        </button>
      )}
      {emojiGrid && (
        <div
          className="space-y-2 rounded-xl border border-line bg-white/60 p-2.5 text-center dark:bg-black/25"
          data-testid="result-emoji-grid-box"
        >
          <div className="overflow-x-auto font-mono text-[13px] leading-snug tracking-[0.05em] select-all">
            <div className="whitespace-nowrap">{emojiGrid.rows[0]}</div>
            <div className="whitespace-nowrap">{emojiGrid.rows[1]}</div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="whitespace-nowrap font-mono text-[10px] font-semibold text-ink-3">
              🟩 Fast · 🟨 Steady · 🟥 Miss
            </span>
            <button
              type="button"
              onClick={() => void handleCopyEmoji()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg bg-accent/15 px-2.5 py-1 font-mono text-[11px] font-extrabold text-accent transition hover:bg-accent/25"
              data-testid="result-copy-emoji-btn"
            >
              {copiedEmoji ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedEmoji ? 'Copied!' : 'Copy Grid'}
            </button>
          </div>
        </div>
      )}
      {onPreviewCard && (
        <button
          type="button"
          disabled={copyingCard}
          onClick={onPreviewCard}
          className="btn btn-secondary w-full"
          data-testid="result-preview-card-btn"
        >
          <ImageIcon className="h-4 w-4" />
          {copyingCard ? 'Preparing card...' : previewLabel}
        </button>
      )}
      <ResultImageActions spec={spec} />
    </div>
  );
}

export function ResultView({
  result,
  theme,
  audioProfile,
  todayPostUrl,
  activeBeatChallenge,
  onRematchReady,
  onOpenCustomChallenge,
  sessionBestDraftGhost,
  onConfirmDraftGhost,
  onConfirmExistingHostGhost,
  onBackToDraftForm,
  onPlayAgain,
  onNextOpponent,
  onOpenBoards,
  onBackHome,
}: ResultViewProps) {
  const [cardCopyMsg, setCardCopyMsg] = useState<string | null>(null);
  const [copyingCard, setCopyingCard] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [sharePreviewUrl, setSharePreviewUrl] = useState<string | null>(null);
  const [lockingHostGhost, setLockingHostGhost] = useState(false);
  const [friendGhostSavedMs, setFriendGhostSavedMs] = useState<number | null>(null);
  const [savingFriendGhost, setSavingFriendGhost] = useState(false);

  useEffect(() => {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, []);

  useEffect(() => {
    return () => {
      if (sharePreviewUrl) URL.revokeObjectURL(sharePreviewUrl);
    };
  }, [sharePreviewUrl]);

  const [pbShake, setPbShake] = useState(
    () => result.kind === 'solo' && result.data.isNewPb && result.data.passed
  );
  const [promoModalOpen, setPromoModalOpen] = useState(() =>
    result.kind === 'match'
      ? Boolean(result.match.eloChanges?.[result.viewerUserId]?.promoted)
      : false
  );

  const initialMatch = result.kind === 'match' ? result.match : null;
  const [liveMatch, setLiveMatch] = useState<MatchState | null>(initialMatch);
  const [rematchRequested, setRematchRequested] = useState(false);
  const [rematchLeftSec, setRematchLeftSec] = useState<number>(() =>
    initialMatch?.rematchDeadlineAt
      ? Math.max(0, Math.ceil((initialMatch.rematchDeadlineAt - getServerNowMs()) / 1000))
      : Math.round(LIVE_MATCH_CONFIG.rematchWindowMs / 1000)
  );
  const [activeEmotes, setActiveEmotes] = useState<
    Record<string, { emote: MatchEmote; seq: number }>
  >({});
  const [emoteCoolingDown, setEmoteCoolingDown] = useState(false);

  const matchEloSummary =
    result.kind === 'match' ? result.match.eloChanges?.[result.viewerUserId] : undefined;
  const eloBeforePct = matchEloSummary ? getTierInfo(matchEloSummary.before).progressPct : 0;
  const eloAfterPct = matchEloSummary ? getTierInfo(matchEloSummary.after).progressPct : 0;
  const [animatedBarPct, setAnimatedBarPct] = useState(eloBeforePct);

  const emoteSeqRef = useRef(0);
  const rematchEnteredRef = useRef(false);

  const showEmoteBubble = useCallback((userId: string, emote: MatchEmote) => {
    const seq = ++emoteSeqRef.current;
    setActiveEmotes((prev) => ({ ...prev, [userId]: { emote, seq } }));
    window.setTimeout(() => {
      setActiveEmotes((prev) => {
        if (prev[userId]?.seq !== seq) return prev;
        const copy = { ...prev };
        delete copy[userId];
        return copy;
      });
    }, 2200);
  }, []);

  // Trigger ordered audio sequence: result sting (win/lose/pb) -> wait end + 300ms -> single voice -> lobby music resumes
  useEffect(() => {
    soundEngine.preloadAfterFirstRace();

    if ('leftEarly' in result && result.leftEarly) {
      soundEngine.setMusicContext('menu', 450);
      return () => {
        soundEngine.cancelResultSequence();
      };
    }

    if (result.kind === 'solo') {
      const { data } = result;
      const isCountdownBlitz = Boolean(data.countdownSprint || data.scoreUnit === 'letters');
      const beatLost = Boolean(
        activeBeatChallenge &&
          (!data.completed || data.timeMs === null || data.timeMs > activeBeatChallenge.timeMs)
      );
      const soloFailed =
        (isCountdownBlitz ? !data.passed : !data.passed || !data.completed) || beatLost;
      const closeSoloLoss =
        !isCountdownBlitz &&
        !beatLost &&
        soloFailed &&
        data.reachedIndex >= Math.max(1, data.totalLetters - 4) &&
        data.reachedIndex < data.totalLetters;
      if (data.isNewPb && data.passed && !beatLost) {
        window.setTimeout(() => setPbShake(false), 750);
      }
      const sting = audioProfile === 'mute' ? null : soloFailed ? 'lose' : data.isNewPb ? 'pb' : 'win';
      void soundEngine.playResultAudioSequence({
        sting,
        voice: {
          tookRank1: !beatLost && data.tookRank1Today,
          enteredTop5: !beatLost && data.enteredTop5Today,
          isNewPb: !beatLost && data.isNewPb,
          closeLoss: closeSoloLoss,
          lostToHuman: beatLost,
          soloFailed: soloFailed && !closeSoloLoss && !beatLost,
          keptStreak: data.streak,
          lossDeckKey: `solo:${result.mode}:${result.dayKey ?? 'daily'}`,
        },
        gapMs: 300,
        resumeLobbyAfter: true,
      });
    } else if (result.kind === 'dojo') {
      const closeDojoLoss = !result.won && result.opponentScore - result.playerScore === 1;
      void soundEngine.playResultAudioSequence({
        sting: audioProfile === 'mute' ? null : result.won ? 'win' : 'lose',
        voice: {
          wonDuel: result.won,
          closeLoss: closeDojoLoss,
          lostToBot: !result.won && !closeDojoLoss,
          lossDeckKey: `dojo:${result.botName.toLowerCase()}`,
        },
        gapMs: 300,
        resumeLobbyAfter: true,
      });
    } else if (result.kind === 'cup') {
      const { response, viewer } = result;
      const m = response.match;
      const opp = m.p1?.userId === viewer.userId ? m.p2 : m.p1;
      const myScore = m.scores?.[viewer.userId] ?? 0;
      const oppScore = opp ? (m.scores?.[opp.userId] ?? 0) : 0;
      const closeCupLoss = response.seriesWon === false && oppScore - myScore === 1;
      const sting =
        audioProfile === 'mute'
          ? null
          : response.botTookCup || response.seriesWon === false
            ? 'lose'
            : response.isChampion
              ? 'pb'
              : 'win';
      void soundEngine.playResultAudioSequence({
        sting,
        voice: response.botTookCup
          ? { lostToBot: true, lossDeckKey: `cup:${result.postNumber}:bot` }
          : response.isChampion
            ? { tookRank1: true }
            : response.seriesWon === true
              ? { wonDuel: true }
              : response.seriesWon === false
                ? closeCupLoss
                  ? { closeLoss: true, lossDeckKey: `cup:${result.postNumber}:${opp?.isBot ? 'bot' : 'human'}` }
                  : {
                      lostToBot: Boolean(opp?.isBot),
                      lostToHuman: !opp?.isBot,
                      lossDeckKey: `cup:${result.postNumber}:${opp?.isBot ? 'bot' : 'human'}`,
                    }
                : { isNewPb: false },
        gapMs: 300,
        resumeLobbyAfter: true,
      });
    } else if (result.kind === 'twist') {
      const { data } = result;
      const sting =
        audioProfile === 'mute' ? null : data.beatBoss ? 'pb' : data.passed ? 'win' : 'lose';
      void soundEngine.playResultAudioSequence({
        sting,
        voice: data.beatBoss
          ? { beatBoss: true }
          : data.deadAtLetter
            ? { suddenDeathDied: true, lossDeckKey: `twist:${result.dayKey ?? data.twist.id}` }
            : { lostToBoss: true, lossDeckKey: `twist:${result.dayKey ?? data.twist.id}` },
        gapMs: 300,
        resumeLobbyAfter: true,
      });
    } else if (result.kind === 'troll') {
      const { data } = result;
      const sting =
        audioProfile === 'mute' ? null : data.beatGremlin ? 'pb' : data.passed ? 'win' : 'lose';
      void soundEngine.playResultAudioSequence({
        sting,
        voice: data.beatGremlin
          ? { beatGremlin: true }
          : { lostToGremlin: true, lossDeckKey: `troll:${result.dayKey}` },
        gapMs: 300,
        resumeLobbyAfter: true,
      });
    } else if (result.kind === 'custom-challenge') {
      const won = result.data.isHostSetup
        ? result.data.passed
        : result.data.isHostReplay
          ? Boolean(result.data.hostReclaimedCrown || result.data.passed)
          : result.data.beatHost;
      const sting = audioProfile === 'mute' ? null : won ? 'win' : 'lose';
      const taunts = result.customSession.taunts ?? result.data.view?.challenge.taunts;
      if (result.data.isHostReplay) {
        if (result.data.hostReclaimedCrown) {
          soundEngine.playCrowdCheer(audioProfile);
        }
        void soundEngine.playResultAudioSequence({
          sting,
          voice: result.data.hostReclaimedCrown
            ? { tookRank1: true }
            : result.data.passed
              ? { wonDuel: true }
              : { soloFailed: true, lossDeckKey: `custom-replay:${result.customSession.challengeId}` },
          gapMs: 300,
          resumeLobbyAfter: true,
        });
        return () => {
          soundEngine.cancelResultSequence();
        };
      }
      if (!result.data.isHostSetup && !won && taunts?.winId) {
        let cancelled = false;
        void (async () => {
          if (sting) await soundEngine.playMusicJingle(sting);
          await new Promise((r) => setTimeout(r, 300));
          if (!cancelled) {
            await soundEngine.playFriendLossTaunt({
              contextKey: `custom:${result.customSession.challengeId}`,
              initialWinId: taunts.winId,
              senderUsername: result.customSession.hostUsername,
              customNote: taunts.customNote,
            });
          }
        })();
        return () => {
          cancelled = true;
          soundEngine.cancelResultSequence();
        };
      }
      if (!result.data.isHostSetup && won) {
        let cancelled = false;
        soundEngine.playCrowdCheer(audioProfile);
        const respect = pickRandomRespectTaunt(result.customSession.challengeId);
        void (async () => {
          if (sting) await soundEngine.playMusicJingle(sting);
          await new Promise((r) => setTimeout(r, 250));
          if (!cancelled) {
            if (result.data.tookLead || !taunts || soundEngine.getTrashTalkMuted()) {
              await soundEngine.playVoiceLine('hype_rank1');
            } else {
              await soundEngine.playFriendTauntById(
                respect.id === 'friend_respect_01' ? 'friend_respect_04' : respect.id,
                result.customSession.hostUsername
              );
            }
          }
        })();
        return () => {
          cancelled = true;
          soundEngine.cancelResultSequence();
        };
      }
      void soundEngine.playResultAudioSequence({
        sting,
        voice: won
          ? { wonDuel: true }
          : result.data.deadAtLetter
            ? { suddenDeathDied: true, lossDeckKey: `custom:${result.customSession.challengeId}` }
            : { lostToHuman: true, lossDeckKey: `custom:${result.customSession.challengeId}` },
        gapMs: 300,
        resumeLobbyAfter: true,
      });
    } else if (result.kind === 'friend-ghost') {
      const won = result.mode === 'record' ? result.completed : Boolean(result.won);
      const sting = audioProfile === 'mute' ? null : won ? 'win' : 'lose';
      if (result.mode === 'race' && !won && result.taunts?.winId) {
        let cancelled = false;
        void (async () => {
          if (sting) await soundEngine.playMusicJingle(sting);
          await new Promise((r) => setTimeout(r, 300));
          if (!cancelled) {
            await soundEngine.playFriendLossTaunt({
              contextKey: `friend-ghost:${result.code}`,
              initialWinId: result.taunts!.winId,
              senderUsername: result.friendName,
              customNote: result.taunts!.customNote,
            });
          }
        })();
        return () => {
          cancelled = true;
          soundEngine.cancelResultSequence();
        };
      }
      if (result.mode === 'race' && won && result.taunts) {
        let cancelled = false;
        const respect = pickRandomRespectTaunt(result.code);
        void (async () => {
          if (sting) await soundEngine.playMusicJingle(sting);
          await new Promise((r) => setTimeout(r, 300));
          if (!cancelled) {
            await soundEngine.playFriendTauntById(respect.id, result.friendName);
          }
        })();
        return () => {
          cancelled = true;
          soundEngine.cancelResultSequence();
        };
      }
      void soundEngine.playResultAudioSequence({
        sting,
        voice: won
          ? { wonDuel: true }
          : { lostToHuman: true, lossDeckKey: `friend-ghost:${result.code}` },
        gapMs: 300,
        resumeLobbyAfter: true,
      });
    } else if (result.kind === 'match') {
      const { match, viewerUserId, streakAfter } = result;
      const selfP = match.players.find((p) => p.userId === viewerUserId) ?? match.players[0];
      const oppP = match.players.find((p) => p.userId !== selfP.userId) ?? match.players[1];
      const won = match.winnerUserId === selfP.userId;
      const eloChange = match.eloChanges?.[selfP.userId];
      const streakTotal = match.streakUpdate?.streak ?? streakAfter;
      const myScore = match.scores?.[selfP.userId] ?? 0;
      const oppScore = match.scores?.[oppP.userId] ?? 0;
      const closeMatchLoss = !won && oppScore - myScore === 1 && myScore > 0;
      const sting = audioProfile === 'mute' ? null : won ? 'win' : 'lose';

      if (match.mode === 'friend' && match.taunts && !won && match.taunts.winId) {
        let cancelled = false;
        void (async () => {
          if (sting) await soundEngine.playMusicJingle(sting);
          await new Promise((r) => setTimeout(r, 300));
          if (!cancelled) {
            await soundEngine.playFriendLossTaunt({
              contextKey: `friend-duel:${oppP.userId}:${match.taunts!.winId}`,
              initialWinId: match.taunts!.winId,
              senderUsername: oppP.username,
              customNote: match.taunts!.customNote,
            });
          }
        })();
        return () => {
          cancelled = true;
          soundEngine.cancelResultSequence();
        };
      }

      void soundEngine.playResultAudioSequence({
        sting,
        voice: {
          promotedTier: eloChange?.promoted ? eloChange.tierAfter : undefined,
          demoted: eloChange?.demoted,
          wonTug: won && Boolean(match.tugOfWar),
          lostTug: !won && Boolean(match.tugOfWar),
          wonSteal: won && Boolean(match.stealOnMistake),
          lostSteal: !won && Boolean(match.stealOnMistake),
          matchWon: won,
          // Bypass the 1-line `match_lose` bucket in ResultView so normal 1v1 losses
          // rotate cleanly across the 8-line `roast_close_loss` / `roast_lost_bot` / `roast_lost_player` pools.
          matchLost: false,
          wonDuel: won,
          closeLoss: closeMatchLoss,
          lostToBot: !won && !closeMatchLoss && oppP.isBot,
          lostToHuman: !won && !closeMatchLoss && !oppP.isBot,
          keptStreak: streakTotal,
          lossDeckKey: `match:${match.mode}:${match.dayKey ?? 'daily'}:${oppP.isBot ? 'bot' : 'human'}`,
        },
        gapMs: 300,
        resumeLobbyAfter: true,
      });
    }

    return () => {
      soundEngine.cancelResultSequence();
    };
  }, [activeBeatChallenge, audioProfile, result]);

  // Smoothly animate Elo bar from before -> after
  useEffect(() => {
    if (result.kind !== 'match') return;
    const raf = requestAnimationFrame(() => {
      setAnimatedBarPct(eloAfterPct);
    });
    return () => cancelAnimationFrame(raf);
  }, [eloAfterPct, result.kind]);

  const rematchDeadlineRef = useRef<number>(
    result.kind === 'match' ? (result.match.rematchDeadlineAt ?? 0) : 0
  );
  useEffect(() => {
    if (result.kind === 'match') {
      rematchDeadlineRef.current = liveMatch?.rematchDeadlineAt ?? result.match.rematchDeadlineAt ?? 0;
    }
  }, [liveMatch?.rematchDeadlineAt, result]);

  // Post-match real-time WS + polling for Rematch votes, emotes & countdown timer
  useEffect(() => {
    if (result.kind !== 'match') return;
    const matchId = result.match.matchId;
    const selfId = result.viewerUserId;
    let active = true;

    const enterRematchIfNeeded = async (nextMatch: MatchState) => {
      if (!active || rematchEnteredRef.current) return;
      if (nextMatch.rematchMatchId) {
        try {
          const rm = await apiClient.getMatchState(nextMatch.rematchMatchId);
          if (active && !rematchEnteredRef.current) {
            rematchEnteredRef.current = true;
            onRematchReady?.(rm.match);
          }
        } catch {
          // Ignore transient fetch failure; next poll retries
        }
      }
    };

    const unsubWs = apiClient.subscribeMatch(matchId, {
      onMatch: (m) => {
        if (!active) return;
        setLiveMatch(m);
        if (m.rematchMatchId) {
          void enterRematchIfNeeded(m);
        }
      },
      onEmote: (uid, emote) => {
        if (!active || uid === selfId) return;
        showEmoteBubble(uid, emote);
      },
      onRematch: (rematchMatch) => {
        if (!active || rematchEnteredRef.current) return;
        rematchEnteredRef.current = true;
        onRematchReady?.(rematchMatch);
      },
    });

    const pollTimer = window.setInterval(() => {
      if (!active || rematchEnteredRef.current) return;
      void apiClient
        .getMatchState(matchId)
        .then((res) => {
          if (!active) return;
          setLiveMatch(res.match);
          if (res.match.rematchMatchId) {
            void enterRematchIfNeeded(res.match);
          }
        })
        .catch(() => undefined);
    }, 1500);

    const secTimer = window.setInterval(() => {
      if (!active) return;
      const deadline = rematchDeadlineRef.current;
      if (deadline > 0) {
        const left = Math.max(0, Math.ceil((deadline - getServerNowMs()) / 1000));
        setRematchLeftSec(left);
      } else {
        setRematchLeftSec(0);
      }
    }, 500);

    return () => {
      active = false;
      unsubWs();
      window.clearInterval(pollTimer);
      window.clearInterval(secTimer);
    };
  }, [onRematchReady, result, showEmoteBubble]);

  const soloAnalysis = useMemo(() => {
    if (result.kind !== 'solo' || !result.sequence?.length || !result.keyLog?.length) return null;
    return analyzeKeyLogHeatmap(result.sequence, result.keyLog);
  }, [result]);
  const soloHeatmap = soloAnalysis?.top3Slowest ?? [];

  const matchAnalysis = useMemo(() => {
    if (
      result.kind !== 'match' ||
      !result.lastRoundSequence?.length ||
      !result.lastRoundKeyLog?.length
    ) {
      return null;
    }
    return analyzeKeyLogHeatmap(result.lastRoundSequence, result.lastRoundKeyLog);
  }, [result]);
  const matchHeatmap = matchAnalysis?.top3Slowest ?? [];

  const runShareCardAction = async (cardParams: ShareCardParams) => {
    setCopyingCard(true);
    setShareModalOpen(true);
    try {
      const res = await copyShareCardOrText(cardParams);
      let blob = res.blob;
      if (!blob) {
        try {
          blob = await renderShareCardBlob(cardParams);
        } catch {
          blob = null;
        }
      }
      if (blob) {
        const nextUrl = URL.createObjectURL(blob);
        setSharePreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextUrl;
        });
      }
      setCardCopyMsg(res.message);
      showToast({ appearance: 'success', text: res.message });
    } finally {
      setCopyingCard(false);
    }
  };

  if (result.kind === 'solo') {
    const { data, challengeName, mode, dayKey, postNumber, viewer } = result;
    const isCountdownBlitz = Boolean(data.countdownSprint || data.scoreUnit === 'letters');
    const blitzLetters = Math.max(0, Math.round(data.lettersCount ?? data.reachedIndex));
    const blitzDisplay = `${blitzLetters} ${blitzLetters === 1 ? 'letter' : 'letters'}`;

    const buildSoloRichCardParams = (): ShareCardParams => {
      const avgMap: Record<string, number> = {};
      if (soloAnalysis) {
        for (const [k, st] of Object.entries(soloAnalysis.aggregatedByLetter)) {
          if (st.count > 0) avgMap[k] = Math.round(st.totalMs / st.count);
        }
      }
      return {
        variant: 'solo',
        username: data.profile?.username ?? viewer?.username ?? 'You',
        avatarUrl: data.profile?.avatarUrl ?? viewer?.avatarUrl ?? null,
        countryCode: data.profile?.countryCode ?? viewer?.countryCode,
        challengeName,
        timeMs: isCountdownBlitz ? null : data.timeMs,
        ...(isCountdownBlitz
          ? { scoreUnit: 'letters' as const, lettersCount: blitzLetters }
          : {}),
        accuracyPct: data.accuracyPct,
        rankToday: data.rank,
        totalPlayers: data.totalPlayers,
        streak: data.streak,
        ghostsBeaten: data.ghostsBeaten,
        ghostsTotal: data.ghostsTotal,
        letterAvgMs: Object.keys(avgMap).length > 0 ? avgMap : undefined,
        slowestKey: soloHeatmap[0] ? { letter: soloHeatmap[0].letter, ms: soloHeatmap[0].gapMs } : undefined,
        postNumber,
        theme,
      };
    };

    const soloImageSpec = {
      resultKey: `solo:${dayKey}:${challengeName}:${isCountdownBlitz ? blitzLetters : (data.timeMs ?? data.reachedIndex)}`,
      badge: challengeName,
      headline: isCountdownBlitz
        ? blitzDisplay
        : data.timeMs !== null
          ? formatMs(data.timeMs)
          : data.overLimit && data.rawTimeMs
            ? formatMs(data.rawTimeMs)
            : `${data.reachedIndex}/${data.totalLetters}`,
      subheadline: data.rank ? `#${data.rank} of ${data.totalPlayers} today` : `${data.accuracyPct}% accuracy`,
      stats: [
        {
          label: isCountdownBlitz ? 'Score' : 'Time',
          value: isCountdownBlitz
            ? blitzDisplay
            : data.timeMs !== null
              ? formatMs(data.timeMs)
              : data.overLimit && data.rawTimeMs
                ? `${formatMs(data.rawTimeMs)} (Over)`
                : 'DNF',
        },
        { label: 'Accuracy', value: `${data.accuracyPct}%` },
        ...(data.rank ? [{ label: 'Rank', value: `#${data.rank}` }] : []),
        ...(data.streak > 0 ? [{ label: 'Streak', value: `${data.streak}d` }] : []),
      ],
      shareText: `AtoZ Day ${postNumber} · ${challengeName}${
        isCountdownBlitz
          ? ` ${blitzDisplay}`
          : data.timeMs !== null
            ? ` ${formatMs(data.timeMs)}`
            : ''
      }${data.rank ? ` · #${data.rank}` : ''}`,
      postUrl: todayPostUrl,
      richCardParams: buildSoloRichCardParams(),
    };

    const handleCopyCard = async () => {
      await runShareCardAction(buildSoloRichCardParams());
    };

    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center p-3 sm:p-5">
        <div className={`glass-bezel w-full ${pbShake ? 'animate-pb-shake' : ''}`}>
          <div className="glass-chamber dot-matrix space-y-4 p-5 text-center sm:p-6">
            <div className="space-y-1">
              <div
                className={`inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider ${
                  data.passed ? 'text-win' : 'text-danger'
                }`}
              >
                {data.passed ? <Crown className="h-3.5 w-3.5 text-amber-500" /> : null}
                {result.leftEarly
                  ? 'Left Run Early'
                  : isCountdownBlitz
                    ? data.passed
                      ? '10s Blitz Complete'
                      : !data.accepted && data.reachedIndex > 0
                        ? 'Run Not Verified'
                        : 'No Letters Typed'
                    : mode === 'solo-daily'
                      ? data.passed
                        ? 'Passed Target'
                        : data.overLimit
                          ? 'Over Target Limit'
                          : 'Not Finished'
                      : data.completed
                        ? 'Sprint Complete'
                        : 'Incomplete'}
              </div>
              <h1 className="text-xl font-extrabold text-ink">{challengeName}</h1>
            </div>

            {activeBeatChallenge && (
              <div
                className={`rounded-2xl border p-3.5 text-center ${
                  data.completed && data.timeMs !== null && data.timeMs < activeBeatChallenge.timeMs
                    ? 'border-emerald-400/50 bg-emerald-500/12'
                    : 'border-amber-400/45 bg-amber-500/10'
                }`}
                data-testid="beat-challenge-outcome-banner"
              >
                <div className="font-mono text-sm font-black tracking-tight text-ink">
                  {result.leftEarly
                    ? `⚡ Left challenge vs ${activeBeatChallenge.name} (${formatMs(activeBeatChallenge.timeMs)})`
                    : data.completed && data.timeMs !== null && data.timeMs < activeBeatChallenge.timeMs
                      ? `🏆 You beat ${activeBeatChallenge.name} by ${formatMs(activeBeatChallenge.timeMs - data.timeMs)}!`
                      : data.completed && data.timeMs !== null && data.timeMs === activeBeatChallenge.timeMs
                        ? `⚡ Dead heat with ${activeBeatChallenge.name}!`
                        : `⚡ ${activeBeatChallenge.name} won (${formatMs(activeBeatChallenge.timeMs)})`}
                </div>
                <div className="mt-1 font-mono text-xs font-bold text-ink-2">
                  {result.leftEarly
                    ? `Reached ${data.reachedIndex} / ${data.totalLetters} — tap Play again below for another shot`
                    : data.timeMs !== null
                      ? `You: ${formatMs(data.timeMs)} vs ${activeBeatChallenge.name}: ${formatMs(activeBeatChallenge.timeMs)}`
                      : `Finish A–Z to beat ${activeBeatChallenge.name}'s ${formatMs(activeBeatChallenge.timeMs)}`}
                </div>
              </div>
            )}

            <div className="subtile space-y-1.5 rounded-2xl p-4">
              <div className="font-mono text-4xl font-extrabold tracking-tight text-ink">
                {isCountdownBlitz
                  ? blitzDisplay
                  : data.timeMs !== null
                    ? formatMs(data.timeMs)
                    : data.overLimit && data.rawTimeMs
                      ? formatMs(data.rawTimeMs)
                      : `${data.reachedIndex} / ${data.totalLetters}`}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-bold">
                {data.limitMs !== null && (
                  <span className="text-ink-2">
                    {isCountdownBlitz
                      ? `${formatLimitSeconds(data.limitMs)} blitz`
                      : `${formatLimitSeconds(data.limitMs)} limit`}
                  </span>
                )}
                <span className="text-ink-3">·</span>
                <span className="text-ink-2">{data.accuracyPct}% acc</span>
                {mode === 'solo-daily' && data.isOfficialFirstFinish && !data.unverified && (
                  <span className="rounded-full bg-win/15 px-2.5 py-0.5 text-win">
                    {isCountdownBlitz ? 'Official score locked in' : 'Official time locked in'}
                  </span>
                )}
                {mode === 'solo-daily' &&
                  data.improvedToday &&
                  !data.isOfficialFirstFinish &&
                  !data.unverified && (
                    <span className="rounded-full bg-win/15 px-2.5 py-0.5 text-win">
                      New best today!
                    </span>
                  )}
                {mode === 'solo-daily' && data.isPractice && (
                  <span className="rounded-full bg-black/8 px-2.5 py-0.5 text-ink-2 dark:bg-white/10">
                    {isCountdownBlitz && typeof data.officialBestCount === 'number'
                      ? `Best today stays ${data.officialBestCount} letters`
                      : typeof data.officialBestTimeMs === 'number'
                        ? `Best today stays ${formatMs(data.officialBestTimeMs)}`
                        : 'Practice'}
                  </span>
                )}
                {data.isNewPb && (
                  <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-accent">
                    New Personal Best!
                  </span>
                )}
              </div>

              {data.ghostsTotal > 0 && (
                <div className="pt-1 font-mono text-xs font-extrabold text-accent">
                  You beat {data.ghostsBeaten} of {data.ghostsTotal} ghosts
                </div>
              )}

              {data.unverified && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {!data.accepted && data.reason
                      ? data.reason
                      : 'Run flagged as unverified for anti-cheat review'}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 text-left">
              <div className="subtile rounded-xl px-3 py-2.5">
                <div className="text-[11px] font-bold uppercase text-ink-3">Rank &amp; Pace</div>
                <div className="mt-0.5 font-mono text-sm font-extrabold text-ink">
                  {data.rank !== null ? `#${data.rank} of ${data.totalPlayers}` : 'Unranked'}
                </div>
                {data.percentileFaster !== null && data.rank !== null && (
                  <div className="text-[11px] font-semibold text-ink-2">
                    Faster than {data.percentileFaster}% today
                  </div>
                )}
              </div>

              <div className="subtile rounded-xl px-3 py-2.5">
                <div className="text-[11px] font-bold uppercase text-ink-3">Daily Streak</div>
                <div className="mt-0.5 flex items-center gap-1 font-mono text-sm font-extrabold text-ink">
                  <Flame className="h-4 w-4 text-amber-500" />
                  {data.streak} {data.streak === 1 ? 'day' : 'days'}
                </div>
                <div className="text-[11px] font-semibold text-ink-2">
                  Best: {data.bestStreak}d
                </div>
              </div>
            </div>

            {/* 3 Slowest Letters Callouts */}
            {soloHeatmap.length > 0 && (
              <div className="subtile rounded-2xl p-3 text-left">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-3">
                  Slowest Keys
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {soloHeatmap.map((item) => (
                    <span
                      key={`${item.letter}-${item.index}`}
                      className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-1 font-mono text-xs font-bold text-ink"
                    >
                      <strong>{item.letter}</strong> cost {(item.gapMs / 1000).toFixed(2)}s
                    </span>
                  ))}
                </div>
              </div>
            )}

            <ChasingRankBanner
              rank={data.rank}
              timeMs={data.timeMs}
              scoreUnit={isCountdownBlitz ? 'letters' : 'ms'}
              lettersCount={isCountdownBlitz ? blitzLetters : null}
              rows={data.updatedBoard?.rows}
              onPlayAgain={onPlayAgain}
            />

            <ResultPlayBox
              onPlayAgain={onPlayAgain}
              onSecondaryAction={onOpenBoards}
              onBackHome={onBackHome}
            />

            <ResultShareBox
              spec={soloImageSpec}
              onPreviewCard={() => void handleCopyCard()}
              copyingCard={copyingCard}
              beatChallenge={
                data.completed && !isCountdownBlitz
                  ? buildBeatPayload({
                      name: viewer?.username ?? 'Player',
                      countryCode: viewer?.countryCode,
                      timeMs: data.timeMs,
                      modeLabel: challengeName,
                      sequence: result.sequence,
                      keyLog: result.keyLog,
                    })
                  : undefined
              }
              emojiGrid={buildResultEmojiPayload({
                sequence: result.sequence,
                keyLog: result.keyLog,
                header: `AtoZ 1v1 · Day ${result.postNumber} · ${result.challengeName}`,
                statsLine: `${
                  isCountdownBlitz
                    ? `⚡ ${blitzDisplay}`
                    : data.timeMs !== null
                      ? `⏱️ ${formatMs(data.timeMs)}`
                      : data.overLimit && data.rawTimeMs
                        ? `⏱️ ${formatMs(data.rawTimeMs)} (Over)`
                        : 'DNF'
                } · ${data.accuracyPct}% acc${data.rank !== null ? ` · #${data.rank}` : ''}`,
              })}
            />

            {cardCopyMsg && (
              <div className="rounded-xl bg-accent/12 px-3 py-2 text-xs font-semibold text-accent">
                {cardCopyMsg}
              </div>
            )}
          </div>
        </div>

        <ShareCardModal
          open={shareModalOpen}
          previewUrl={sharePreviewUrl}
          statusMessage={cardCopyMsg}
          copying={copyingCard}
          imageSpec={soloImageSpec}
          onCopyAgain={() => void handleCopyCard()}
          onClose={() => setShareModalOpen(false)}
        />
      </div>
    );
  }

  if (result.kind === 'dojo') {
    const tier = getTierInfo(result.botElo).tier.name;
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center p-3 sm:p-5">
        <div className="glass-bezel w-full">
          <div className="glass-chamber dot-matrix space-y-4 p-5 text-center sm:p-6">
            <div
              className={`inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider ${
                result.won ? 'text-win' : 'text-danger'
              }`}
            >
              {result.won && <Crown className="h-3.5 w-3.5 text-amber-500" />}
              {result.leftEarly
                ? 'Left Dojo Match Early'
                : result.won
                  ? 'Dojo Victory'
                  : 'Dojo Defeat'}{' '}
              · {result.playerScore}–{result.opponentScore}
            </div>
            <div className="flex items-center justify-center gap-2">
              <AvatarBadge username={result.botName} isBot size="sm" />
              <TierBadge tier={tier} size="xs" />
            </div>
            <div className="subtile grid grid-cols-2 gap-2 rounded-2xl p-3">
              <div>
                <div className="text-[11px] font-bold uppercase text-ink-3">Best Split</div>
                <div className="font-mono text-lg font-extrabold text-ink">
                  {result.bestSplitMs > 0 ? formatMs(result.bestSplitMs) : '--'}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase text-ink-3">Accuracy</div>
                <div className="font-mono text-lg font-extrabold text-ink">
                  {result.avgAccuracyPct}%
                </div>
              </div>
            </div>
            <ResultPlayBox
              onPlayAgain={onPlayAgain}
              onSecondaryAction={onOpenBoards}
              onBackHome={onBackHome}
            />
          </div>
        </div>
      </div>
    );
  }

  if (result.kind === 'cup') {
    const { response, viewer, postNumber, bestSplitMs, avgAccuracyPct } = result;
    const cm = response.match;
    const opp = cm.p1?.userId === viewer.userId ? cm.p2 : cm.p1;
    const myScore = cm.scores[viewer.userId] ?? 0;
    const oppScore = opp ? (cm.scores[opp.userId] ?? 0) : 0;

    const buildCupRichCardParams = (): ShareCardParams => ({
      variant: response.isChampion ? 'cup' : 'match',
      username: viewer.username,
      avatarUrl: viewer.avatarUrl,
      countryCode: viewer.countryCode,
      challengeName: response.isChampion
        ? 'Daily Cup Champion'
        : `${cm.roundLabel} · Daily Cup`,
      timeMs: bestSplitMs > 0 ? bestSplitMs : null,
      accuracyPct: avgAccuracyPct,
      streak: viewer.streak,
      cupWinsCount: response.isChampion ? (viewer.cupWins ?? 0) + 1 : viewer.cupWins,
      won: response.seriesWon ?? true,
      selfScore: myScore,
      oppScore,
      opponent:
        !response.isChampion && opp
          ? {
              username: opp.username,
              avatarUrl: opp.avatarUrl,
              countryCode: opp.countryCode,
              isBot: opp.isBot,
            }
          : undefined,
      postNumber,
      theme,
    });

    const cupImageSpec = {
      resultKey: `cup:${response.cup.dayKey}:${cm.matchId}:${myScore}-${oppScore}:${bestSplitMs}`,
      badge: response.isChampion ? '🏆 Daily Cup Champion' : `${cm.roundLabel} · Daily Cup`,
      headline: bestSplitMs > 0 ? formatMs(bestSplitMs) : `${myScore}–${oppScore}`,
      subheadline: response.isChampion
        ? `Champion · ${myScore}–${oppScore}`
        : `${myScore}–${oppScore}${opp ? ` vs ${opp.username}` : ''}`,
      stats: [
        { label: 'Best Split', value: bestSplitMs > 0 ? formatMs(bestSplitMs) : '--' },
        { label: 'Accuracy', value: `${avgAccuracyPct}%` },
        { label: 'Score', value: `${myScore}–${oppScore}` },
      ],
      shareText: `AtoZ Day ${postNumber} · ${
        response.isChampion ? '🏆 Daily Cup Champion' : `${cm.roundLabel} · Daily Cup`
      }${bestSplitMs > 0 ? ` (${formatMs(bestSplitMs)})` : ''}`,
      postUrl: todayPostUrl,
      richCardParams: buildCupRichCardParams(),
    };

    const handleShareCupCard = async () => {
      await runShareCardAction(buildCupRichCardParams());
    };
    const nextCupMatch = response.cup.viewerActiveMatch;
    const hasNextCupMatch = isCupMatchPlayableNow(nextCupMatch, viewer.userId);

    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center p-3 sm:p-5">
        <div className="glass-bezel w-full">
          <div className="glass-chamber dot-matrix space-y-4 p-5 text-center sm:p-6">
            <div className="space-y-1">
              <div
                className={`inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider ${
                  response.isChampion
                    ? 'text-amber-500'
                    : response.seriesWon === false || response.botTookCup
                      ? 'text-danger'
                      : 'text-win'
                }`}
              >
                {response.isChampion && <Crown className="h-4 w-4 text-amber-500" />}
                {response.isChampion
                  ? 'Daily Cup Champion!'
                  : response.seriesWon === false
                    ? hasNextCupMatch
                      ? `Match Lost (${myScore}–${oppScore})`
                      : cm.roundKind === 'final'
                        ? `Runner-up · #2 (${myScore}–${oppScore})`
                        : `Eliminated (${myScore}–${oppScore})`
                    : response.botTookCup
                      ? 'The bots took the Cup today'
                      : response.seriesWon === true
                        ? `Advanced! (${myScore}–${oppScore})`
                        : response.playedFirst
                          ? 'Ghost Set · Waiting on Opponent'
                          : `Finished (${myScore}–${oppScore})`}
              </div>
              <h1 className="text-xl font-extrabold text-ink">{cm.roundLabel}</h1>
              {opp && (
                <p className="text-xs font-semibold text-ink-2">
                  vs <strong className="text-ink">{opp.username}</strong> ({myScore}–{oppScore})
                </p>
              )}
              {response.isChampion && (
                <p className="text-xs font-bold text-amber-500">
                  +1 Cup Win &amp; 24h Champion Crown unlocked!
                </p>
              )}
              {response.seriesWon === false && hasNextCupMatch && (
                <p className="text-xs font-semibold text-ink-2">
                  {nextCupMatch?.roundKind === 'group-decider'
                    ? 'Dropped to the Group Decider — win next to reach Playoffs!'
                    : 'Dropped to the Lower Bracket — still alive in your group!'}
                </p>
              )}
              {response.botTookCup && (
                <p className="text-xs font-semibold text-ink-2">
                  The bots took the Cup today — no human Champion crowned.
                </p>
              )}
            </div>

            <div className="subtile grid grid-cols-2 gap-2 rounded-2xl p-3">
              <div>
                <div className="text-[11px] font-bold uppercase text-ink-3">Best Split</div>
                <div className="font-mono text-lg font-extrabold text-ink">
                  {bestSplitMs > 0 ? formatMs(bestSplitMs) : '--'}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase text-ink-3">Accuracy</div>
                <div className="font-mono text-lg font-extrabold text-ink">
                  {avgAccuracyPct}%
                </div>
              </div>
            </div>

            {cm.rounds.length > 0 && (
              <div className="subtile space-y-1.5 rounded-2xl p-3 text-left">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-3">
                  Rounds
                </div>
                {cm.rounds.map((r, i) => {
                  const s = r.p1.userId === viewer.userId ? r.p1 : r.p2;
                  const o = r.p1.userId === viewer.userId ? r.p2 : r.p1;
                  const rWon = r.winnerUserId === viewer.userId;
                  return (
                    <div
                      key={`${r.roundNumber}-${i}`}
                      className="flex items-center justify-between font-mono text-xs"
                    >
                      <span className="font-bold text-ink-2">R{r.roundNumber}</span>
                      <span>
                        <strong className={rWon ? 'text-win' : 'text-ink'}>
                          {s.timeMs ? formatMs(s.timeMs) : s.completed ? '--' : 'DNF'}
                        </strong>{' '}
                        <span className="text-ink-3">vs</span>{' '}
                        <span className="text-ink-2">
                          {o.timeMs ? formatMs(o.timeMs) : o.completed ? '--' : 'DNF'}
                        </span>
                      </span>
                      <span
                        className={`font-bold ${
                          rWon ? 'text-win' : r.winnerUserId === null ? 'text-ink-3' : 'text-danger'
                        }`}
                      >
                        {rWon ? 'WON' : r.winnerUserId === null ? 'TIED' : 'LOST'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {isCupMatchPlayableNow(response.cup.viewerActiveMatch, viewer.userId) ? (
              <ResultPlayBox
                onPlayAgain={onPlayAgain}
                playLabel={
                  response.cup.viewerActiveMatch!.roundKind === 'final'
                    ? 'Play Grand Final'
                    : response.cup.viewerActiveMatch!.roundKind === 'semis'
                      ? 'Play Semifinal'
                      : response.cup.viewerActiveMatch!.roundKind === 'quarters'
                        ? 'Play Quarterfinal'
                        : response.cup.viewerActiveMatch!.roundKind === 'group-winners'
                          ? "Play Winners'"
                          : response.cup.viewerActiveMatch!.roundKind === 'group-elim'
                            ? 'Play Elimination'
                            : response.cup.viewerActiveMatch!.roundKind === 'group-decider'
                              ? 'Play Decider'
                              : 'Next Cup Match'
                }
                playIcon={<ArrowRight className="h-4 w-4 shrink-0" />}
                onSecondaryAction={onOpenBoards}
                secondaryLabel="Boards"
                onBackHome={onBackHome}
              />
            ) : (
              <ResultPlayBox
                onSecondaryAction={onOpenBoards}
                secondaryLabel="Boards"
                onBackHome={onBackHome}
              />
            )}

            <ResultShareBox
              spec={cupImageSpec}
              onPreviewCard={() => void handleShareCupCard()}
              previewLabel={
                response.isChampion
                  ? 'Preview Champion Card (1080×1350)'
                  : 'Preview Result Card (1080×1350)'
              }
              copyingCard={copyingCard}
              emojiGrid={buildResultEmojiPayload({
                sequence: result.lastRoundSequence,
                keyLog: result.lastRoundKeyLog,
                header: `AtoZ Day ${postNumber} · ${
                  response.isChampion ? '🏆 Daily Cup Champion' : `${cm.roundLabel} · Daily Cup`
                }`,
                statsLine: `${bestSplitMs > 0 ? formatMs(bestSplitMs) : '--'} · ${avgAccuracyPct}% acc · ${myScore}–${oppScore}`,
              })}
              beatChallenge={
                bestSplitMs > 0
                  ? buildBeatPayload({
                      name: viewer.username,
                      countryCode: viewer.countryCode,
                      timeMs: bestSplitMs,
                      modeLabel: `${cm.roundLabel} · Daily Cup`,
                      sequence: result.lastRoundSequence,
                      keyLog: result.lastRoundKeyLog,
                    })
                  : undefined
              }
            />
          </div>
        </div>

        <ShareCardModal
          open={shareModalOpen}
          previewUrl={sharePreviewUrl}
          statusMessage={cardCopyMsg}
          copying={copyingCard}
          imageSpec={cupImageSpec}
          onCopyAgain={() => void handleShareCupCard()}
          onClose={() => setShareModalOpen(false)}
        />
      </div>
    );
  }

  if (result.kind === 'twist') {
    const { data, dayKey, postNumber, viewer } = result;
    const bossLine = data.beatBoss ? data.boss.playerWinLine : data.boss.playerLoseLine;
    const challengeLabel = `${data.twist.name} Twist`;
    const activeProfile = viewer ?? data.profile;

    const buildTwistRichCardParams = (): ShareCardParams => ({
      variant: 'twist',
      username: activeProfile.username,
      avatarUrl: activeProfile.avatarUrl,
      countryCode: activeProfile.countryCode,
      challengeName: challengeLabel,
      timeMs: data.timeMs,
      accuracyPct: data.accuracyPct,
      rankToday: data.rank,
      totalPlayers: data.totalPlayers,
      streak: data.twistStreak,
      bossName: data.boss.name,
      beatBoss: data.beatBoss,
      postNumber,
      theme,
    });

    const twistImageSpec = {
      resultKey: `twist:${dayKey}:${data.twist.id}:${data.timeMs ?? data.reachedIndex}`,
      badge: `🌀 ${challengeLabel}`,
      headline: data.deadAtLetter
        ? `DEAD at ${data.deadAtLetter}`
        : data.completed && data.timeMs !== null
          ? formatMs(data.timeMs)
          : 'TIME UP',
      subheadline: data.beatBoss
        ? `Beat ${data.boss.name}`
        : data.rank !== null
          ? `#${data.rank} of ${data.totalPlayers} today`
          : `${data.accuracyPct}% accuracy`,
      stats: [
        {
          label: 'Time',
          value: data.completed && data.timeMs !== null ? formatMs(data.timeMs) : 'DNF',
        },
        { label: 'Accuracy', value: `${data.accuracyPct}%` },
        ...(data.rank !== null ? [{ label: 'Rank', value: `#${data.rank}` }] : []),
        { label: 'Boss', value: data.beatBoss ? 'Defeated' : data.boss.name },
      ],
      shareText: `AtoZ Day ${postNumber} · ${challengeLabel}${
        data.completed && data.timeMs !== null ? ` ${formatMs(data.timeMs)}` : ''
      }${data.beatBoss ? ` · Beat ${data.boss.name}` : ''}`,
      postUrl: todayPostUrl,
      richCardParams: buildTwistRichCardParams(),
    };

    const handleShareTwistCard = async () => {
      await runShareCardAction(buildTwistRichCardParams());
    };

    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center p-3 sm:p-5">
        <div className="glass-bezel w-full">
          <div className="glass-chamber dot-matrix space-y-4 p-5 text-center sm:p-6">
            <div className="space-y-1">
              <div className="font-mono text-xs font-extrabold uppercase tracking-wider text-accent">
                🌀 {challengeLabel}
                {data.isPractice ? ' · Practice' : ''}
              </div>

              <div
                className={`font-mono text-4xl font-extrabold tracking-tight ${
                  data.deadAtLetter
                    ? 'text-danger'
                    : data.passed && data.completed
                      ? 'text-ink'
                      : 'text-danger'
                }`}
                data-testid="twist-result-headline"
              >
                {result.leftEarly
                  ? 'LEFT EARLY'
                  : data.deadAtLetter
                    ? `DEAD at ${data.deadAtLetter}`
                    : data.completed && data.timeMs !== null
                      ? formatMs(data.timeMs)
                      : data.completed && data.rawTimeMs !== null && data.rawTimeMs !== undefined
                        ? formatMs(data.rawTimeMs)
                        : 'TIME UP'}
              </div>

              <div className="text-xs font-semibold text-ink-2">
                {result.leftEarly
                  ? `Left early at ${data.reachedIndex} / ${data.totalLetters} letters`
                  : data.deadAtLetter
                    ? `Reached ${data.reachedIndex} / ${data.totalLetters} letters before missing ${data.deadAtLetter}`
                    : data.overLimit
                      ? `Over ${formatLimitSeconds(data.limitMs)} limit · ${data.accuracyPct}% accuracy`
                      : data.completed
                        ? `${data.accuracyPct}% accuracy · ${formatLimitSeconds(data.limitMs)} limit`
                        : `${data.reachedIndex} / ${data.totalLetters} letters reached`}
              </div>

              {data.unverified && !result.leftEarly && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {!data.accepted && data.reason
                      ? data.reason
                      : 'Run flagged as unverified for anti-cheat review'}
                  </span>
                </div>
              )}
            </div>

            {/* Boss Duel Outcome */}
            <div
              className={`rounded-2xl border p-3.5 text-left ${
                data.beatBoss
                  ? 'border-win/40 bg-win/10'
                  : 'border-rose-400/35 bg-rose-500/8'
              }`}
              data-testid="twist-boss-outcome"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-extrabold uppercase tracking-wider text-ink">
                  Boss: {data.boss.name}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-extrabold ${
                    data.beatBoss ? 'bg-win text-white' : 'bg-rose-500/20 text-danger'
                  }`}
                >
                  {data.beatBoss ? 'BOSS BEATEN 🏆' : `Target ${formatMs(data.bossTargetMs)}`}
                </span>
              </div>
              <p className="mt-1.5 text-xs italic text-ink-2">“{bossLine}”</p>
              {data.beatBoss && data.isPractice && (
                <p className="mt-1 text-[11px] font-semibold text-win">
                  Practice win · Official rank &amp; Boss Badge unlock without Key Guide in Daily Twist.
                </p>
              )}
            </div>

            {/* Independent Twist Rank & Streak */}
            <div className="grid grid-cols-2 gap-2 text-left">
              <div className="subtile rounded-xl px-3 py-2.5">
                <div className="text-[11px] font-bold uppercase text-ink-3">Twist Rank</div>
                <div className="mt-0.5 font-mono text-sm font-extrabold text-ink">
                  {data.rank !== null ? `#${data.rank} of ${data.totalPlayers}` : 'Unranked'}
                </div>
                {data.beatenByCount >= 5 && (
                  <div className="text-[11px] font-semibold text-ink-2">
                    Boss beaten by {data.beatenByCount}
                  </div>
                )}
              </div>

              <div className="subtile rounded-xl px-3 py-2.5">
                <div className="text-[11px] font-bold uppercase text-ink-3">Twist Streak</div>
                <div className="mt-0.5 flex items-center gap-1 font-mono text-sm font-extrabold text-ink">
                  <Flame className="h-4 w-4 text-amber-500" />
                  {data.twistStreak}d
                </div>
                <div className="text-[11px] font-semibold text-ink-2">
                  Best: {data.bestTwistStreak}d
                </div>
              </div>
            </div>

            <ChasingRankBanner
              rank={data.rank}
              timeMs={data.timeMs}
              rows={
                !data.beatBoss && data.timeMs !== null && data.bossTargetMs > 0 && data.timeMs > data.bossTargetMs
                  ? [{ rank: (data.rank ?? 2) - 1, username: result.twistSession.boss.name, score: data.bossTargetMs }]
                  : undefined
              }
              onPlayAgain={onPlayAgain}
            />

            <ResultPlayBox
              onPlayAgain={onPlayAgain}
              onSecondaryAction={onOpenBoards}
              onBackHome={onBackHome}
            />

            <ResultShareBox
              spec={twistImageSpec}
              onPreviewCard={() => void handleShareTwistCard()}
              copyingCard={copyingCard}
              beatChallenge={
                data.completed
                  ? buildBeatPayload({
                      name: activeProfile.username,
                      countryCode: activeProfile.countryCode,
                      timeMs: data.timeMs,
                      modeLabel: result.twistSession.twist.name,
                      sequence: result.sequence,
                      keyLog: result.keyLog,
                    })
                  : undefined
              }
              emojiGrid={buildResultEmojiPayload({
                sequence: result.sequence,
                keyLog: result.keyLog,
                header: `AtoZ 1v1 · Day ${result.postNumber} · ${result.twistSession.twist.name}`,
                statsLine: `${data.timeMs !== null ? `⏱️ ${formatMs(data.timeMs)}` : 'DNF'} · ${data.accuracyPct}% acc${data.beatBoss ? ' · 👑 Boss Defeated' : ''}`,
              })}
            />
          </div>
        </div>

        <ShareCardModal
          open={shareModalOpen}
          previewUrl={sharePreviewUrl}
          statusMessage={cardCopyMsg}
          copying={copyingCard}
          imageSpec={twistImageSpec}
          onCopyAgain={() => void handleShareTwistCard()}
          onClose={() => setShareModalOpen(false)}
        />
      </div>
    );
  }

  if (result.kind === 'troll') {
    const { data, trollSession, dayKey, postNumber, viewer } = result;
    const activeProfile = viewer ?? data.profile;
    const trollImageSpec = {
      resultKey: `troll:${dayKey}:${trollSession.chaosVariant?.id ?? 'classic'}:${data.timeMs ?? data.reachedIndex}:${data.beatGremlin ? 1 : 0}`,
      badge: `👹 Daily Troll · ${trollSession.chaosVariant?.badge ?? 'The Gremlin'}`,
      headline: data.completed && data.timeMs !== null ? formatMs(data.timeMs) : 'TIME UP',
      subheadline: data.beatGremlin
        ? `Gremlin Slayer · Survived ${trollSession.pranks.length} pranks`
        : `Target ${formatMs(data.gremlinTargetMs)} · ${data.accuracyPct}% accuracy`,
      stats: [
        {
          label: 'Time',
          value: data.completed && data.timeMs !== null ? formatMs(data.timeMs) : 'DNF',
        },
        { label: 'Accuracy', value: `${data.accuracyPct}%` },
        ...(data.rank !== null ? [{ label: 'Rank', value: `#${data.rank}` }] : []),
        { label: 'Gremlin', value: data.beatGremlin ? 'Slain' : 'Won' },
      ],
      shareText: `AtoZ Day ${postNumber} · Daily Troll${
        data.completed && data.timeMs !== null ? ` ${formatMs(data.timeMs)}` : ''
      }${data.beatGremlin ? ' · GREMLIN SLAYER 👹' : ''}`,
      postUrl: todayPostUrl,
      richCardParams: {
        variant: 'twist' as const,
        username: activeProfile.username,
        avatarUrl: activeProfile.avatarUrl,
        countryCode: activeProfile.countryCode,
        challengeName: 'Daily Troll · The Gremlin',
        timeMs: data.timeMs,
        accuracyPct: data.accuracyPct,
        rankToday: data.rank,
        totalPlayers: data.totalPlayers,
        streak: data.trollStreak,
        bossName: 'The Gremlin',
        beatBoss: data.beatGremlin,
        postNumber,
        theme,
      },
    };

    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center p-3 sm:p-5">
        <div className="glass-bezel w-full">
          <div className="glass-chamber dot-matrix space-y-4 p-5 text-center sm:p-6">
            <div className="space-y-1">
              <div className="font-mono text-xs font-extrabold uppercase tracking-wider text-lime-600 dark:text-lime-300">
                {trollSession.chaosVariant?.badge ?? '👹 Daily Troll'} · The Gremlin
                {data.isPractice ? ' · Practice' : ''}
              </div>

              <div
                className={`font-mono text-4xl font-extrabold tracking-tight ${
                  data.passed && data.completed ? 'text-ink' : 'text-danger'
                }`}
                data-testid="troll-result-headline"
              >
                {result.leftEarly
                  ? 'LEFT EARLY'
                  : data.completed && data.timeMs !== null
                    ? formatMs(data.timeMs)
                    : data.completed && data.rawTimeMs !== null && data.rawTimeMs !== undefined
                      ? formatMs(data.rawTimeMs)
                      : 'TIME UP'}
              </div>

              <div className="text-xs font-semibold text-ink-2">
                {result.leftEarly
                  ? `Left early at ${data.reachedIndex} / ${data.totalLetters} letters`
                  : data.overLimit
                    ? `Over ${formatLimitSeconds(data.limitMs)} limit · ${data.accuracyPct}% accuracy`
                    : data.completed
                      ? `${data.accuracyPct}% accuracy${
                          data.penaltyMs > 0
                            ? ` · includes +${(data.penaltyMs / 1000).toFixed(1)}s Fake GO penalty`
                            : ''
                        }`
                      : `${data.reachedIndex} / ${data.totalLetters} letters reached`}
              </div>

              {data.unverified && !result.leftEarly && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {!data.accepted && data.reason
                      ? data.reason
                      : 'Run flagged as unverified for anti-cheat review'}
                  </span>
                </div>
              )}
            </div>

            <div
              className={`rounded-2xl border p-3.5 text-left ${
                data.beatGremlin
                  ? 'border-win/40 bg-win/10'
                  : 'border-rose-400/35 bg-rose-500/8'
              }`}
              data-testid="troll-gremlin-outcome"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-extrabold uppercase tracking-wider text-ink">
                  The Gremlin
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-extrabold ${
                    data.beatGremlin ? 'bg-win text-white' : 'bg-rose-500/20 text-danger'
                  }`}
                >
                  {data.beatGremlin ? 'GREMLIN SLAYER 👹' : `Target ${formatMs(data.gremlinTargetMs)}`}
                </span>
              </div>
              <p className="mt-1.5 text-xs italic text-ink-2">“{data.gremlinLine}”</p>
              {data.beatGremlin && data.isPractice && (
                <p className="mt-1 text-[11px] font-semibold text-win">
                  Practice win · Official rank &amp; badge unlock in today&apos;s main Daily Troll.
                </p>
              )}
            </div>

            {/* Post-run "You survived" prank recap */}
            <div className="subtile space-y-1.5 rounded-2xl p-3 text-left" data-testid="troll-survived-recap">
              <div className="font-mono text-[10px] font-extrabold uppercase tracking-wider text-lime-600 dark:text-lime-300">
                {data.completed
                  ? `You survived ${trollSession.pranks.length} pranks`
                  : `Pranks faced (${(data.pranksSurvived ?? []).length}/${trollSession.pranks.length})`}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {trollSession.pranks.map((p) => {
                  const survived =
                    data.completed || (data.pranksSurvived ?? []).includes(p.label);
                  return (
                    <span
                      key={p.kind}
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                        survived
                          ? 'bg-lime-500/15 text-lime-700 dark:text-lime-300'
                          : 'bg-black/5 text-ink-3 dark:bg-white/8'
                      }`}
                    >
                      {survived ? '✓ ' : ''}
                      {p.label} ({p.triggerLetter})
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-left">
              <div className="subtile rounded-xl px-3 py-2.5">
                <div className="text-[11px] font-bold uppercase text-ink-3">Troll Rank</div>
                <div className="mt-0.5 font-mono text-sm font-extrabold text-ink">
                  {data.rank !== null ? `#${data.rank} of ${data.totalPlayers}` : 'Unranked'}
                </div>
              </div>

              <div className="subtile rounded-xl px-3 py-2.5">
                <div className="text-[11px] font-bold uppercase text-ink-3">Troll Streak</div>
                <div className="mt-0.5 flex items-center gap-1 font-mono text-sm font-extrabold text-ink">
                  <Flame className="h-4 w-4 text-amber-500" />
                  {data.trollStreak}d
                </div>
                <div className="text-[11px] font-semibold text-ink-2">
                  Best: {data.bestTrollStreak}d
                </div>
              </div>
            </div>

            <ChasingRankBanner
              rank={data.rank}
              timeMs={data.timeMs}
              rows={
                !data.beatGremlin && data.timeMs !== null && data.gremlinTargetMs > 0 && data.timeMs > data.gremlinTargetMs
                  ? [{ rank: (data.rank ?? 2) - 1, username: 'The Gremlin', score: data.gremlinTargetMs }]
                  : undefined
              }
              onPlayAgain={onPlayAgain}
            />

            <ResultPlayBox
              onPlayAgain={onPlayAgain}
              onSecondaryAction={onOpenBoards}
              onBackHome={onBackHome}
            />

            <ResultShareBox
              spec={trollImageSpec}
              onPreviewCard={() => void runShareCardAction(trollImageSpec.richCardParams)}
              copyingCard={copyingCard}
              beatChallenge={
                data.completed
                  ? buildBeatPayload({
                      name: activeProfile.username,
                      countryCode: activeProfile.countryCode,
                      timeMs: data.timeMs,
                      modeLabel: 'Daily Troll',
                      sequence: result.sequence,
                      keyLog: result.keyLog,
                    })
                  : undefined
              }
              emojiGrid={buildResultEmojiPayload({
                sequence: result.sequence,
                keyLog: result.keyLog,
                header: `AtoZ 1v1 · Day ${result.postNumber} · Daily Troll`,
                statsLine: `${data.timeMs !== null ? `⏱️ ${formatMs(data.timeMs)}` : 'DNF'} · ${data.accuracyPct}% acc${data.beatGremlin ? ' · 😈 Gremlin Beaten' : ''}`,
              })}
            />
          </div>
        </div>

        <ShareCardModal
          open={shareModalOpen}
          previewUrl={sharePreviewUrl}
          statusMessage={cardCopyMsg}
          copying={copyingCard}
          imageSpec={trollImageSpec}
          onCopyAgain={() => void runShareCardAction(trollImageSpec.richCardParams)}
          onClose={() => setShareModalOpen(false)}
        />
      </div>
    );
  }

  if (result.kind === 'custom-challenge') {
    const { data, customSession } = result;
    const challengeView = data.view;
    const hostTime = customSession.hostTimeMs ?? challengeView?.challenge.hostTimeMs ?? null;
    const beatHostFasterMs =
      !data.isHostSetup &&
      !data.isHostReplay &&
      data.beatHost &&
      data.timeMs !== null &&
      hostTime !== null &&
      hostTime > data.timeMs
        ? hostTime - data.timeMs
        : null;
    const beatHostFasterLabel =
      beatHostFasterMs !== null ? formatChallengeGapSeconds(beatHostFasterMs) : null;
    const beatHostLine = beatHostFasterLabel
      ? `I beat ${customSession.hostUsername}'s challenge by ${beatHostFasterLabel}`
      : null;
    const proposedGhost = data.proposedHostGhost;
    const showBestDraftAlt = Boolean(
      data.isDraftSetup &&
        sessionBestDraftGhost &&
        (!proposedGhost || sessionBestDraftGhost.timeMs < proposedGhost.timeMs)
    );

    const customImageSpec = {
      resultKey: `custom-result:${customSession.challengeId}:${data.timeMs ?? 'dnf'}:${data.beatHost ? 1 : 0}:${data.hostReclaimedCrown ? 1 : 0}`,
      badge: beatHostLine
        ? `👑 BEAT THE HOST · ${customSession.ruleLabel}`
        : data.hostReclaimedCrown
          ? `👑 CROWN RECLAIMED · ${customSession.ruleLabel}`
          : `⚔️ ${customSession.ruleLabel} · Custom Challenge`,
      headline: data.deadAtLetter
        ? `DEAD at ${data.deadAtLetter}`
        : data.completed && data.timeMs !== null
          ? formatMs(data.timeMs)
          : 'TIME UP',
      subheadline: data.isHostSetup
        ? data.passed
          ? `Base time preview by ${customSession.hostUsername}`
          : 'Attempt incomplete'
        : data.isHostReplay
          ? data.hostReclaimedCrown
            ? 'Host took the crown back!'
            : challengeView?.challenge.hostTimeMs !== null &&
                challengeView?.challenge.hostTimeMs !== undefined
              ? `Your best target: ${formatMs(challengeView.challenge.hostTimeMs)}`
              : 'Challenge replay'
          : beatHostLine
            ? beatHostLine
            : data.beatHost
              ? `Beat ${customSession.hostUsername}`
              : `Target: ${hostTime !== null ? formatMs(hostTime) : '—'}`,
      stats: [
        {
          label: beatHostLine ? 'Your Time' : 'Run',
          value: data.completed && data.timeMs !== null ? formatMs(data.timeMs) : 'DNF',
        },
        ...(hostTime !== null
          ? [{ label: beatHostLine ? 'Host' : 'Target', value: formatMs(hostTime) }]
          : []),
        ...(beatHostFasterLabel
          ? [{ label: 'Faster By', value: beatHostFasterLabel }]
          : [{ label: 'Mode', value: customSession.mode === 'live' ? 'Live' : 'Ghost' }]),
      ],
      shareText: beatHostLine && data.timeMs !== null && hostTime !== null
        ? `${beatHostLine} (${formatMs(data.timeMs)} vs ${formatMs(hostTime)}) on AtoZ 1v1!`
        : `AtoZ 1v1 · ${customSession.ruleLabel} Custom Challenge${
            data.completed && data.timeMs !== null ? ` · ${formatMs(data.timeMs)}` : ''
          }`,
      postUrl: challengeView?.challenge.postUrl ?? todayPostUrl,
    };
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center p-3 sm:p-5">
        <div className="glass-bezel w-full">
          <div className="glass-chamber dot-matrix space-y-4 p-5 text-center sm:p-6">
            {!data.isHostSetup && !data.isHostReplay && data.beatHost && data.timeMs !== null && hostTime !== null && (
              <div
                className="space-y-1.5 rounded-2xl border border-amber-400/50 bg-gradient-to-b from-amber-500/20 to-amber-500/8 px-3 py-3.5 shadow-sm"
                data-testid="beat-host-banner"
              >
                <div className="flex justify-center">
                  <span className="animate-crown-pop inline-flex h-11 w-11 items-center justify-center rounded-full bg-amber-500/20 ring-2 ring-amber-400/50">
                    <Crown className="h-6 w-6 text-amber-500" aria-hidden="true" />
                  </span>
                </div>
                <div className="font-mono text-base font-black tracking-tight text-amber-700 dark:text-amber-300">
                  YOU BEAT THE HOST
                </div>
                <div
                  className="font-mono text-xs font-extrabold text-ink"
                  data-testid="beat-host-comparison"
                >
                  {formatMs(data.timeMs)} vs {formatMs(hostTime)}
                  {beatHostFasterLabel ? ` · ${beatHostFasterLabel} faster` : ''}
                </div>
                {data.tookLead && (
                  <div className="inline-flex rounded-full bg-win/15 px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-win">
                    NEW #1 LEADER
                  </div>
                )}
              </div>
            )}

            {data.isHostReplay && data.hostReclaimedCrown && (
              <div
                className="space-y-1.5 rounded-2xl border border-amber-400/50 bg-gradient-to-b from-amber-500/20 to-amber-500/8 px-3 py-3 shadow-sm"
                data-testid="host-reclaimed-crown-banner"
              >
                <div className="flex justify-center">
                  <span className="animate-crown-pop inline-flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/20 ring-2 ring-amber-400/50">
                    <Crown className="h-5 w-5 text-amber-500" aria-hidden="true" />
                  </span>
                </div>
                <div className="font-mono text-sm font-black tracking-tight text-amber-700 dark:text-amber-300">
                  Host took the crown back
                </div>
                <div className="font-mono text-xs font-bold text-ink-2">
                  You reclaimed #1 in Standings!
                </div>
              </div>
            )}

            <div className="space-y-1">
              <div className="font-mono text-xs font-extrabold uppercase tracking-wider text-accent">
                ⚔️ {customSession.ruleLabel} ·{' '}
                {data.isDraftSetup ? 'Draft Base Time' : 'Custom Challenge'}
              </div>
              <div
                className={`font-mono text-4xl font-extrabold tracking-tight ${
                  data.passed ? 'text-ink' : 'text-danger'
                }`}
              >
                {result.leftEarly
                  ? 'LEFT EARLY'
                  : data.deadAtLetter
                    ? `DEAD at ${data.deadAtLetter}`
                    : data.completed && data.timeMs !== null
                      ? formatMs(data.timeMs)
                      : data.completed && data.rawTimeMs !== null && data.rawTimeMs !== undefined
                        ? formatMs(data.rawTimeMs)
                        : 'TIME UP'}
              </div>
              <div className="text-xs font-semibold text-ink-2">
                {result.leftEarly
                  ? `Left early at ${data.reachedIndex} / ${data.totalLetters} letters — tap Play again to retry`
                  : data.overLimit
                    ? `Over ${formatLimitSeconds(customSession.limitMs)} limit · ${data.accuracyPct}% acc`
                    : data.isDraftSetup
                      ? data.passed && data.timeMs !== null
                        ? `Base time preview (${data.accuracyPct}% acc · 0 quota used yet). Satisfied with this run, or try for faster?`
                        : `Finish within ${formatLimitSeconds(customSession.limitMs)} to set your base ghost, or go back to Create Challenge.`
                      : data.isHostSetup
                        ? data.passed
                          ? 'Preview run complete — lock this time as your challenge ghost below, or play again to go faster.'
                          : 'Finish within the time limit to set your challenge ghost.'
                        : data.isHostReplay
                          ? data.hostReclaimedCrown
                            ? `New host best locked at ${data.timeMs !== null ? formatMs(data.timeMs) : '—'}`
                            : challengeView?.hostBeatenByUsername &&
                                challengeView.hostBeatenByTimeMs !== null
                              ? `Leader to beat: ${challengeView.hostBeatenByUsername} (${formatMs(challengeView.hostBeatenByTimeMs)})`
                              : 'Your best host time stays #1.'
                          : data.beatHost
                            ? `${formatMs(data.timeMs ?? 0)} vs ${
                                hostTime !== null ? formatMs(hostTime) : '—'
                              }${beatHostFasterLabel ? ` · ${beatHostFasterLabel} faster!` : ''}`
                            : data.passed &&
                                data.timeMs !== null &&
                                hostTime !== null &&
                                data.timeMs === hostTime
                              ? `Tied ${customSession.hostUsername} (${formatMs(hostTime)}) — 1ms faster steals it!`
                              : `Target to beat: ${hostTime !== null ? formatMs(hostTime) : '—'}`}
              </div>
              {data.unverified && !result.leftEarly && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {!data.accepted && data.reason
                      ? data.reason
                      : 'Run flagged as unverified for anti-cheat review'}
                  </span>
                </div>
              )}
            </div>

            {data.isDraftSetup && (
              <div className="space-y-2">
                {data.passed && proposedGhost && onConfirmDraftGhost && (
                  <button
                    type="button"
                    onClick={() => onConfirmDraftGhost(proposedGhost)}
                    className="btn btn-primary btn-lg w-full"
                    data-testid="confirm-draft-ghost-btn"
                  >
                    <Check className="h-4 w-4" />
                    Use {formatMs(proposedGhost.timeMs)} as Base Ghost &amp; Continue
                  </button>
                )}
                {showBestDraftAlt && sessionBestDraftGhost && onConfirmDraftGhost && (
                  <button
                    type="button"
                    onClick={() => onConfirmDraftGhost(sessionBestDraftGhost)}
                    className="btn btn-secondary w-full text-xs"
                    data-testid="use-best-draft-ghost-btn"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-accent" />
                    Use Faster Session Best ({formatMs(sessionBestDraftGhost.timeMs)})
                  </button>
                )}
              </div>
            )}

            {!data.isDraftSetup &&
              data.isHostSetup &&
              data.passed &&
              proposedGhost &&
              onConfirmExistingHostGhost && (
                <button
                  type="button"
                  disabled={lockingHostGhost}
                  onClick={() => {
                    setLockingHostGhost(true);
                    void Promise.resolve(
                      onConfirmExistingHostGhost(customSession.challengeId, proposedGhost)
                    ).finally(() => setLockingHostGhost(false));
                  }}
                  className="btn btn-primary btn-lg w-full"
                  data-testid="confirm-existing-host-ghost-btn"
                >
                  <Check className="h-4 w-4" />
                  {lockingHostGhost
                    ? 'Opening Challenge...'
                    : `Lock ${formatMs(proposedGhost.timeMs)} Ghost & Open Challenge`}
                </button>
              )}

            <ResultPlayBox
              onPlayAgain={onPlayAgain}
              playLabel={
                data.isHostSetup && data.passed ? 'Play again (faster)' : 'Play again'
              }
              onSecondaryAction={
                data.isDraftSetup
                  ? onBackToDraftForm
                  : onOpenCustomChallenge && challengeView
                    ? () => onOpenCustomChallenge(challengeView)
                    : undefined
              }
              secondaryLabel={
                data.isDraftSetup
                  ? 'Back to Form'
                  : data.isHostSetup && data.passed
                    ? 'Open Challenge'
                    : 'Standings'
              }
              onBackHome={onBackHome}
            />

            {!data.isDraftSetup && challengeView && <ResultShareBox spec={customImageSpec} />}
          </div>
        </div>
      </div>
    );
  }

  if (result.kind === 'friend-ghost') {
    const canConfirmSaveFriendGhost =
      result.mode === 'record' &&
      !result.leftEarly &&
      result.completed &&
      result.timeMs !== null &&
      Array.isArray(result.keyLog) &&
      friendGhostSavedMs === null;
    const friendGhostImageSpec = {
      resultKey: `friend-ghost:${result.code}:${result.mode}:${result.timeMs ?? 'dnf'}`,
      badge:
        result.mode === 'record'
          ? friendGhostSavedMs !== null
            ? '🤝 Friend Ghost Saved'
            : '🤝 Friend Ghost Preview'
          : `🤝 Ghost 1v1 vs ${result.friendName}`,
      headline: result.completed && result.timeMs !== null ? formatMs(result.timeMs) : 'TIME UP',
      subheadline:
        result.mode === 'record'
          ? `Room ${result.code}`
          : result.won
            ? `Beat ${result.friendName}`
            : `vs ${result.friendName}`,
      stats: [
        {
          label: 'Your Time',
          value: result.completed && result.timeMs !== null ? formatMs(result.timeMs) : 'DNF',
        },
        { label: 'Accuracy', value: `${result.accuracyPct}%` },
        ...(result.friendGhost
          ? [{ label: 'Ghost', value: formatMs(result.friendGhost.totalMs) }]
          : []),
      ],
      shareText: `AtoZ 1v1 · Friend Ghost Room ${result.code}${
        result.completed && result.timeMs !== null ? ` · ${formatMs(result.timeMs)}` : ''
      }`,
      postUrl: todayPostUrl,
    };
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center p-3 sm:p-5">
        <div className="glass-bezel w-full">
          <div className="glass-chamber dot-matrix space-y-4 p-5 text-center sm:p-6">
            <div className="space-y-1">
              <div className="font-mono text-xs font-extrabold uppercase tracking-wider text-accent">
                🤝{' '}
                {result.mode === 'record'
                  ? friendGhostSavedMs !== null
                    ? 'Friend Ghost Saved'
                    : 'Friend Ghost Preview'
                  : `Ghost 1v1 vs ${result.friendName}`}
              </div>
              <div className="font-mono text-4xl font-extrabold tracking-tight text-ink">
                {result.leftEarly
                  ? 'LEFT EARLY'
                  : result.completed && result.timeMs !== null
                    ? formatMs(result.timeMs)
                    : 'TIME UP'}
              </div>
              <div className="text-xs font-semibold text-ink-2">
                {result.leftEarly
                  ? `Left early — tap Play again for another shot${result.friendName && result.friendName !== 'Friend' ? ` vs ${result.friendName}` : ''}.`
                  : result.mode === 'record'
                    ? result.completed && result.timeMs !== null
                      ? friendGhostSavedMs !== null
                        ? `Saved ${formatMs(friendGhostSavedMs)} on Room ${result.code}! Share the invite link so ${result.friendName === 'Friend' ? 'your friend' : result.friendName} can race it anytime.`
                        : `Preview run (${result.accuracyPct}% acc) for Room ${result.code} — save this ghost when satisfied, or play again to go faster.`
                      : 'Finish A–Z within 30s to save your ghost for your friend.'
                    : result.won
                      ? `You beat ${result.friendName}'s ghost (${
                          result.friendGhost ? formatMs(result.friendGhost.totalMs) : '—'
                        })!`
                      : `${result.friendName}'s ghost ran ${
                          result.friendGhost ? formatMs(result.friendGhost.totalMs) : '—'
                        }.`}
              </div>
            </div>

            {canConfirmSaveFriendGhost && result.timeMs !== null && result.keyLog && (
              <button
                type="button"
                disabled={savingFriendGhost}
                onClick={() => {
                  const t = result.timeMs!;
                  const log = result.keyLog!;
                  const len = result.sequence?.length ?? 26;
                  setSavingFriendGhost(true);
                  void apiClient
                    .saveRoomGhost({
                      code: result.code,
                      timeMs: t,
                      keyLog: log,
                      letterCount: len,
                    })
                    .then(() => {
                      setFriendGhostSavedMs(t);
                      showToast({
                        appearance: 'success',
                        text: `Saved ${formatMs(t)} ghost on Room ${result.code}!`,
                      });
                    })
                    .catch((err) => {
                      showToast(
                        err instanceof Error ? err.message : 'Unable to save friend ghost.'
                      );
                    })
                    .finally(() => setSavingFriendGhost(false));
                }}
                className="btn btn-primary btn-lg w-full"
                data-testid="save-friend-ghost-btn"
              >
                <Check className="h-4 w-4" />
                {savingFriendGhost
                  ? 'Saving Ghost...'
                  : `Save ${formatMs(result.timeMs)} Ghost for Room ${result.code}`}
              </button>
            )}

            {result.mode === 'record' && friendGhostSavedMs !== null && (
              <button
                type="button"
                onClick={() => {
                  const share = buildFriendRoomSharePayload({
                    code: result.code,
                    todayPostUrl,
                  });
                  void copyTextToClipboard(share.copyLink);
                  showToast({
                    appearance: 'success',
                    text: `Room ${result.code} invite link copied!`,
                  });
                }}
                className="btn btn-secondary w-full"
                data-testid="copy-saved-friend-ghost-link"
              >
                <Link2 className="h-4 w-4" />
                Copy Friend Invite Link ({result.code})
              </button>
            )}

            <ResultPlayBox
              onPlayAgain={onPlayAgain}
              playLabel={
                result.mode === 'record' && result.completed
                  ? 'Play again (try faster)'
                  : 'Play again'
              }
              onBackHome={onBackHome}
            />

            {(result.mode === 'race' || friendGhostSavedMs !== null) && (
              <ResultShareBox spec={friendGhostImageSpec} />
            )}
          </div>
        </div>
      </div>
    );
  }

  // Live 1v1 Match result (duel-daily, ranked, friend)
  const match = liveMatch ?? result.match;
  const { viewerUserId, streakAfter, postNumber } = result;
  const selfPlayer = match.players.find((p) => p.userId === viewerUserId) ?? match.players[0];
  const oppPlayer = match.players.find((p) => p.userId !== selfPlayer.userId) ?? match.players[1];
  const won = match.winnerUserId === selfPlayer.userId;
  const selfScore = match.scores[selfPlayer.userId] ?? 0;
  const oppScore = match.scores[oppPlayer.userId] ?? 0;
  const eloChange = match.eloChanges?.[selfPlayer.userId];
  const dailyMeta = match.dailyCompletedBy?.[selfPlayer.userId];
  const isWinStreakMode = match.mode === 'duel-daily' && match.duelKind === 'win-streak';
  const streakTotal = match.streakUpdate?.streak ?? streakAfter;
  const afterInfo = eloChange ? getTierInfo(eloChange.after) : null;

  const canRematch = rematchLeftSec > 0 && !match.rematchMatchId;
  const oppRematched = Boolean(match.rematchVotes?.[oppPlayer.userId]);
  const selfRematched = rematchRequested || Boolean(match.rematchVotes?.[selfPlayer.userId]);

  const dailySeriesScore =
    match.mode === 'duel-daily'
      ? computeDuelSeriesLeaderboardScore({
          roundHistory: match.roundHistory,
          userId: selfPlayer.userId,
          seriesFormat: match.seriesFormat,
          winnerUserId: match.winnerUserId,
        })
      : null;
  const showCombinedSeriesTime = Boolean(
    dailySeriesScore &&
      dailySeriesScore.combinedTimeMs !== null &&
      dailySeriesScore.neededWins > 1
  );

  const buildMatchRichCardParams = (): ShareCardParams => {
    const bestSelfMs = match.roundHistory
      .map((r) => r.players[selfPlayer.userId]?.validTimeMs)
      .filter((v): v is number => typeof v === 'number')
      .sort((a, b) => a - b)[0];
    const headlineTimeMs =
      showCombinedSeriesTime && dailySeriesScore && dailySeriesScore.combinedTimeMs !== null
        ? dailySeriesScore.combinedTimeMs
        : (bestSelfMs ?? dailyMeta?.officialTimeMs ?? null);

    const avgMap: Record<string, number> = {};
    if (matchAnalysis) {
      for (const [k, st] of Object.entries(matchAnalysis.aggregatedByLetter)) {
        if (st.count > 0) avgMap[k] = Math.round(st.totalMs / st.count);
      }
    }

    return {
      variant: 'match',
      username: selfPlayer.username,
      avatarUrl: selfPlayer.avatarUrl,
      countryCode: selfPlayer.countryCode,
      challengeName:
        match.mode === 'ranked'
          ? 'Ranked 1v1'
          : match.mode === 'friend'
            ? 'Friend Duel'
            : 'Daily 1v1',
      timeMs: headlineTimeMs,
      rankToday: dailyMeta?.rank,
      totalPlayers: dailyMeta?.totalPlayers,
      won,
      selfScore,
      oppScore,
      opponent: {
        username: oppPlayer.username,
        avatarUrl: oppPlayer.avatarUrl,
        countryCode: oppPlayer.countryCode,
        isBot: oppPlayer.isBot,
      },
      isRanked: match.mode === 'ranked',
      eloAfter: match.mode === 'ranked' ? eloChange?.after : undefined,
      eloDelta: match.mode === 'ranked' ? eloChange?.delta : undefined,
      rankedMatchesPlayed: match.mode === 'ranked' ? eloChange?.matchesAfter : undefined,
      streak: streakTotal,
      letterAvgMs: Object.keys(avgMap).length > 0 ? avgMap : undefined,
      slowestKey: matchHeatmap[0] ? { letter: matchHeatmap[0].letter, ms: matchHeatmap[0].gapMs } : undefined,
      postNumber,
      theme,
    };
  };

  const matchRichCardParams = buildMatchRichCardParams();
  const matchImageSpec = {
    resultKey: `match:${match.dayKey}:${match.matchId}:${selfScore}-${oppScore}`,
    badge: matchRichCardParams.challengeName,
    headline: won ? `VICTORY ${selfScore}–${oppScore}` : `FINAL ${selfScore}–${oppScore}`,
    subheadline: `vs ${oppPlayer.username}${
      matchRichCardParams.timeMs
        ? showCombinedSeriesTime && dailySeriesScore
          ? ` · Combined (${dailySeriesScore.neededWins}R) ${formatMs(matchRichCardParams.timeMs)}`
          : ` · Best ${formatMs(matchRichCardParams.timeMs)}`
        : ''
    }`,
    stats: [
      { label: 'Score', value: `${selfScore}–${oppScore}` },
      ...(matchRichCardParams.timeMs
        ? [
            {
              label:
                showCombinedSeriesTime && dailySeriesScore
                  ? `Combined (${dailySeriesScore.neededWins}R)`
                  : 'Best Split',
              value: formatMs(matchRichCardParams.timeMs),
            },
          ]
        : []),
      ...(match.mode === 'ranked' && eloChange
        ? [{ label: 'Elo', value: `${eloChange.after} (${eloChange.delta >= 0 ? '+' : ''}${eloChange.delta})` }]
        : []),
      ...(dailyMeta?.rank ? [{ label: 'Rank', value: `#${dailyMeta.rank}` }] : []),
    ],
    shareText: `AtoZ Day ${postNumber} · ${matchRichCardParams.challengeName} ${selfScore}–${oppScore} vs ${oppPlayer.username}${
      matchRichCardParams.timeMs ? ` (${formatMs(matchRichCardParams.timeMs)})` : ''
    }`,
    postUrl: todayPostUrl,
    richCardParams: matchRichCardParams,
  };

  const handleCopyMatchCard = async () => {
    await runShareCardAction(matchRichCardParams);
  };

  const handleSendResultEmote = async (emote: MatchEmote) => {
    if (emoteCoolingDown) return;
    soundEngine.unlockFromGesture();
    setEmoteCoolingDown(true);
    window.setTimeout(() => setEmoteCoolingDown(false), LIVE_MATCH_CONFIG.emoteCooldownMs);
    showEmoteBubble(selfPlayer.userId, emote);
    try {
      await apiClient.sendEmote(match.matchId, emote);
    } catch {
      // Ignore transient error
    }
  };

  const handleRematchClick = async () => {
    if (!canRematch || selfRematched) return;
    soundEngine.unlockFromGesture();
    setRematchRequested(true);
    try {
      const res = await apiClient.requestRematch(match.matchId);
      setLiveMatch(res.match);
      if (res.rematchMatch && !rematchEnteredRef.current) {
        rematchEnteredRef.current = true;
        onRematchReady?.(res.rematchMatch);
      }
    } catch (err) {
      setRematchRequested(false);
      showToast({
        appearance: 'neutral',
        text: err instanceof Error ? err.message : 'Rematch window expired.',
      });
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md items-center justify-center p-3 sm:p-5">
      {/* Full-screen Tier-Up celebration modal */}
      {promoModalOpen && eloChange?.promoted && afterInfo && (() => {
        const promoNode = (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
            <div className="card-glass relative max-h-[92dvh] w-full max-w-sm space-y-4 overflow-y-auto overflow-x-hidden p-6 text-center shadow-2xl">
              <button
                type="button"
                onClick={() => setPromoModalOpen(false)}
                className="btn btn-ghost btn-sm absolute right-3 top-3 px-2"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
              <div className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider text-win">
                <Sparkles className="h-4 w-4" />
                Rank Promotion!
              </div>
              <div className="flex justify-center">
                <TierBadge tier={afterInfo.tier.name} labelOverride={afterInfo.label} size="lg" />
              </div>
              <h2 className="text-2xl font-extrabold text-ink">
                Welcome to {afterInfo.label}!
              </h2>
              <p className="text-xs font-semibold text-ink-2">
                {eloChange.after} Elo · Keep climbing toward the top!
              </p>
              <button
                type="button"
                onClick={() => setPromoModalOpen(false)}
                className="btn btn-primary w-full"
              >
                Awesome!
              </button>
            </div>
          </div>
        );
        return typeof document !== 'undefined' ? createPortal(promoNode, document.body) : promoNode;
      })()}

      <div className="glass-bezel w-full">
        <div className="glass-chamber dot-matrix space-y-4 p-5 text-center sm:p-6">
          <div className="space-y-2">
            <h1
              className={`inline-flex items-center justify-center gap-2 font-mono text-2xl font-black uppercase tracking-tight sm:text-3xl ${
                won ? 'text-win' : 'text-danger'
              }`}
              data-testid="match-result-headline"
            >
              {won && <Crown className="h-6 w-6 shrink-0 text-amber-500" />}
              {won ? 'YOU WIN THE MATCH' : 'YOU LOST THE MATCH'}
            </h1>
            <div className="flex items-center justify-center gap-2 font-mono text-xs font-extrabold text-ink-2">
              <span>
                {selfScore}–{oppScore}
              </span>
              <span className="rounded-full bg-black/6 px-2 py-0.5 text-[10px] font-bold text-ink-2 dark:bg-white/10">
                {match.seriesFormat === 1 ? '1 round' : `Bo${match.seriesFormat}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <div className="relative">
                {activeEmotes[selfPlayer.userId] && (
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-[var(--color-surface)] px-2 py-0.5 text-sm shadow">
                    {activeEmotes[selfPlayer.userId]?.emote}
                  </span>
                )}
                <AvatarBadge
                  username={selfPlayer.username}
                  avatarUrl={selfPlayer.avatarUrl}
                  size="sm"
                />
              </div>
              <span className="text-xs font-bold text-ink-2">vs</span>
              <div className="relative">
                {activeEmotes[oppPlayer.userId] && (
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-[var(--color-surface)] px-2 py-0.5 text-sm shadow">
                    {activeEmotes[oppPlayer.userId]?.emote}
                  </span>
                )}
                <AvatarBadge
                  username={oppPlayer.username}
                  avatarUrl={oppPlayer.avatarUrl}
                  isBot={oppPlayer.isBot}
                  size="sm"
                />
              </div>
            </div>

            {showCombinedSeriesTime && dailySeriesScore && dailySeriesScore.combinedTimeMs !== null && (
              <div
                className="inline-flex items-center gap-1.5 rounded-xl border border-win/35 bg-win/10 px-3 py-1.5 font-mono text-xs font-extrabold text-win"
                data-testid="duel-combined-board-time"
              >
                <span>
                  Leaderboard Time ({dailySeriesScore.neededWins} Won Rounds):{' '}
                  {formatMs(dailySeriesScore.combinedTimeMs)}
                </span>
              </div>
            )}

            {oppPlayer.isBot && (
              <div className="inline-block rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-700 dark:text-amber-300">
                {match.unrankedBotFallback && match.mode !== 'duel-daily'
                  ? 'Unranked: vs Bot'
                  : 'vs Bot'}
              </div>
            )}

            {eloChange?.demoted && afterInfo && (
              <div className="rounded-xl border border-danger/35 bg-rose-500/12 px-3 py-1.5 text-xs font-extrabold text-danger">
                Demoted to {afterInfo.label}
              </div>
            )}

            {match.reason && (
              <div className="text-xs font-semibold text-ink-2">
                {match.reason === 'opponent-disconnected' || match.reason === 'player-forfeit'
                  ? 'Ended early by disconnect / forfeit'
                  : match.reason}
              </div>
            )}
          </div>

          {/* Animated Elo Card */}
          {eloChange && afterInfo && (
            <div className="subtile space-y-2.5 rounded-2xl p-4 text-left">
              <div className="flex items-center justify-between gap-2">
                <TierBadge
                  tier={afterInfo.tier.name}
                  labelOverride={
                    isPlaced(eloChange.matchesAfter)
                      ? afterInfo.label
                      : formatPlacementLabel(eloChange.matchesAfter - 1)
                  }
                  size="sm"
                />
                <span
                  className={`font-mono text-2xl font-extrabold ${
                    eloChange.delta > 0
                      ? 'text-win'
                      : eloChange.delta < 0
                        ? 'text-danger animate-elo-shake'
                        : 'text-ink-2'
                  }`}
                >
                  {eloChange.delta >= 0 ? `+${eloChange.delta}` : eloChange.delta} Elo
                </span>
              </div>

              <div className="flex items-center justify-between font-mono text-xs font-bold text-ink-2">
                <span>
                  {isPlaced(eloChange.matchesAfter)
                    ? `${eloChange.after} Elo`
                    : `${eloChange.matchesAfter}/5 Placements`}
                </span>
                {eloChange.botCutoffZero && (
                  <span className="text-[10px] text-amber-500">0 Elo vs Bot (1500+)</span>
                )}
                {!eloChange.botCutoffZero && eloChange.botHalfK && (
                  <span className="text-[10px] text-ink-3">Half Elo vs Bot</span>
                )}
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                <div
                  className="h-full rounded-full transition-all duration-700 ease-out"
                  style={{
                    width: `${animatedBarPct}%`,
                    backgroundColor: afterInfo.tier.color,
                  }}
                />
              </div>
            </div>
          )}

          {isWinStreakMode && dailyMeta && dailyMeta.officialTimeMs === null && (
            <div className="subtile rounded-2xl px-4 py-3 text-xs font-bold text-ink">
              {won
                ? `Win Streak Progress: ${dailyMeta.streakCount} / 3 wins today (${
                    dailyMeta.streakClean ? 'Clean run!' : 'Late streak'
                  })`
                : 'Streak reset to 0 — win 3 straight to lock today’s board!'}
            </div>
          )}

          {dailyMeta && dailyMeta.officialTimeMs !== null && (
            <div className="grid grid-cols-2 gap-2 text-left">
              <div className="subtile rounded-xl px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-ink-3">1v1 Daily Rank</div>
                <div className="font-mono text-sm font-extrabold text-win">
                  {dailyMeta.rank !== null ? `#${dailyMeta.rank} · ` : ''}
                  {formatMs(dailyMeta.officialTimeMs)}
                </div>
                {dailyMeta.percentileFaster !== null && dailyMeta.rank !== null && (
                  <div className="text-[11px] font-semibold text-ink-2">
                    Faster than {dailyMeta.percentileFaster}% today
                  </div>
                )}
              </div>
              <div className="subtile rounded-xl px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-ink-3">Daily Streak</div>
                <div className="flex items-center gap-1 font-mono text-sm font-extrabold text-ink">
                  <Flame className="h-4 w-4 text-amber-500" />
                  {streakTotal}d
                </div>
                <div className="text-[11px] font-semibold text-ink-2">Official time locked in</div>
              </div>
            </div>
          )}

          {/* Quick Emotes Strip */}
          <div className="flex items-center justify-center gap-2">
            {MATCH_EMOTES.map((emote) => (
              <button
                key={emote}
                type="button"
                disabled={emoteCoolingDown}
                onClick={() => void handleSendResultEmote(emote)}
                className="rounded-xl border border-black/8 bg-white/75 px-3 py-1 text-base transition hover:scale-110 active:scale-95 disabled:opacity-40 dark:border-white/10 dark:bg-white/5"
                title={`Send ${emote}`}
              >
                {emote}
              </button>
            ))}
          </div>

          {/* 3 Slowest Letters */}
          {matchHeatmap.length > 0 && (
            <div className="subtile rounded-2xl p-3 text-left">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-3">
                Last Round Slowest Keys
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {matchHeatmap.map((item) => (
                  <span
                    key={`${item.letter}-${item.index}`}
                    className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-1 font-mono text-xs font-bold text-ink"
                  >
                    <strong>{item.letter}</strong> cost {(item.gapMs / 1000).toFixed(2)}s
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Round-by-round breakdown */}
          {match.roundHistory.length > 0 && (
            <div className="subtile space-y-1.5 rounded-2xl p-3 text-left">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-3">
                Rounds
              </div>
              {match.roundHistory.map((r, i) => {
                const s = r.players[selfPlayer.userId];
                const o = r.players[oppPlayer.userId];
                const rWon = r.winnerUserId === selfPlayer.userId;
                const sDisplayMs = s?.effectiveTimeMs ?? s?.validTimeMs ?? null;
                const oDisplayMs = o?.effectiveTimeMs ?? o?.validTimeMs ?? null;
                return (
                  <div
                    key={`${r.roundNumber}-${i}`}
                    className="flex items-center justify-between gap-2 font-mono text-xs"
                  >
                    <span className="font-bold text-ink-2">
                      R{r.roundNumber}
                      {r.roundRuleLabel ? ` · ${r.roundRuleLabel}` : ''}{' '}
                      {r.replayed ? '(Tie)' : ''}
                    </span>
                    <span className={`font-extrabold ${rWon ? 'text-win' : 'text-ink'}`}>
                      You:{' '}
                      {sDisplayMs !== null
                        ? formatMs(sDisplayMs)
                        : `${s?.cursor ?? 0}/${r.letterCount}`}
                      {s?.stolenLetters && s.stolenLetters > 0 ? ` (-${s.stolenLetters}L)` : ''}
                    </span>
                    <span className="text-ink-2">
                      {oDisplayMs !== null
                        ? formatMs(oDisplayMs)
                        : `${o?.cursor ?? 0}/${r.letterCount}`}
                      {o?.stolenLetters && o.stolenLetters > 0 ? ` (-${o.stolenLetters}L)` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <ResultPlayBox
            topSlot={
              canRematch && onRematchReady ? (
                <button
                  type="button"
                  disabled={selfRematched}
                  onClick={() => void handleRematchClick()}
                  className="btn btn-primary w-full"
                >
                  <Swords className="h-4 w-4" />
                  {selfRematched
                    ? oppRematched
                      ? 'Starting Rematch...'
                      : `Rematch Requested (${rematchLeftSec}s)`
                    : oppRematched
                      ? `Accept Rematch (${rematchLeftSec}s)`
                      : `Rematch (${rematchLeftSec}s)`}
                </button>
              ) : undefined
            }
            onPlayAgain={onNextOpponent ?? onPlayAgain}
            playLabel={onNextOpponent && isWinStreakMode ? 'Next Opponent' : 'Play again'}
            playIcon={
              onNextOpponent ? <ArrowRight className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />
            }
            onSecondaryAction={onOpenBoards}
            onBackHome={onBackHome}
          />

          <ResultShareBox
            spec={matchImageSpec}
            onPreviewCard={() => void handleCopyMatchCard()}
            copyingCard={copyingCard}
            beatChallenge={
              matchRichCardParams.timeMs
                ? buildBeatPayload({
                    name: selfPlayer.username,
                    countryCode: selfPlayer.countryCode,
                    timeMs: matchRichCardParams.timeMs,
                    modeLabel: matchRichCardParams.challengeName,
                    sequence: result.lastRoundSequence,
                    keyLog: result.lastRoundKeyLog,
                  })
                : undefined
            }
          />

          {cardCopyMsg && (
            <div className="rounded-xl bg-accent/12 px-3 py-2 text-xs font-semibold text-accent">
              {cardCopyMsg}
            </div>
          )}
        </div>
      </div>

      <ShareCardModal
        open={shareModalOpen}
        previewUrl={sharePreviewUrl}
        statusMessage={cardCopyMsg}
        copying={copyingCard}
        imageSpec={matchImageSpec}
        onCopyAgain={() => void handleCopyMatchCard()}
        onClose={() => setShareModalOpen(false)}
      />
    </div>
  );
}
