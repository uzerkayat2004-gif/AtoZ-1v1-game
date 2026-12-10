import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Crown,
  HelpCircle,
  Play,
  RefreshCw,
  Share2,
  Swords,
  Trophy,
  Users,
} from 'lucide-react';
import { showToast } from '../utils/toast';
import {
  formatLocalTimeWithZone,
  getNextUtcResetMs,
} from '../../shared/calendar';
import {
  countRealHumanMatchesPlayed,
  findBestHumanInCup,
  formatRemainingTimeShort,
  getCupFinalBestTimeMs,
  getCupGroupStandings,
  getCupSimpleStatusChip,
  getViewerCupSummaryLine,
} from '../../shared/cup';
import type {
  CupGroup,
  CupMatch,
  CupParticipant,
  CupTournamentView,
  PlayerProfile,
  ThemeMode,
} from '../../shared/types';
import { getServerNowMs } from '../engine/apiClient';
import { copyShareCardOrText, renderShareCardBlob, type ShareCardParams } from '../engine/shareCard';
import { formatMs } from '../engine/typingEngine';
import {
  readStoredDesktopCupReminder,
  startDesktopCupReminderTimers,
  toggleDesktopCupReminder,
} from '../utils/cupReminder';
import { AvatarCircle } from './AvatarBadge';
import { CupWatchModal } from './CupWatchModal';
import { ShareCardModal } from './ShareCardModal';

type CupViewProps = {
  cup: CupTournamentView | null;
  loading: boolean;
  joining: boolean;
  startingMatch: boolean;
  profile: PlayerProfile | null;
  loggedIn: boolean;
  postNumber: number;
  todayPostUrl?: string | null | undefined;
  theme: ThemeMode;
  onRefresh: () => void;
  onJoinCup: () => void;
  onPlayMatch: (match: CupMatch) => void;
  onRequireLogin: () => void;
  onExplain?: (() => void) | undefined;
};

function PlayerNameChip({
  player,
  isSelf,
  isWinner,
}: {
  player: CupParticipant | null;
  isSelf: boolean;
  isWinner: boolean;
}) {
  if (!player) {
    return <span className="font-mono text-[11px] font-semibold text-ink-3">TBD</span>;
  }
  const displayName = player.username;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5">
      <AvatarCircle
        username={player.username}
        avatarUrl={player.avatarUrl}
        isBot={player.isBot}
        size="xs"
      />
      <span
        className={`min-w-0 truncate whitespace-nowrap text-xs ${
          isWinner ? 'font-extrabold text-ink' : 'font-semibold text-ink-2'
        }`}
        title={displayName}
      >
        {displayName}
      </span>
      {player.isBot && (
        <span className="inline-flex shrink-0 items-center rounded bg-slate-500/15 px-1 py-0.5 font-mono text-[8px] font-extrabold uppercase leading-none text-ink-3">
          BOT
        </span>
      )}
      {isSelf && (
        <span className="shrink-0 rounded bg-accent/15 px-1 py-0.5 font-mono text-[8px] font-extrabold leading-none text-accent">
          YOU
        </span>
      )}
    </div>
  );
}

