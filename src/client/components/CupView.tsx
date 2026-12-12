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
  Ghost,
  HelpCircle,
  Play,
  RefreshCw,
  Share2,
  Swords,
  Trophy,
  Users,
  XCircle,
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
  isCupMatchPlayableNow,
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
import { CountryFlag } from './CountryFlag';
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
  onPlay,
}: {
  match: CupMatch;
  viewerId: string | null;
  onWatch: (m: CupMatch) => void;
  onPlay?: ((m: CupMatch) => void) | undefined;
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
  const playableNow = Boolean(onPlay && isCupMatchPlayableNow(match, viewerId));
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
        if (playableNow && onPlay) onPlay(match);
        else if (watchable) onWatch(match);
      }}
      className={`rounded-2xl border p-2.5 transition ${
        playableNow || watchable ? 'cursor-pointer hover:border-accent' : ''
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
          ) : playableNow ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPlay?.(match);
              }}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 font-mono text-[9.5px] font-extrabold text-[var(--color-accent-ink)]"
              data-testid="cup-match-inline-play-btn"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              Play
            </button>
          ) : isWaiting ? (
            <span className="inline-flex shrink-0 items-center rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[9.5px] font-extrabold text-amber-600 dark:text-amber-300">
              Waiting
            </span>
          ) : (
            <span
              className="shrink-0 font-mono text-[9px] font-bold text-ink-3"
              data-testid="cup-match-window-time"
            >
              {match.p1 && match.p2 ? `Ready · Bo${match.seriesFormat}` : `TBD · Bo${match.seriesFormat}`}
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
            <span>
              {match.p1 && match.p2
                ? !match.p1.isBot && !match.p2.isBot
                  ? 'Human Ghost'
                  : `Async Bo${match.seriesFormat}`
                : 'Awaiting'}
            </span>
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
  onPlay,
}: {
  group: CupGroup;
  viewerId: string | null;
  onWatch: (m: CupMatch) => void;
  onPlay?: ((m: CupMatch) => void) | undefined;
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
          <BracketMatchCard
            key={m.matchId}
            match={m}
            viewerId={viewerId}
            onWatch={onWatch}
            onPlay={onPlay}
          />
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
  const [showAllStandings, setShowAllStandings] = useState(false);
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
  const activeMatchPlayable = isCupMatchPlayableNow(activeMatch, viewerId);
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
  const humanEntrantsTotal =
    cup.humanEntrantCount ?? cup.entrants.filter((e) => !e.isBot).length;
  const standingsRows = cup.dailyStandings ?? [];

  const viewerInGroupsElim = Boolean(
    cup.joined && viewerId && cup.groups.some((g) => g.eliminatedUserIds.includes(viewerId))
  );
  const viewerInPlayoffs = Boolean(
    cup.joined &&
      viewerId &&
      cup.playoffMatches.some((m) => m.p1?.userId === viewerId || m.p2?.userId === viewerId)
  );
  const viewerInSemisOrQf = Boolean(
    cup.joined &&
      viewerId &&
      cup.playoffMatches.some(
        (m) => m.roundKind !== 'final' && (m.p1?.userId === viewerId || m.p2?.userId === viewerId)
      )
  );
  const viewerElimInPlayoffs = Boolean(
    cup.joined &&
      viewerId &&
      cup.playoffMatches.some(
        (m) =>
          m.roundKind !== 'final' &&
          m.status === 'finished' &&
          m.winnerUserId &&
          m.winnerUserId !== viewerId &&
          (m.p1?.userId === viewerId || m.p2?.userId === viewerId)
      )
  );
  const viewerInFinal = Boolean(
    cup.joined &&
      viewerId &&
      (activeMatch?.roundKind === 'final' ||
        finalMatch?.p1?.userId === viewerId ||
        finalMatch?.p2?.userId === viewerId)
  );
  const viewerWonCup = Boolean(cup.joined && viewerId && cup.champion?.userId === viewerId);
  const viewerLostFinal = Boolean(
    cup.joined &&
      viewerId &&
      finalMatch?.status === 'finished' &&
      finalMatch.winnerUserId &&
      finalMatch.winnerUserId !== viewerId &&
      (finalMatch.p1?.userId === viewerId || finalMatch.p2?.userId === viewerId)
  );
  const timelineItems = [
    {
      key: 'joining',
      label: '1. Join Field',
      detail: cup.joined ? 'Entered' : 'Open anytime',
      done: cup.joined,
      eliminated: false,
      isCurrent: !cup.joined,
    },
    {
      key: 'groups',
      label: '2. Groups',
      detail: viewerInGroupsElim
        ? 'Eliminated'
        : viewerInPlayoffs || viewerWonCup
          ? 'Qualified'
          : 'GSL Bo3',
      done: Boolean(cup.joined && (viewerInPlayoffs || viewerWonCup)),
      eliminated: viewerInGroupsElim,
      isCurrent:
        cup.joined &&
        !cup.champion &&
        !cup.viewerEliminated &&
        Boolean(
          activeMatch &&
            (activeMatch.roundKind === 'group-open' ||
              activeMatch.roundKind === 'group-winners' ||
              activeMatch.roundKind === 'group-elim' ||
              activeMatch.roundKind === 'group-decider')
        ),
    },
    {
      key: 'playoffs',
      label: '3. Playoffs',
      detail: viewerElimInPlayoffs
        ? 'Eliminated'
        : cup.bracketSize === 16
          ? 'R16–SF Bo3'
          : cup.bracketSize >= 8
            ? 'QF / SF Bo3'
            : 'Semis Bo3',
      done: Boolean(viewerInFinal || viewerWonCup),
      eliminated: viewerElimInPlayoffs,
      isCurrent:
        cup.joined &&
        !cup.champion &&
        !cup.viewerEliminated &&
        viewerInSemisOrQf &&
        activeMatch?.roundKind !== 'final',
    },
    {
      key: 'final',
      label: '4. Grand Final',
      detail: viewerWonCup ? 'Champion' : viewerLostFinal ? 'Runner-up' : 'Bo5 Crown',
      done: viewerWonCup,
      eliminated: viewerLostFinal,
      isCurrent: cup.joined && !cup.champion && activeMatch?.roundKind === 'final',
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3.5 px-2 pt-2 pb-16 sm:px-4 sm:pt-3 sm:pb-14">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3.5">
        {/* Centered Daily Cup Header */}
        <div className="flex flex-col items-center gap-1.5 text-center" data-testid="cup-header">
          <div className="eyebrow">Async Ghost Tournament · {cup.dayKey}</div>
          <h1 className="flex items-center justify-center gap-2 text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            <Trophy className="h-5 w-5 shrink-0 text-amber-500" />
            <span>Daily Cup</span>
          </h1>
          <div className="mt-0.5 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
            <span
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-extrabold sm:px-3 sm:py-1 sm:text-xs ${statusChipCls}`}
              data-testid="cup-status-chip"
            >
              {statusChip}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-line bg-white/70 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 dark:bg-[#1E1D1B] sm:px-2.5 sm:py-1 sm:text-[11px]">
              <Users className="h-3 w-3 text-accent" />
              {humanEntrantsTotal} {humanEntrantsTotal === 1 ? 'contender' : 'contenders'} today
            </span>
            {onExplain && (
              <button
                type="button"
                onClick={onExplain}
                className="subtile inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent sm:h-7 sm:w-7"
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
              className="btn btn-ghost btn-sm shrink-0 px-1.5 sm:px-2"
              aria-label="Refresh Cup"
              title="Refresh Cup standings"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
          {cup.yesterdayChampion && (
            <div className="font-mono text-[11px] font-bold text-ink-3">
              Yesterday&apos;s Crown: {cup.yesterdayChampion.isBot ? '🤖 ' : '🏆 '}
              <span className="text-ink-2">{cup.yesterdayChampion.username}</span>
            </div>
          )}
        </div>

        {/* 1A. Ready Active Match Hero Card (shown first whenever viewer has an active playable Cup match!) */}
        {cup.joined && activeMatch && (
          <div
            className="glass-bezel w-full"
            data-testid="cup-next-match-card"
          >
            <div className="glass-chamber dot-matrix flex flex-col items-center gap-3.5 p-5 text-center">
              <div className="inline-flex items-center justify-center gap-1.5 rounded-full border border-accent/35 bg-accent/12 px-3 py-1 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                <Swords className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {activeMatch.roundLabel} · Best of {activeMatch.seriesFormat}
                </span>
              </div>

              <div className="flex max-w-full flex-wrap items-center justify-center gap-2.5">
                <span className="rounded-lg bg-accent/12 px-2.5 py-1 font-mono text-xs font-extrabold text-accent">
                  YOU
                </span>
                <span className="font-mono text-xs font-extrabold text-ink-3">VS</span>
                {activeOpp ? (
                  <div className="subtile flex items-center gap-1.5 rounded-xl px-2.5 py-1">
                    <PlayerNameChip player={activeOpp} isSelf={false} isWinner={false} />
                  </div>
                ) : (
                  <span className="font-mono text-xs font-bold text-ink-3">Waiting on feeder match</span>
                )}
              </div>

              {activeOpp && (
                <div className="subtile flex max-w-md items-center gap-2 rounded-xl px-3.5 py-2 text-left text-xs font-medium text-ink-2">
                  {activeOpp.isBot ? (
                    <>
                      <Bot className="h-4 w-4 shrink-0 text-amber-500" />
                      <span>
                        <strong className="text-ink">Calibrated Cup Bot:</strong> Race the{' '}
                        {activeMatch.roundLabel} Ghost now. Win to advance immediately &amp; lock
                        your real splits for rivals.
                      </span>
                    </>
                  ) : (
                    <>
                      <Ghost className="h-4 w-4 shrink-0 text-accent" />
                      <span>
                        <strong className="text-ink">Live Human Contender Ghost:</strong> You&apos;re
                        racing <strong className="text-ink">{activeOpp.username}</strong>&apos;s real
                        recorded Today Cup run lane-by-lane!
                      </span>
                    </>
                  )}
                </div>
              )}

              {activeMatchPlayable ? (
                <button
                  type="button"
                  disabled={startingMatch}
                  onClick={() => onPlayMatch(activeMatch)}
                  className="btn btn-primary btn-lg w-full max-w-xs px-7"
                  data-testid="cup-play-match-btn"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {startingMatch ? 'Starting Series...' : `Play ${activeMatch.roundLabel}`}
                </button>
              ) : viewerAlreadySubmittedActive ? (
                <span className="rounded-full bg-amber-500/15 px-3.5 py-1.5 font-mono text-xs font-extrabold text-amber-600 dark:text-amber-300">
                  Ghost posted · Advancing bracket
                </span>
              ) : (
                <span className="rounded-full bg-black/6 px-3.5 py-1.5 font-mono text-xs font-bold text-ink-2 dark:bg-white/8">
                  Awaiting bracket slot
                </span>
              )}
            </div>
          </div>
        )}

        {/* 1B. Open Join / Tomorrow Countdown Card */}
        {!cup.joined && (
          <div className="glass-bezel w-full" data-testid="cup-next-card">
            <div className="glass-chamber dot-matrix flex flex-col items-center gap-3.5 p-5 text-center">
              <div className="inline-flex items-center justify-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                <span>Today&apos;s Cup · Open 24 Hours</span>
              </div>
              <div className="text-lg font-extrabold leading-snug text-ink sm:text-xl">
                {cup.defendingChampion
                  ? `Target Crown: ${cup.defendingChampion.username}${
                      cup.defendingChampion.bestSplitMs
                        ? ` (${formatMs(cup.defendingChampion.bestSplitMs)})`
                        : ''
                    }`
                  : humanEntrantsTotal === 0
                    ? "Be today's first Cup contender — claim #1"
                    : `${humanEntrantsTotal} contenders competing today`}
              </div>
              <p className="max-w-md text-xs font-medium leading-relaxed text-ink-2">
                Enter a{' '}
                {cup.groups.length > 0 ? cup.groups.length * 4 : cup.bracketSize * 2}-player GSL
                bracket (auto-scales 8 → 16 → 32 slots as contenders join · no player cap) with{' '}
                <span className="whitespace-nowrap">single-elimination</span> playoffs anytime today.
                Race real contenders&apos; keystroke Ghosts + calibrated bots with zero round locks.
              </p>

              <div className="flex flex-col items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={joining}
                  onClick={loggedIn ? onJoinCup : onRequireLogin}
                  className="btn btn-primary btn-lg px-7"
                  data-testid="cup-join-btn"
                >
                  <Trophy className="h-4 w-4" />
                  {!loggedIn ? 'Log in to Join' : joining ? 'Building Bracket...' : "Join Today's Cup"}
                </button>
                <span className="font-mono text-[11px] font-bold text-ink-3">
                  Resets at {nextCupLocalStart} ({nextCupCountdown})
                </span>
              </div>
            </div>
          </div>
        )}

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
                {botsWonCup ? 'Cup Bot Won Your Bracket' : "Bracket Champion"}
              </div>
              <div className="text-base font-extrabold text-ink sm:text-lg">
                {botsWonCup
                  ? `${cup.champion?.username ?? 'Cup Bot'} took the bracket`
                  : `🏆 ${cup.champion?.username ?? 'Champion'}`}
              </div>
              {finalBestMs !== null && (
                <div className="font-mono text-xs font-bold text-ink-2">
                  Grand Final best split: {formatMs(finalBestMs)}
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

        {/* 3. Player's Own Result / Progress Card */}
        <div
          className="card flex w-full flex-col items-center gap-1.5 rounded-2xl p-4 text-center sm:p-5"
          data-testid="cup-your-result-line"
        >
          <span className="text-sm font-extrabold text-ink">{yourResultLine}</span>
          <span className="font-mono text-xs font-bold text-ink-3" data-testid="cup-matches-played">
            {cup.joined
              ? `${viewerMatchesPlayed} ${viewerMatchesPlayed === 1 ? 'series' : 'series'} played · `
              : ''}
            {cup.phaseLabel}
          </span>
        </div>

        {/* 4. Tournament Progress Stepper + Tomorrow Reset Reminder */}
        <div className="card w-full space-y-3 rounded-2xl p-4 sm:p-5" data-testid="cup-timeline">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-ink-3">
              Your Bracket Path
            </span>
            <span className="font-mono text-[10px] font-bold text-ink-3">
              Next Cup in {nextCupCountdown} ({nextCupLocalStart})
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {timelineItems.map((item) => (
              <div
                key={item.key}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border px-2.5 py-2 text-center ${
                  item.isCurrent
                    ? 'border-accent bg-accent/10'
                    : item.done
                      ? 'border-win/35 bg-win/8'
                      : item.eliminated
                        ? 'border-rose-400/35 bg-rose-500/8'
                        : 'border-line bg-white/60 dark:bg-[#1E1D1B]/60'
                }`}
              >
                <div className="flex items-center justify-center gap-1">
                  <span className="whitespace-nowrap font-mono text-[11px] font-extrabold text-ink">
                    {item.label}
                  </span>
                  {item.done && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-win" />}
                  {item.eliminated && <XCircle className="h-3.5 w-3.5 shrink-0 text-danger" />}
                </div>
                <div
                  className={`whitespace-nowrap font-mono text-[10px] font-bold ${
                    item.eliminated ? 'text-danger' : item.done ? 'text-win' : 'text-ink-2'
                  }`}
                >
                  {item.detail}
                </div>
              </div>
            ))}
          </div>

          {cup.joined && (
            <div className="flex flex-col items-center gap-1.5 border-t border-line/60 pt-2.5 text-center">
              <button
                type="button"
                disabled={remindBusy}
                onClick={() => void handleToggleRemind()}
                className={`btn btn-sm px-4 ${remindedNext ? 'btn-secondary' : 'btn-ghost'}`}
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
                    {remindBusy ? 'Checking...' : 'Remind me for tomorrow’s Cup'}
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
            </div>
          )}
        </div>

        {/* 5. Today's Real Human Contenders Standings */}
        {standingsRows.length > 0 && (
          <div
            className="card w-full space-y-2.5 rounded-2xl p-4 sm:p-5"
            data-testid="cup-daily-standings"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-ink-2">
                <Crown className="h-3.5 w-3.5 text-amber-500" />
                Today&apos;s Cup Contenders
              </span>
              <span className="font-mono text-[10px] font-bold text-ink-3">
                Ranked by Stage &amp; Best Split
              </span>
            </div>
            <div className="space-y-1.5">
              {(() => {
                const limit = showAllStandings ? 50 : 10;
                const topSlice = standingsRows.slice(0, limit);
                const viewerRowOutside =
                  !topSlice.some((r) => r.isCurrentUser)
                    ? standingsRows.find((r) => r.isCurrentUser) ?? null
                    : null;
                const visibleRows = viewerRowOutside ? [...topSlice, viewerRowOutside] : topSlice;
                return visibleRows.map((row, idx) => {
                  const isPinnedSelf = Boolean(viewerRowOutside && idx === visibleRows.length - 1);
                  return (
                    <div key={row.userId}>
                      {isPinnedSelf && (
                        <div className="py-0.5 text-center font-mono text-[10px] font-bold text-ink-3">
                          ··· your position out of {humanEntrantsTotal} contenders ···
                        </div>
                      )}
                      <div
                        className={`subtile flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs ${
                          row.isCurrentUser ? 'border border-accent bg-accent/10' : ''
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="min-w-6 shrink-0 font-mono text-[11px] font-extrabold text-amber-600 dark:text-amber-300">
                            #{row.rank}
                          </span>
                          <CountryFlag code={row.countryCode} size="inline" />
                          <span className="min-w-0 truncate whitespace-nowrap font-bold text-ink">
                            {row.username}
                          </span>
                          {row.isChampion && (
                            <span className="shrink-0 rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-amber-600 dark:text-amber-300">
                              CHAMP
                            </span>
                          )}
                          {row.isCurrentUser && (
                            <span className="shrink-0 rounded bg-accent/15 px-1 py-0.5 font-mono text-[9px] font-extrabold text-accent">
                              YOU
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-bold sm:gap-2.5">
                          <span className="text-ink-2">{row.stageLabel}</span>
                          <span className="hidden text-ink-3 sm:inline">
                            {row.wins}–{row.losses}
                          </span>
                          <span className="min-w-[44px] text-right font-extrabold text-ink">
                            {row.bestSplitMs !== null ? formatMs(row.bestSplitMs) : '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
            {standingsRows.length > 10 && (
              <button
                type="button"
                onClick={() => setShowAllStandings((v) => !v)}
                className="btn btn-secondary btn-sm w-full"
                data-testid="cup-standings-expand-btn"
              >
                {showAllStandings
                  ? 'Show Top 10'
                  : `Show Top ${Math.min(50, standingsRows.length)} (${humanEntrantsTotal} total)`}
              </button>
            )}
          </div>
        )}

        {/* 6. Clear 4-step "How Ghost Cup Works" */}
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
              How Async Ghost Cup Works
            </span>
            <ChevronDown
              className={`h-4 w-4 text-ink-3 transition-transform ${showHowItWorks ? 'rotate-180' : ''}`}
            />
          </button>

          {showHowItWorks && (
            <ol className="mt-3 space-y-1.5 border-t border-line/70 pt-3 text-left text-xs leading-relaxed text-ink-2">
              <li>
                1. Click Join anytime today to seed into a fresh 4-player GSL group alongside
                today&apos;s real contenders and calibrated Cup Bots.
              </li>
              <li>
                2. Play every Best-of-3 match asynchronously — human rivals replay their{' '}
                <strong>real server-recorded keystroke Ghosts</strong> live in the lane beside you.
              </li>
              <li>
                3. Zero waiting locks: advance immediately into{' '}
                <span className="whitespace-nowrap">single-elimination</span> playoffs as soon as
                your group resolves.
              </li>
              <li>
                4. Win the Best-of-5 Grand Final to claim the Trophy, update Today&apos;s Contenders
                Standings, and lock your Ghost for challengers to beat.
              </li>
            </ol>
          )}
        </div>

        {/* 7. Show full bracket button (only once bracket is populated) */}
        {(cup.joined || cup.groups.length > 0 || cup.playoffMatches.length > 0) && (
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
        )}
      </div>

      {/* Expanded Groups & Playoffs (side-by-side groups only on xl where room is ample) */}
      {showFullBracket && (cup.joined || cup.groups.length > 0 || cup.playoffMatches.length > 0) && (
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
                    onPlay={onPlayMatch}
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
                  <div
                    className={`flex items-stretch ${
                      playoffColumns.length >= 4 ? 'min-w-[880px] gap-5' : 'min-w-[680px] gap-6'
                    }`}
                  >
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
                                    onPlay={onPlayMatch}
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
                            onPlay={onPlayMatch}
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