function BracketMatchCard({
  match,
  viewerId,
  onWatch,
}: {
  match: CupMatch;
  viewerId: string | null;
  onWatch: (m: CupMatch) => void;
}) {
  const onYourPath = Boolean(
    viewerId && (match.p1?.userId === viewerId || match.p2?.userId === viewerId)
  );
  const p1Score = match.p1 ? (match.scores[match.p1.userId] ?? 0) : 0;
  const p2Score = match.p2 ? (match.scores[match.p2.userId] ?? 0) : 0;
  const isFinished = match.status === 'finished';
  const isWaiting = match.status === 'waiting-p2';
  const isNoShow =
    isFinished &&
    (match.forfeitReason === 'no-show-p1' ||
      match.forfeitReason === 'no-show-p2' ||
      match.forfeitReason === 'double-no-show-seed');
  const isPlayed = isFinished && !match.forfeitReason && match.rounds.length > 0;
  const isGrandFinal = match.roundKind === 'final';
  const watchable = isFinished && match.canWatch && match.rounds.length > 0;
  const p1IsWinner = Boolean(isFinished && match.winnerUserId && match.winnerUserId === match.p1?.userId);
  const p2IsWinner = Boolean(isFinished && match.winnerUserId && match.winnerUserId === match.p2?.userId);
  const p1NoShow =
    isNoShow &&
    (match.forfeitReason === 'no-show-p1' || match.forfeitReason === 'double-no-show-seed');
  const p2NoShow =
    isNoShow &&
    (match.forfeitReason === 'no-show-p2' || match.forfeitReason === 'double-no-show-seed');

  return (
    <div
      onClick={() => {
        if (watchable) onWatch(match);
      }}
      className={`rounded-2xl border p-2.5 transition ${
        watchable ? 'cursor-pointer hover:border-accent' : ''
      } ${
        onYourPath
          ? 'border-accent bg-accent/10 shadow-[0_0_16px_-4px_rgba(91,76,255,0.3)] dark:shadow-[0_0_16px_-4px_rgba(235,168,123,0.3)]'
          : 'border-line bg-white/85 dark:bg-[#1E1D1B]'
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span
          className="min-w-0 truncate whitespace-nowrap font-mono text-[10px] font-bold uppercase tracking-wide text-ink-3"
          title={match.roundLabel}
          data-testid="cup-match-header"
        >
          {match.roundLabel}
        </span>

        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {isFinished ? (
            <>
              {isNoShow && (
                <span
                  className="inline-flex shrink-0 items-center rounded-full bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-danger"
                  data-testid="cup-match-noshow-badge"
                >
                  No-show
                </span>
              )}
              <span
                className="inline-flex shrink-0 items-center rounded-full bg-black/6 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-ink-2 dark:bg-white/10"
                data-testid="cup-match-final-badge"
              >
                Final
              </span>
              {watchable && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onWatch(match);
                  }}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 font-mono text-[9.5px] font-extrabold text-accent"
                  data-testid="cup-match-watch-btn"
                >
                  <Play className="h-2.5 w-2.5 fill-current" />
                  Watch
                </button>
              )}
            </>
          ) : isWaiting ? (
            <span className="inline-flex shrink-0 items-center rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[9.5px] font-extrabold text-amber-600 dark:text-amber-300">
              Waiting
            </span>
          ) : (
            <span
              className="shrink-0 font-mono text-[9px] font-bold text-ink-3"
              data-testid="cup-match-window-time"
            >
              {formatLocalTimeWithZone(match.windowStartAt)}
            </span>
          )}
        </div>
      </div>

      {!isFinished ? (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <PlayerNameChip
              player={match.p1}
              isSelf={Boolean(viewerId && match.p1?.userId === viewerId)}
              isWinner={false}
            />
          </div>
          <div
            className="flex items-center justify-between px-1 font-mono text-[9.5px] font-extrabold uppercase tracking-wider text-ink-3"
            data-testid="cup-match-vs"
          >
            <span>vs</span>
            <span>Ends {formatLocalTimeWithZone(match.windowEndAt)}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <PlayerNameChip
              player={match.p2}
              isSelf={Boolean(viewerId && match.p2?.userId === viewerId)}
              isWinner={false}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <PlayerNameChip
                player={match.p1}
                isSelf={Boolean(viewerId && match.p1?.userId === viewerId)}
                isWinner={p1IsWinner}
              />
              {p1IsWinner && (
                <span
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-win/15 px-1.5 py-0.5 font-mono text-[8.5px] font-extrabold leading-none text-win"
                  title={isGrandFinal ? 'Champion' : 'Advances'}
                  aria-label={isGrandFinal ? 'Champion' : 'Advances'}
                >
                  <Check className="h-2.5 w-2.5" />
                  {isGrandFinal ? 'Champ' : null}
                </span>
              )}
              {p1NoShow && (
                <span className="shrink-0 whitespace-nowrap font-mono text-[8.5px] font-bold text-danger">
                  No-show
                </span>
              )}
            </div>
            <span className="shrink-0 font-mono text-xs font-extrabold text-ink">
              {isPlayed || isNoShow ? p1Score : '—'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <PlayerNameChip
                player={match.p2}
                isSelf={Boolean(viewerId && match.p2?.userId === viewerId)}
                isWinner={p2IsWinner}
              />
              {p2IsWinner && (
                <span
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-win/15 px-1.5 py-0.5 font-mono text-[8.5px] font-extrabold leading-none text-win"
                  title={isGrandFinal ? 'Champion' : 'Advances'}
                  aria-label={isGrandFinal ? 'Champion' : 'Advances'}
                >
                  <Check className="h-2.5 w-2.5" />
                  {isGrandFinal ? 'Champ' : null}
                </span>
              )}
              {p2NoShow && (
                <span className="shrink-0 whitespace-nowrap font-mono text-[8.5px] font-bold text-danger">
                  No-show
                </span>
              )}
            </div>
            <span className="shrink-0 font-mono text-xs font-extrabold text-ink">
              {isPlayed || isNoShow ? p2Score : '—'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function GslGroupCard({
  group,
  viewerId,
  onWatch,
}: {
  group: CupGroup;
  viewerId: string | null;
  onWatch: (m: CupMatch) => void;
}) {
  const standings = getCupGroupStandings(group);
  return (
    <div className="card space-y-3 rounded-3xl p-4 sm:p-5" data-testid={`cup-group-${group.groupIndex}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="whitespace-nowrap font-mono text-sm font-extrabold uppercase tracking-wider text-accent">
          {group.name} · GSL
        </h3>
        <span className="whitespace-nowrap font-mono text-[10px] font-bold text-ink-3">
          Top 2 advance · Bo3
        </span>
      </div>

      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {group.participants.map((p) => {
          const is1st = group.firstSeedUserId === p.userId;
          const is2nd = group.secondSeedUserId === p.userId;
          const isElim = group.eliminatedUserIds.includes(p.userId);
          const rec = standings[p.userId] ?? { wins: 0, losses: 0, played: 0 };
          return (
            <div
              key={p.userId}
              className={`subtile flex min-w-0 items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 ${
                p.userId === viewerId ? 'border border-accent bg-accent/10' : ''
              } ${isElim ? 'opacity-55' : ''}`}
            >
              <PlayerNameChip
                player={p}
                isSelf={p.userId === viewerId}
                isWinner={is1st || is2nd}
              />
              <div className="flex shrink-0 items-center gap-1">
                <span className="whitespace-nowrap font-mono text-[9.5px] font-bold text-ink-3">
                  {rec.wins}-{rec.losses}
                </span>
                {is1st && (
                  <span className="shrink-0 rounded-full bg-win/15 px-1.5 py-0.5 font-mono text-[8.5px] font-extrabold leading-none text-win">
                    1st
                  </span>
                )}
                {is2nd && (
                  <span className="shrink-0 rounded-full bg-accent/15 px-1.5 py-0.5 font-mono text-[8.5px] font-extrabold leading-none text-accent">
                    2nd
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-2.5" data-testid={`cup-group-matches-${group.groupIndex}`}>
        {group.matches.map((m) => (
          <BracketMatchCard key={m.matchId} match={m} viewerId={viewerId} onWatch={onWatch} />
        ))}
      </div>
    </div>
  );
}

export function CupView({
  cup,
  loading,
  joining,
  startingMatch,
  profile,
  loggedIn,
  postNumber,
  todayPostUrl,
  theme,
  onRefresh,
  onJoinCup,
  onPlayMatch,
  onRequireLogin,
  onExplain,
}: CupViewProps) {
  const [nowMs, setNowMs] = useState(() => getServerNowMs());
  const [watchingMatch, setWatchingMatch] = useState<CupMatch | null>(null);
  const [mobileRoundIdx, setMobileRoundIdx] = useState(0);
  const [showHowItWorks, setShowHowItWorks] = useState(false);
  const [showFullBracket, setShowFullBracket] = useState(false);
  const [reminderState, setReminderState] = useState(() => readStoredDesktopCupReminder(nowMs));
  const [remindBusy, setRemindBusy] = useState(false);
  const remindedNext = reminderState.reminded;
  const mobileCarouselRef = useRef<HTMLDivElement | null>(null);

  const [shareOpen, setShareOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [copyingCard, setCopyingCard] = useState(false);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(getServerNowMs()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!reminderState.reminded) return undefined;
    return startDesktopCupReminderTimers({
      targetDayKey: reminderState.targetDayKey,
      fireAtMs: reminderState.fireAtMs,
      onFired: (kind) => {
        if (kind === 'start') {
          setReminderState(readStoredDesktopCupReminder(Date.now()));
        }
      },
    });
  }, [reminderState.fireAtMs, reminderState.reminded, reminderState.targetDayKey]);

  useEffect(() => {
    return () => {
      if (shareUrl) URL.revokeObjectURL(shareUrl);
    };
  }, [shareUrl]);

  const viewerId = profile?.userId ?? null;

  const playoffColumns = useMemo(() => {
    if (!cup) return [];
    const cols: Array<{ title: string; matches: CupMatch[] }> = [];
    const r16 = cup.playoffMatches.filter((m) => m.roundKind === 'r16');
    const qf = cup.playoffMatches.filter((m) => m.roundKind === 'quarters');
    const sf = cup.playoffMatches.filter((m) => m.roundKind === 'semis');
    const fn = cup.playoffMatches.filter((m) => m.roundKind === 'final');
    if (r16.length > 0) cols.push({ title: 'Round of 16', matches: r16 });
    if (qf.length > 0) cols.push({ title: 'Quarterfinals', matches: qf });
    if (sf.length > 0) cols.push({ title: 'Semifinals', matches: sf });
    if (fn.length > 0) cols.push({ title: 'Grand Final (Bo5)', matches: fn });
    return cols;
  }, [cup]);

  const handleToggleRemind = async () => {
    if (remindBusy) return;
    setRemindBusy(true);
    try {
      const next = await toggleDesktopCupReminder({
        enable: !remindedNext,
        nowMs,
      });
      setReminderState(next);
      if (next.reminded) {
        showToast({
          appearance: 'success',
          text: `Reminder set ✓ — keep this tab open for the ${formatLocalTimeWithZone(next.fireAtMs)} browser alert`,
        });
      } else if (next.statusMessage) {
        showToast(next.statusMessage);
      } else {
        showToast('Daily Cup reminder cancelled');
      }
    } finally {
      setRemindBusy(false);
    }
  };

  const handleWatchGrandFinal = () => {
    if (!cup) return;
    const finalM = cup.playoffMatches.find((m) => m.roundKind === 'final');
    if (finalM && finalM.canWatch) {
      setWatchingMatch(finalM);
    }
  };

  const handleShareChampCard = async () => {
    if (!profile || !cup?.champion) return;
    setCopyingCard(true);
    setShareOpen(true);
    const params: ShareCardParams = {
      variant: 'cup',
      username: profile.username,
      avatarUrl: profile.avatarUrl,
      countryCode: profile.countryCode,
      challengeName: 'Daily Cup Champion',
      timeMs: profile.sprintPbMs,
      streak: profile.streak,
      cupWinsCount: (profile.cupWins ?? 0) || 1,
      postNumber,
      theme,
    };
    try {
      const res = await copyShareCardOrText(params);
      let blob = res.blob;
      if (!blob) {
        try {
          blob = await renderShareCardBlob(params);
        } catch {
          blob = null;
        }
      }
      if (blob) {
        const nextUrl = URL.createObjectURL(blob);
        setShareUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextUrl;
        });
      }
      setShareStatus(res.message);
    } finally {
      setCopyingCard(false);
    }
  };

  if (loading && !cup) {
    return (
      <div className="flex w-full items-center justify-center py-12 text-xs font-bold text-ink-2">
        Loading Daily Cup bracket...
      </div>
    );
  }

  if (!cup) {
    return (
      <div className="card rounded-3xl p-6 text-center">
        <p className="text-sm font-bold text-ink">Unable to load Daily Cup right now.</p>
        <button type="button" onClick={onRefresh} className="btn btn-secondary btn-sm mt-3">
          Retry
        </button>
      </div>
    );
  }

  const statusChip = getCupSimpleStatusChip(cup);
  const statusChipCls =
    statusChip === 'SIGN-UPS OPEN'
      ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
      : statusChip === 'LIVE NOW'
        ? 'border-amber-400/45 bg-amber-500/15 text-amber-700 dark:text-amber-300'
        : 'border-line bg-black/6 text-ink-2 dark:bg-white/10';

  const nextCupStartMs = getNextUtcResetMs(nowMs);
  const nextCupLocalStart = formatLocalTimeWithZone(nextCupStartMs);
  const nextCupCountdown = formatRemainingTimeShort(nextCupStartMs - nowMs).replace(/\s+left$/, '');

  const activeMatch = cup.viewerActiveMatch;
  const activeOpp = activeMatch
    ? activeMatch.p1?.userId === viewerId
      ? activeMatch.p2
      : activeMatch.p1
    : null;
  const isOfflineBracket = cup.phaseLabel === 'Live Offline Bracket';
  const activeMatchPlayable = Boolean(
    activeMatch &&
      viewerId &&
      activeMatch.p1 &&
      activeMatch.p2 &&
      !activeMatch.playedBy.includes(viewerId) &&
      (isOfflineBracket || (nowMs >= activeMatch.windowStartAt && nowMs < activeMatch.windowEndAt))
  );
  const viewerAlreadySubmittedActive = Boolean(
    activeMatch && viewerId && activeMatch.playedBy.includes(viewerId)
  );
  const finalMatch = cup.playoffMatches.find((m) => m.roundKind === 'final') ?? null;
  const finalBestMs = getCupFinalBestTimeMs(cup.playoffMatches);
  const isViewerChampion = Boolean(
    viewerId && cup.champion && !cup.champion.isBot && cup.champion.userId === viewerId
  );
  const botsWonCup = Boolean(
    cup.champion?.isBot || (finalMatch && finalMatch.p1?.isBot && finalMatch.p2?.isBot)
  );
  const bestHuman = botsWonCup ? findBestHumanInCup(cup) : null;
  const yourResultLine = getViewerCupSummaryLine(cup, viewerId);
  const viewerMatchesPlayed = countRealHumanMatchesPlayed(cup, viewerId);

  const timelineItems = cup.windows.map((w) => {
    const label =
      w.phase === 'joining'
        ? 'Sign-ups close'
        : w.phase === 'groups'
          ? 'Groups'
          : w.phase === 'r16'
            ? 'Round of 16'
            : w.phase === 'quarters'
              ? 'Quarters'
              : w.phase === 'semis'
                ? 'Semis'
                : 'Final';
    const done = statusChip === 'FINISHED' || nowMs >= w.endAt;
    const isCurrent = statusChip !== 'FINISHED' && cup.phase === w.phase;
    return {
      key: w.phase,
      label,
      timeLabel: formatLocalTimeWithZone(w.phase === 'joining' ? w.endAt : w.startAt),
      done,
      isCurrent,
    };
  });

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3.5 px-2 pt-2 pb-16 sm:px-4 sm:pt-3 sm:pb-14">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3.5">
        {/* Centered Daily Cup Header */}
        <div className="flex flex-col items-center gap-1.5 text-center" data-testid="cup-header">
          <div className="eyebrow">Async Daily Tournament · {cup.dayKey}</div>
          <h1 className="flex items-center justify-center gap-2 text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            <Trophy className="h-5 w-5 shrink-0 text-amber-500" />
            <span>Daily Cup</span>
          </h1>
          <div className="mt-0.5 flex flex-wrap items-center justify-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 font-mono text-xs font-extrabold ${statusChipCls}`}
              data-testid="cup-status-chip"
            >
              {statusChip}
            </span>
            {onExplain && (
              <button
                type="button"
                onClick={onExplain}
                className="subtile inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                aria-label="What is Daily Cup?"
                title="What is Daily Cup?"
                data-testid="cup-view-help-btn"
              >
                ?
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              className="btn btn-ghost btn-sm"
              aria-label="Refresh Cup"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 1. Always-visible centered "Next Cup" card at top */}
        <div className="glass-bezel w-full" data-testid="cup-next-card">
          <div className="glass-chamber dot-matrix flex flex-col items-center gap-3 p-5 text-center">
            <div className="inline-flex items-center justify-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>{statusChip === 'SIGN-UPS OPEN' ? "Today's Cup · Sign-ups Open" : 'Next Cup'}</span>
            </div>
            <div className="text-lg font-extrabold leading-snug text-ink sm:text-xl">
              {(() => {
                if (statusChip !== 'SIGN-UPS OPEN') return `Starts ${nextCupLocalStart}`;
                const lockRemainMs =
                  (cup.windows.find((w) => w.phase === 'joining')?.endAt ?? nextCupStartMs) - nowMs;
                if (lockRemainMs > 0) {
                  return `${cup.entrants.length} players entered · Locks in ${formatRemainingTimeShort(lockRemainMs)}`;
                }
                return cup.entrants.length === 0
                  ? "Today's bracket is ready — tap Join to start"
                  : `${cup.entrants.length} players entered · Ready to start`;
              })()}
            </div>
            <p className="max-w-md font-mono text-xs font-bold leading-relaxed text-ink-2">
              {statusChip === 'SIGN-UPS OPEN' ? (
                <>Next Cup tomorrow starts {nextCupLocalStart} (in {nextCupCountdown})</>
              ) : (
                <>
                  in {nextCupCountdown} · Fresh GSL groups +{' '}
                  <span className="whitespace-nowrap">single-elimination</span> playoffs
                </>
              )}
            </p>

            <div className="flex flex-col items-center gap-1.5 pt-0.5">
              {statusChip === 'SIGN-UPS OPEN' && !cup.joined ? (
                <button
                  type="button"
                  disabled={joining}
                  onClick={loggedIn ? onJoinCup : onRequireLogin}
                  className="btn btn-primary btn-lg px-7"
                  data-testid="cup-join-btn"
                >
                  <Trophy className="h-4 w-4" />
                  {!loggedIn ? 'Log in to Join' : joining ? 'Joining...' : 'Join'}
                </button>
              ) : statusChip === 'SIGN-UPS OPEN' && cup.joined ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-win/15 px-3.5 py-1.5 font-mono text-xs font-extrabold text-win">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Joined ✓
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={remindBusy}
                    onClick={() => void handleToggleRemind()}
                    className={`btn btn-sm px-5 ${remindedNext ? 'btn-secondary' : 'btn-primary'}`}
                    data-testid="cup-remind-btn"
                  >
                    {remindedNext ? (
                      <>
                        <BellRing className="h-3.5 w-3.5 text-accent" />
                        Reminder set ✓
                      </>
                    ) : (
                      <>
                        <Bell className="h-3.5 w-3.5" />
                        {remindBusy ? 'Checking...' : 'Remind me'}
                      </>
                    )}
                  </button>
                  {reminderState.statusMessage && (
                    <p
                      className={`max-w-sm text-[11px] font-semibold ${
                        reminderState.permission === 'denied' ||
                        reminderState.permission === 'unsupported'
                          ? 'text-amber-600 dark:text-amber-300'
                          : 'text-ink-3'
                      }`}
                      data-testid="cup-remind-status"
                    >
                      {reminderState.statusMessage}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* 2. Finished Champion Card (centered) */}
        {(statusChip === 'FINISHED' || cup.champion) && (
          <div
            className="card flex w-full flex-col items-center gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/8 p-5 text-center"
            data-testid="cup-champion-banner"
          >
            {cup.champion && !botsWonCup ? (
              <AvatarCircle
                username={cup.champion.username}
                avatarUrl={cup.champion.avatarUrl}
                size="md"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-500">
                {botsWonCup ? <Bot className="h-6 w-6" /> : <Crown className="h-6 w-6" />}
              </div>
            )}
            <div className="space-y-1">
              <div className="font-mono text-[10px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                {botsWonCup ? "Bots Won Today's Cup" : "Today's Champion"}
              </div>
              <div className="text-base font-extrabold text-ink sm:text-lg">
                {botsWonCup
                  ? `${cup.champion?.username ?? 'Cup Bot'} took the bracket`
                  : `🏆 ${cup.champion?.username ?? 'Champion'}`}
              </div>
              {finalBestMs !== null && (
                <div className="font-mono text-xs font-bold text-ink-2">
                  Grand Final best time: {formatMs(finalBestMs)}
                </div>
              )}
              {botsWonCup && bestHuman && (
                <div
                  className="font-mono text-xs font-extrabold text-accent"
                  data-testid="cup-best-human"
                >
                  Best human: {bestHuman.username}, reached {bestHuman.stage}
                </div>
              )}
            </div>

            {(finalMatch?.canWatch || isViewerChampion) && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                {finalMatch?.canWatch && (
                  <button
                    type="button"
                    onClick={handleWatchGrandFinal}
                    className="btn btn-primary btn-card-cta"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Watch the Grand Final
                  </button>
                )}
                {isViewerChampion && (
                  <button
                    type="button"
                    disabled={copyingCard}
                    onClick={() => void handleShareChampCard()}
                    className="btn btn-secondary btn-sm"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    Champion Card
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 3. Player's Own Result Card (centered, same width & padding) */}
        <div
          className="card flex w-full flex-col items-center gap-1 rounded-2xl p-5 text-center"
          data-testid="cup-your-result-line"
        >
          <span className="text-sm font-extrabold text-ink">{yourResultLine}</span>
          <span className="font-mono text-xs font-bold text-ink-3" data-testid="cup-matches-played">
            {cup.joined
              ? `${viewerMatchesPlayed} ${viewerMatchesPlayed === 1 ? 'match' : 'matches'} played · `
              : ''}
            {cup.entrants.length} entered today
          </span>
        </div>

        {/* 4. Active Match Callout (centered) */}
        {statusChip === 'LIVE NOW' && activeMatch && (
          <div
            className="card flex w-full flex-col items-center gap-3 rounded-2xl border border-accent/40 p-5 text-center"
            data-testid="cup-next-match-card"
          >
            <div className="inline-flex items-center justify-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
              <Swords className="h-3.5 w-3.5 shrink-0" />
              <span>
                Your match · {activeMatch.roundLabel} (Bo{activeMatch.seriesFormat})
              </span>
            </div>
            <div className="flex max-w-full items-center justify-center gap-2">
              <span className="text-xs font-bold text-ink-2">vs</span>
              {activeOpp ? (
                <PlayerNameChip player={activeOpp} isSelf={false} isWinner={false} />
              ) : (
                <span className="font-mono text-xs font-bold text-ink-3">Waiting on feeder match</span>
              )}
            </div>
            <div className="font-mono text-xs font-semibold text-ink-2">
              Closes {formatLocalTimeWithZone(activeMatch.windowEndAt)} (
              {formatRemainingTimeShort(activeMatch.windowEndAt - nowMs)})
            </div>

            {activeMatchPlayable ? (
              <button
                type="button"
                disabled={startingMatch}
                onClick={() => onPlayMatch(activeMatch)}
                className="btn btn-primary btn-lg px-7"
                data-testid="cup-play-match-btn"
              >
                <Play className="h-4 w-4 fill-current" />
                {startingMatch ? 'Starting...' : 'Your match: Play'}
              </button>
            ) : viewerAlreadySubmittedActive ? (
              <span className="rounded-full bg-amber-500/15 px-3.5 py-1.5 font-mono text-xs font-extrabold text-amber-600 dark:text-amber-300">
                Ghost posted · Waiting on opponent
              </span>
            ) : (
              <span className="rounded-full bg-black/6 px-3.5 py-1.5 font-mono text-xs font-bold text-ink-2 dark:bg-white/8">
                Opens {formatLocalTimeWithZone(activeMatch.windowStartAt)}
              </span>
            )}
          </div>
        )}

        {/* 5. Simple Timeline for Today (centered) */}
        <div className="card w-full space-y-3 rounded-2xl p-5 text-center" data-testid="cup-timeline">
          <div className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-ink-3">
            Today&apos;s Cup Schedule (Local Time)
          </div>
          <div className="flex flex-wrap items-stretch justify-center gap-2">
            {timelineItems.map((item) => (
              <div
                key={item.key}
                className={`flex min-w-[120px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl border px-2.5 py-2 text-center ${
                  item.isCurrent
                    ? 'border-accent bg-accent/10'
                    : item.done
                      ? 'border-win/30 bg-win/6'
                      : 'border-line bg-white/60 dark:bg-[#1E1D1B]/60'
                }`}
              >
                <div className="flex items-center justify-center gap-1">
                  <span className="whitespace-nowrap font-mono text-[11px] font-extrabold text-ink">
                    {item.label}
                  </span>
                  {item.done && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-win" />}
                </div>
                <div className="whitespace-nowrap font-mono text-[10px] font-bold text-ink-2">
                  {item.timeLabel}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 6. Short 4-step "How the Cup works" */}
        <div className="card w-full rounded-2xl p-4 sm:p-5">
          <button
            type="button"
            aria-expanded={showHowItWorks}
            onClick={() => setShowHowItWorks((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between text-left"
            data-testid="cup-how-it-works-toggle"
          >
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider text-ink-2">
              <HelpCircle className="h-3.5 w-3.5 text-accent" />
              How the Cup works
            </span>
            <ChevronDown
              className={`h-4 w-4 text-ink-3 transition-transform ${showHowItWorks ? 'rotate-180' : ''}`}
            />
          </button>

          {showHowItWorks && (
            <ol className="mt-3 space-y-1.5 border-t border-line/70 pt-3 text-left text-xs leading-relaxed text-ink-2">
              <li>1. Click Join during Sign-ups to enter a random 4-player GSL group.</li>
              <li>2. Play each Bo3 match asynchronously anytime inside its round window.</li>
              <li>
                3. Top 2 from each group advance into{' '}
                <span className="whitespace-nowrap">single-elimination</span> playoffs.
              </li>
              <li>4. Win the Bo5 Grand Final to claim the Cup Trophy and Champion badge.</li>
            </ol>
          )}
        </div>

        {/* 7. Show full bracket button */}
        <button
          type="button"
          aria-expanded={showFullBracket}
          onClick={() => setShowFullBracket((v) => !v)}
          className="btn btn-secondary w-full justify-between"
          data-testid="cup-bracket-toggle"
        >
          <span className="inline-flex items-center gap-1.5">
            <Users className="h-4 w-4" />
            {showFullBracket ? 'Hide full bracket' : 'Show full bracket'}
          </span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${showFullBracket ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {/* Expanded Groups & Playoffs (side-by-side groups only on xl where room is ample) */}
      {showFullBracket && (
        <div className="space-y-5 pt-1">
          {cup.groups.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-center font-mono text-xs font-extrabold uppercase tracking-wider text-ink-2">
                Group Stage (GSL · Top 2 Advance)
              </h2>
              <div
                className={`grid grid-cols-1 gap-4 ${
                  cup.groups.length > 1 ? 'xl:grid-cols-2' : 'mx-auto max-w-2xl'
                }`}
                data-testid="cup-groups-grid"
              >
                {cup.groups.map((g) => (
                  <GslGroupCard
                    key={g.groupIndex}
                    group={g}
                    viewerId={viewerId}
                    onWatch={setWatchingMatch}
                  />
                ))}
              </div>
            </section>
          )}

          {playoffColumns.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-center font-mono text-xs font-extrabold uppercase tracking-wider text-ink-2">
                Playoffs ({cup.bracketSize}-Player{' '}
                <span className="whitespace-nowrap">Single-Elimination</span>)
              </h2>

                <div className="hidden overflow-x-auto pb-2 sm:block" data-testid="cup-desktop-bracket">
                  <div className="flex min-w-[680px] items-stretch gap-6">
                    {playoffColumns.map((col, colIdx) => {
                      const hasNext = colIdx < playoffColumns.length - 1;
                      return (
                        <div key={col.title} className="relative flex flex-1 flex-col">
                          <div className="mb-2 text-center font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                            {col.title}
                          </div>
                          <div className="flex flex-1 flex-col justify-around gap-3">
                            {col.matches.map((m) => (
                              <div key={m.matchId} className="relative flex items-center">
                                <div className="w-full">
                                  <BracketMatchCard
                                    match={m}
                                    viewerId={viewerId}
                                    onWatch={setWatchingMatch}
                                  />
                                </div>
                                {hasNext && (
                                  <span
                                    aria-hidden="true"
                                    className="pointer-events-none -right-6 hidden h-0.5 w-6 bg-line lg:absolute lg:block"
                                  />
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 sm:hidden" data-testid="cup-mobile-bracket">
                  <div className="flex gap-1 overflow-x-auto pb-1">
                    {playoffColumns.map((col, idx) => (
                      <button
                        key={col.title}
                        type="button"
                        onClick={() => {
                          setMobileRoundIdx(idx);
                          const el = mobileCarouselRef.current?.children[idx] as HTMLElement | undefined;
                          el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
                        }}
                        className={`shrink-0 rounded-full px-3 py-1 font-mono text-[11px] font-bold ${
                          mobileRoundIdx === idx
                            ? 'bg-accent text-[var(--color-accent-ink)]'
                            : 'subtile text-ink-2'
                        }`}
                      >
                        {col.title}
                      </button>
                    ))}
                  </div>

                  <div
                    ref={mobileCarouselRef}
                    className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2"
                  >
                    {playoffColumns.map((col) => (
                      <div key={col.title} className="w-[86%] shrink-0 snap-center space-y-2">
                        <div className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                          {col.title}
                        </div>
                        {col.matches.map((m) => (
                          <BracketMatchCard
                            key={m.matchId}
                            match={m}
                            viewerId={viewerId}
                            onWatch={setWatchingMatch}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
            </section>
          )}
        </div>
      )}

      {watchingMatch && (
        <CupWatchModal
          open={Boolean(watchingMatch)}
          match={watchingMatch}
          champion={cup.champion}
          onClose={() => setWatchingMatch(null)}
        />
      )}

      {profile && (
        <ShareCardModal
          open={shareOpen}
          previewUrl={shareUrl}
          statusMessage={shareStatus}
          copying={copyingCard}
          imageSpec={{
            resultKey: `cup-champ:${cup.dayKey}:${profile.userId}`,
            badge: '🏆 Daily Cup Champion',
            headline: profile.sprintPbMs ? formatMs(profile.sprintPbMs) : 'CHAMPION',
            subheadline: `${profile.username} won the Daily Cup`,
            stats: [{ label: 'Cup Wins', value: String((profile.cupWins ?? 0) || 1) }],
            shareText: `🏆 Won today's AtoZ Daily Cup (${cup.dayKey})!`,
            postUrl: todayPostUrl,
            richCardParams: {
              variant: 'cup',
              username: profile.username,
              avatarUrl: profile.avatarUrl,
              countryCode: profile.countryCode,
              challengeName: 'Daily Cup Champion',
              timeMs: profile.sprintPbMs,
              streak: profile.streak,
              cupWinsCount: (profile.cupWins ?? 0) || 1,
              postNumber,
              theme,
            },
          }}
          onCopyAgain={() => void handleShareChampCard()}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
