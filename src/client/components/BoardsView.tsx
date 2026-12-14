import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Crown,
  Flame,
  Globe,
  Home,
  MapPin,
  Medal,
  RefreshCw,
  Swords,
  Trophy,
  Zap,
} from 'lucide-react';
import { CONTINENTS, COUNTRIES, getCountryByCode } from '../../shared/countries';
import { TIERS, formatPlacementLabel, getTierInfo, isPlaced } from '../../shared/elo';
import type {
  BoardTabId,
  ContinentCode,
  CupSummary,
  LeaderboardResponse,
  LeaderboardRow,
  LivePulseData,
  PlayerProfile,
  RankedStanding,
  RankingScope,
} from '../../shared/types';
import { apiClient } from '../engine/apiClient';
import { AvatarBadge, AvatarCircle } from './AvatarBadge';
import { CountryFlag } from './CountryFlag';
import { TierBadge } from './TierBadge';

type TopTab = 'daily' | 'weekly' | 'ranked' | 'records';

type BoardsViewProps = {
  boards: Record<BoardTabId, LeaderboardResponse>;
  cupSummary?: CupSummary | undefined;
  livePulse?: LivePulseData | null | undefined;
  dayKey: string;
  profile: PlayerProfile | null;
  rankedStanding: RankedStanding | null;
  initialTab?: TopTab | undefined;
  onRefresh?: (() => void) | undefined;
  refreshing?: boolean | undefined;
  onBack?: (() => void) | undefined;
  onHome?: (() => void) | undefined;
  archiveDateLabel?: string | undefined;
  onPlayToday?: (() => void) | undefined;
  onExplain?: (() => void) | undefined;
};

function rowAccent(rank: number, isCurrentUser: boolean): string {
  if (rank === 1) {
    return 'border-amber-300/80 bg-amber-50/75 dark:border-amber-400/35 dark:bg-amber-500/12';
  }
  if (rank === 2) {
    return 'border-slate-300/90 bg-slate-100/75 dark:border-slate-400/30 dark:bg-slate-400/10';
  }
  if (rank === 3) {
    return 'border-orange-300/80 bg-orange-50/70 dark:border-orange-400/30 dark:bg-orange-500/10';
  }
  if (isCurrentUser) {
    return 'border-accent/40 bg-[#EEF0FF] dark:border-[#EBA87B]/40 dark:bg-[#2A2521]';
  }
  return 'border-transparent bg-white/80 dark:bg-[#22201D]';
}

function LeaderboardRowCard({
  row,
  isRanked,
  rowRef,
}: {
  row: LeaderboardRow;
  isRanked: boolean;
  rowRef?: ((el: HTMLDivElement | null) => void) | undefined;
}) {
  const country = getCountryByCode(row.countryCode);
  const wins = row.rankedWins ?? 0;
  const losses = row.rankedLosses ?? 0;
  const totalGames = wins + losses;
  const placed = isPlaced(totalGames);
  const winPct = totalGames > 0 ? Math.round((wins / totalGames) * 100) : 0;
  const tierInfo = getTierInfo(row.rating);

  return (
    <div
      ref={rowRef}
      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm transition ${rowAccent(
        row.rank,
        row.isCurrentUser
      )}`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={`inline-flex w-7 shrink-0 items-center justify-center font-mono text-xs font-extrabold ${
            row.rank === 1
              ? 'text-amber-600 dark:text-amber-300'
              : row.rank === 2
                ? 'text-slate-500 dark:text-slate-300'
                : row.rank === 3
                  ? 'text-orange-600 dark:text-orange-300'
                  : 'text-ink-3'
          }`}
        >
          #{row.rank}
        </span>

        {isRanked && <CountryFlag code={country.code} size="inline" />}

        <AvatarBadge username={row.username} avatarUrl={row.avatarUrl} size="xs" />

        {row.isCurrentUser && (
          <span className="shrink-0 whitespace-nowrap rounded-full bg-accent/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-accent">
            YOU
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {isRanked && (
          <>
            <span className="hidden font-mono text-[11px] font-semibold text-ink-2 sm:inline">
              {wins}–{losses} ({winPct}%)
            </span>
            {placed ? (
              <span className="hidden sm:inline-flex">
                <TierBadge tier={tierInfo.tier.name} size="xs" labelOverride={tierInfo.label} />
              </span>
            ) : (
              <span className="inline-flex shrink-0 whitespace-nowrap rounded-full border border-line bg-black/5 px-1.5 py-0.5 font-mono text-[9.5px] leading-none font-bold text-ink-3 dark:bg-white/8">
                {formatPlacementLabel(totalGames)}
              </span>
            )}
            <span className="text-ink-3" aria-hidden="true">·</span>
          </>
        )}

        <span className="shrink-0 whitespace-nowrap font-mono text-xs font-extrabold text-ink sm:text-sm">
          {isRanked ? `${row.rating} Elo` : row.displayValue}
        </span>
      </div>
    </div>
  );
}

function RankedPodium({ rows }: { rows: LeaderboardRow[] }) {
  if (rows.length === 0) return null;
  const slots: Array<{ player: LeaderboardRow | null; rankNum: 1 | 2 | 3 }> = [
    { player: rows[1] ?? null, rankNum: 2 },
    { player: rows[0] ?? null, rankNum: 1 },
    { player: rows[2] ?? null, rankNum: 3 },
  ];

  return (
    <div className="grid grid-cols-3 items-end gap-2 sm:gap-4">
      {slots.map(({ player, rankNum }) => {
        const first = rankNum === 1;
        if (!player) {
          return (
            <div
              key={`empty-${rankNum}`}
              className="flex flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-line bg-white/40 px-2 py-4 text-center opacity-70 dark:bg-[#1E1D1B]/60"
            >
              <span className="font-mono text-[10px] font-extrabold text-ink-3">#{rankNum}</span>
              <span className="text-[11px] font-semibold text-ink-3">Open</span>
            </div>
          );
        }
        return (
          <div
            key={player.userId}
            className={`flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border px-2 text-center ${
              first
                ? 'border-amber-300 bg-gradient-to-b from-amber-50 to-white py-4 shadow-md dark:border-[#EBA87B]/45 dark:from-[#2B241D] dark:to-[#1E1D1B]'
                : 'border-line bg-white/85 py-3 dark:bg-[#22201D]'
            }`}
          >
            {/* 1. Crown / Medal icon */}
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-white/80 shadow-xs dark:border-[#1E1D1B] ${
                first
                  ? 'bg-amber-400 text-amber-950'
                  : rankNum === 2
                    ? 'bg-slate-200 text-slate-800'
                    : 'bg-orange-300 text-orange-950'
              }`}
            >
              {first ? (
                <Crown className="h-3.5 w-3.5" />
              ) : rankNum === 2 ? (
                <Trophy className="h-3.5 w-3.5" />
              ) : (
                <Medal className="h-3.5 w-3.5" />
              )}
            </div>

            {/* 2. Rank badge */}
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-extrabold leading-none ${
                first
                  ? 'bg-amber-400/20 text-amber-700 dark:text-amber-300'
                  : 'bg-black/5 text-ink-2 dark:bg-white/8'
              }`}
            >
              #{rankNum}
            </span>

            {/* 3. Flag + Avatar + Name (full username without ellipsis) */}
            <div className="flex w-full min-w-0 flex-wrap items-center justify-center gap-1">
              <CountryFlag code={player.countryCode} size="podium" />
              <AvatarCircle
                username={player.username}
                avatarUrl={player.avatarUrl}
                size="xs"
              />
              <span className="min-w-0 max-w-full break-all text-center text-[11px] font-bold leading-tight text-ink sm:break-words sm:text-xs">
                {player.username}
              </span>
            </div>

            {/* 4. Elo */}
            <div className="font-mono text-xs font-extrabold text-accent">
              {player.rating} Elo
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function BoardsView({
  boards,
  cupSummary,
  livePulse,
  dayKey,
  profile,
  rankedStanding,
  initialTab = 'daily',
  onRefresh,
  refreshing = false,
  onBack,
  onHome,
  archiveDateLabel,
  onPlayToday,
  onExplain,
}: BoardsViewProps) {
  const [topTab, setTopTab] = useState<TopTab>(initialTab);
  const [dailySub, setDailySub] = useState<'today-solo' | 'today-1v1' | 'today-twist' | 'today-troll'>('today-solo');
  const [recordsSub, setRecordsSub] = useState<'sprint' | 'wins' | 'cup-wins'>('sprint');
  const [winsWindow, setWinsWindow] = useState<'wins-today' | 'wins-month'>('wins-today');

  const userCountry = getCountryByCode(profile?.countryCode);
  const [scope, setScope] = useState<RankingScope>('world');
  const [continentFilter, setContinentFilter] = useState<ContinentCode>(userCountry.continentCode);
  const [countryFilter, setCountryFilter] = useState<string>(userCountry.code);
  const [scopedRanked, setScopedRanked] = useState<LeaderboardResponse | null>(null);
  const [loadingScope, setLoadingScope] = useState(false);
  const [userRowEl, setUserRowEl] = useState<HTMLDivElement | null>(null);
  const [userRowOnScreen, setUserRowOnScreen] = useState(false);

  useEffect(() => {
    if (!userRowEl || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const rootMargin =
      typeof window !== 'undefined' && window.innerWidth < 640 ? '0px 0px -68px 0px' : '0px';
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setUserRowOnScreen(Boolean(entry?.isIntersecting));
      },
      { threshold: 0.3, rootMargin }
    );
    observer.observe(userRowEl);
    return () => {
      observer.disconnect();
    };
  }, [userRowEl]);

  useEffect(() => {
    if (topTab !== 'ranked' || scope === 'world') {
      return;
    }
    let active = true;
    const filter = scope === 'continent' ? continentFilter : countryFilter;
    void Promise.resolve().then(() => {
      if (!active) return;
      setLoadingScope(true);
      return apiClient
        .getScopedBoard({ tab: 'ranked', dayKey, scope, filter })
        .then((res) => {
          if (active) setScopedRanked(res);
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setLoadingScope(false);
        });
    });
    return () => {
      active = false;
    };
  }, [topTab, scope, continentFilter, countryFilter, dayKey]);

  const activeBoard: LeaderboardResponse =
    topTab === 'daily'
      ? boards[dailySub]
      : topTab === 'ranked'
        ? scope === 'world'
          ? boards.ranked
          : scopedRanked ?? boards.ranked
        : recordsSub === 'sprint'
          ? boards.sprint
          : recordsSub === 'cup-wins'
            ? boards['cup-wins']
            : boards[winsWindow];

  const isRankedTab = topTab === 'ranked';
  const currentUserInVisibleList = Boolean(
    activeBoard.currentUserRow &&
      activeBoard.rows.some((r) => r.userId === activeBoard.currentUserRow?.userId)
  );
  const showDuplicateSafeUserBar =
    Boolean(activeBoard.currentUserRow) && (!currentUserInVisibleList || !userRowOnScreen);

  const playerMatches = (profile?.rankedWins ?? 0) + (profile?.rankedLosses ?? 0);
  const playerPlaced = isPlaced(playerMatches);
  const playerElo = profile?.rating ?? 1000;
  const playerTier = getTierInfo(playerElo);

  const selectedCountryName = getCountryByCode(countryFilter).name;
  const emptyMessage =
    topTab === 'ranked' && scope === 'country'
      ? `No one from ${selectedCountryName} yet. Be the first.`
      : topTab === 'ranked' && scope === 'continent'
        ? `No ranked players in ${CONTINENTS.find((c) => c.code === continentFilter)?.name ?? continentFilter} yet. Be the first.`
        : 'No scores posted yet — be the first!';

  return (
    <div
      className="flex w-full flex-col gap-3 px-2 pt-2 sm:px-2 sm:pt-3"
      data-testid={archiveDateLabel ? 'final-boards-view' : 'boards-view'}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="btn btn-ghost btn-sm px-2 text-xs"
              aria-label="Back"
              data-testid="nav-back-btn"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
          )}
          {onHome && (
            <button
              type="button"
              onClick={onHome}
              className="btn btn-ghost btn-sm px-2 text-xs"
              aria-label="Home"
              data-testid="nav-home-btn"
            >
              <Home className="h-3.5 w-3.5" />
              Home
            </button>
          )}
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-accent" />
            <h1 className="text-lg font-extrabold tracking-tight text-ink sm:text-xl">
              {archiveDateLabel ? `Final Boards · ${archiveDateLabel}` : 'Rankings'}
            </h1>
            {onExplain && !archiveDateLabel && (
              <button
                type="button"
                onClick={onExplain}
                className="subtile inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                aria-label="What is Rankings?"
                title="What is Rankings?"
                data-testid="rankings-view-help-btn"
              >
                ?
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="btn btn-ghost btn-sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
          {onPlayToday && (
            <button
              type="button"
              onClick={onPlayToday}
              className="btn btn-primary btn-sm"
              data-testid="final-boards-play-today-btn"
            >
              Play today&apos;s challenge
            </button>
          )}
        </div>
      </div>

      {/* 4 Top Tabs: Daily | Weekly | Ranked | Records */}
      <div className="grid grid-cols-4 gap-1 rounded-2xl border border-line bg-white/70 p-1 dark:bg-[#1A1917]">
        {(
          [
            { id: 'daily', label: 'Daily' },
            { id: 'weekly', label: 'Weekly' },
            { id: 'ranked', label: 'Ranked' },
            { id: 'records', label: 'Records' },
          ] as Array<{ id: TopTab; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTopTab(t.id)}
            data-testid={`boards-tab-${t.id}`}
            className={`cursor-pointer rounded-xl py-2 text-xs font-extrabold transition ${
              topTab === t.id
                ? 'bg-accent text-[var(--color-accent-ink)] shadow-xs'
                : 'text-ink-2 hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Weekly Speed League Panel */}
      {topTab === 'weekly' && (
        <div className="space-y-3" data-testid="weekly-league-panel">
          <div className="card flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3.5">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                <Flame className="h-3.5 w-3.5" />
                Weekly Speed League · {livePulse?.weekKey ?? 'This Week'}
              </div>
              <p className="text-xs font-medium text-ink-2">
                Mon–Sun UTC · Fastest daily runs score points. Top 3 earn Promotion Zone. Resets Monday.
              </p>
            </div>
            {livePulse && livePulse.runsToday > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1 font-mono text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {livePulse.runsToday.toLocaleString()} runs today
              </span>
            )}
          </div>

          <div className="glass-bezel">
            <div className="glass-chamber space-y-1.5 p-3 sm:p-4">
              {!livePulse || livePulse.weeklyLeagueTop10.length === 0 ? (
                <div className="py-8 text-center text-sm font-semibold text-ink-2">
                  No weekly league scores posted yet — finish a Daily Solo or 1v1 run to claim #1!
                </div>
              ) : (
                livePulse.weeklyLeagueTop10.map((entry) => {
                  const isYou = Boolean(profile && entry.userId === profile.userId);
                  const inPromoZone = entry.rank <= 3;
                  return (
                    <div
                      key={entry.userId}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm transition ${rowAccent(
                        entry.rank,
                        isYou
                      )}`}
                      data-testid={`weekly-league-row-${entry.rank}`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`inline-flex w-7 shrink-0 items-center justify-center font-mono text-xs font-extrabold ${
                            entry.rank === 1
                              ? 'text-amber-600 dark:text-amber-300'
                              : entry.rank === 2
                                ? 'text-slate-500 dark:text-slate-300'
                                : entry.rank === 3
                                  ? 'text-orange-600 dark:text-orange-300'
                                  : 'text-ink-3'
                          }`}
                        >
                          #{entry.rank}
                        </span>
                        <CountryFlag code={entry.countryCode} size="inline" />
                        <AvatarBadge username={entry.username} size="xs" />
                        {isYou && (
                          <span className="shrink-0 whitespace-nowrap rounded-full bg-accent/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-accent">
                            YOU
                          </span>
                        )}
                        {inPromoZone && (
                          <span className="hidden shrink-0 whitespace-nowrap rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-extrabold uppercase text-emerald-700 sm:inline-flex dark:text-emerald-300">
                            PROMO
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5 font-mono text-xs">
                        <span className="hidden text-[11px] font-semibold text-ink-2 sm:inline">
                          {entry.runs} {entry.runs === 1 ? 'run' : 'runs'}
                        </span>
                        <span className="font-extrabold text-ink">
                          {entry.displayBest}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Daily Top-3 Summary Boxes (moved from Today to keep Today clean) */}
      {topTab === 'daily' && !archiveDateLabel && (
        <div
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
          data-testid="rankings-top3-grid"
        >
          {(
            [
              {
                id: 'today-solo' as const,
                label: 'Solo Top 3',
                icon: Trophy,
                accentClass: 'text-accent',
                rows: boards['today-solo'].rows.slice(0, 3),
                empty: 'No solo runs yet today',
              },
              {
                id: 'today-1v1' as const,
                label: '1v1 Top 3',
                icon: Swords,
                accentClass: 'text-accent',
                rows: boards['today-1v1'].rows.slice(0, 3),
                empty: 'No 1v1 winners yet today',
              },
              {
                id: 'today-twist' as const,
                label: 'Twist Top 3',
                icon: Zap,
                accentClass: 'text-purple-600 dark:text-purple-300',
                rows: boards['today-twist'].rows.slice(0, 3),
                empty: 'No Twist runs yet today',
              },
            ] as const
          ).map((box) => {
            const Icon = box.icon;
            return (
              <div
                key={box.id}
                role="button"
                tabIndex={0}
                className="card cursor-pointer space-y-1.5 rounded-2xl p-3 transition hover:border-accent/35"
                onClick={() => setDailySub(box.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDailySub(box.id);
                  }
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider ${box.accentClass}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {box.label}
                  </span>
                  <span className="sr-only"> · </span>
                  <span className="rounded-full border border-line bg-black/4 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 dark:bg-white/6">
                    {boards[box.id].totalPlayers} played
                  </span>
                </div>
                {box.rows.length === 0 ? (
                  <div className="subtile rounded-xl px-2.5 py-2 text-[11px] font-semibold text-ink-3">
                    {box.empty}
                  </div>
                ) : (
                  <div className="space-y-1">
                    {box.rows.map((row) => (
                      <div
                        key={row.userId}
                        className="subtile flex items-start justify-between gap-2 rounded-xl px-2.5 py-1 text-xs"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="w-5 shrink-0 font-mono font-extrabold text-amber-500">
                            #{row.rank}
                          </span>
                          <AvatarCircle
                            username={row.username}
                            avatarUrl={row.avatarUrl}
                            size="xs"
                          />
                          <span className="min-w-0 flex-1 break-words text-[11px] font-bold leading-tight text-ink sm:text-xs">
                            {row.username}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-extrabold text-ink">
                          {row.displayValue}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {/* Cup Top 3 */}
          <div className="card space-y-1.5 rounded-2xl p-3">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                <Trophy className="h-3.5 w-3.5" />
                Cup Top 3
              </span>
              <span className="sr-only"> · </span>
              <span className="rounded-full border border-line bg-black/4 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 dark:bg-white/6">
                {cupSummary?.phaseLabel ?? 'Daily Cup'}
              </span>
            </div>
            {(cupSummary?.topPodium ?? []).length === 0 ? (
              <div className="subtile rounded-xl px-2.5 py-2 text-[11px] font-semibold text-ink-3">
                Cup podium unlocks in Semis &amp; Final
              </div>
            ) : (
              <div className="space-y-1">
                {(cupSummary?.topPodium ?? []).slice(0, 3).map((entry, idx) => (
                  <div
                    key={`${entry.userId}-${idx}`}
                    className="subtile flex items-start justify-between gap-2 rounded-xl px-2.5 py-1 text-xs"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="w-6 shrink-0 font-mono font-extrabold text-amber-500">
                        {entry.placeLabel}
                      </span>
                      <AvatarCircle
                        username={entry.username}
                        avatarUrl={entry.avatarUrl}
                        size="xs"
                      />
                      <span className="min-w-0 flex-1 break-words text-[11px] font-bold leading-tight text-ink sm:text-xs">
                        {entry.username}
                      </span>
                      {entry.isBot && (
                        <span className="shrink-0 rounded-full bg-slate-500/15 px-1.5 py-0.5 font-mono text-[9px] font-extrabold uppercase text-ink-2">
                          BOT
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[11px] font-bold text-ink-2">
                      {entry.displayValue}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Daily Sub-Toggle */}
      {topTab === 'daily' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-grid grid-cols-4 gap-1 rounded-xl border border-line bg-white/70 p-1 dark:bg-[#1A1917]">
            <button
              type="button"
              onClick={() => setDailySub('today-solo')}
              className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                dailySub === 'today-solo'
                  ? 'bg-accent text-[var(--color-accent-ink)]'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              Solo
            </button>
            <button
              type="button"
              onClick={() => setDailySub('today-1v1')}
              className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                dailySub === 'today-1v1'
                  ? 'bg-accent text-[var(--color-accent-ink)]'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              1v1
            </button>
            <button
              type="button"
              onClick={() => setDailySub('today-twist')}
              className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                dailySub === 'today-twist'
                  ? 'bg-accent text-[var(--color-accent-ink)]'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              Twist
            </button>
            <button
              type="button"
              onClick={() => setDailySub('today-troll')}
              className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                dailySub === 'today-troll'
                  ? 'bg-accent text-[var(--color-accent-ink)]'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              Troll
            </button>
          </div>
          <span className="font-mono text-xs font-semibold text-ink-3">
            Top 100 · {activeBoard.totalPlayers} players
          </span>
        </div>
      )}

      {/* Records Sub-Toggles */}
      {topTab === 'records' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-grid grid-cols-3 gap-1 rounded-xl border border-line bg-white/70 p-1 dark:bg-[#1A1917]">
            <button
              type="button"
              onClick={() => setRecordsSub('sprint')}
              className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                recordsSub === 'sprint'
                  ? 'bg-accent text-[var(--color-accent-ink)]'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              Sprint PBs
            </button>
            <button
              type="button"
              onClick={() => setRecordsSub('wins')}
              className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                recordsSub === 'wins'
                  ? 'bg-accent text-[var(--color-accent-ink)]'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              Most Wins
            </button>
            <button
              type="button"
              onClick={() => setRecordsSub('cup-wins')}
              className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                recordsSub === 'cup-wins'
                  ? 'bg-accent text-[var(--color-accent-ink)]'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              Cup Wins
            </button>
          </div>

          {recordsSub === 'wins' && (
            <div className="inline-grid grid-cols-2 gap-1 rounded-xl border border-line bg-white/70 p-1 dark:bg-[#1A1917]">
              <button
                type="button"
                onClick={() => setWinsWindow('wins-today')}
                className={`cursor-pointer rounded-lg px-3 py-1 text-xs font-bold transition ${
                  winsWindow === 'wins-today'
                    ? 'bg-white text-ink shadow-xs dark:bg-[#2C2A27]'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setWinsWindow('wins-month')}
                className={`cursor-pointer rounded-lg px-3 py-1 text-xs font-bold transition ${
                  winsWindow === 'wins-month'
                    ? 'bg-white text-ink shadow-xs dark:bg-[#2C2A27]'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                This Month
              </button>
            </div>
          )}
        </div>
      )}

      {/* Ranked Tab Headers: 3 Geo Rank Cards + Tier Ladder + Podium + Scope Filter */}
      {isRankedTab && (
        <div className="space-y-3">
          {rankedStanding && (
            <div className="grid grid-cols-3 gap-2">
              <div className="card rounded-2xl px-3 py-2.5">
                <div className="flex items-center gap-1 text-[11px] font-bold text-ink-2">
                  <Globe className="h-3.5 w-3.5 text-accent" />
                  World
                </div>
                <div className="mt-0.5 font-mono text-lg font-extrabold text-ink sm:text-xl">
                  {rankedStanding.worldRank ? `#${rankedStanding.worldRank}` : '—'}
                </div>
                <div className="font-mono text-[10px] font-semibold text-ink-3">
                  of {rankedStanding.worldTotal}
                </div>
              </div>

              <div className="card rounded-2xl px-3 py-2.5">
                <div className="flex items-center gap-1 truncate text-[11px] font-bold text-ink-2">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span className="truncate">{rankedStanding.continentName}</span>
                </div>
                <div className="mt-0.5 font-mono text-lg font-extrabold text-ink sm:text-xl">
                  {rankedStanding.continentRank ? `#${rankedStanding.continentRank}` : '—'}
                </div>
                <div className="font-mono text-[10px] font-semibold text-ink-3">
                  of {rankedStanding.continentTotal}
                </div>
              </div>

              <div className="card rounded-2xl px-3 py-2.5">
                <div className="flex items-center gap-1.5 truncate text-[11px] font-bold text-ink-2">
                  <CountryFlag code={rankedStanding.countryCode} size="inline" />
                  <span className="truncate">{rankedStanding.countryName}</span>
                </div>
                <div className="mt-0.5 font-mono text-lg font-extrabold text-accent sm:text-xl">
                  {rankedStanding.countryRank ? `#${rankedStanding.countryRank}` : '—'}
                </div>
                <div className="font-mono text-[10px] font-semibold text-ink-3">
                  of {rankedStanding.countryTotal}
                </div>
              </div>
            </div>
          )}

          {/* Tier Ladder */}
          <div className="card space-y-2.5 rounded-2xl p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-ink">Tier Ladder</span>
              {!playerPlaced ? (
                <span className="inline-flex shrink-0 whitespace-nowrap rounded-full border border-accent/35 bg-accent/12 px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-accent">
                  {formatPlacementLabel(playerMatches)}
                </span>
              ) : (
                <span className="font-mono font-bold text-accent">
                  {playerTier.nextTierElo
                    ? `${Math.max(1, playerTier.nextTierElo - playerElo)} pts to next tier`
                    : 'Grandmaster reached'}
                </span>
              )}
            </div>

            <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-7 sm:gap-1.5 sm:overflow-visible sm:pb-0">
              {TIERS.map((t) => {
                const current = playerPlaced && t.name === playerTier.tier.name;
                return (
                  <div
                    key={t.name}
                    className={`relative flex min-w-[92px] shrink-0 snap-start flex-col items-center justify-center rounded-xl border px-1.5 py-2 text-center transition sm:min-w-0 ${
                      !playerPlaced
                        ? 'subtile opacity-45'
                        : current
                          ? 'border-accent bg-accent/15 shadow-[0_0_20px_-4px_rgba(91,76,255,0.35)] ring-1 ring-accent/40 dark:shadow-[0_0_20px_-4px_rgba(235,168,123,0.35)]'
                          : 'subtile'
                    }`}
                  >
                    {current && (
                      <span className="mb-1 rounded-full bg-accent px-1.5 py-0.5 font-mono text-[8px] leading-none font-extrabold text-[var(--color-accent-ink)]">
                        YOU
                      </span>
                    )}
                    <TierBadge tier={t.name} size="xs" showLabel={false} />
                    <div
                      className="mt-1 w-full whitespace-nowrap text-center font-extrabold leading-tight text-ink"
                      style={{ fontSize: 'clamp(9.5px, 1vw, 12px)' }}
                    >
                      {t.name}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] font-bold text-ink-3">
                      {t.minElo}+
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <RankedPodium rows={activeBoard.rows} />

          {/* Scope Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-grid grid-cols-3 gap-1 rounded-xl border border-line bg-white/70 p-1 dark:bg-[#1A1917]">
              {(
                [
                  { id: 'world', label: 'World' },
                  { id: 'continent', label: 'Continent' },
                  { id: 'country', label: 'Country' },
                ] as Array<{ id: RankingScope; label: string }>
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setScope(s.id)}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    scope === s.id
                      ? 'bg-accent text-[var(--color-accent-ink)]'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {scope === 'continent' && (
              <select
                value={continentFilter}
                onChange={(e) => setContinentFilter(e.target.value as ContinentCode)}
                className="subtile h-8 rounded-xl px-2.5 text-xs font-bold text-ink outline-none focus:border-accent"
              >
                {CONTINENTS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            {scope === 'country' && (
              <div className="relative flex items-center">
                <span className="pointer-events-none absolute left-2.5 flex items-center">
                  <CountryFlag code={countryFilter} size="inline" />
                </span>
                <select
                  value={countryFilter}
                  onChange={(e) => setCountryFilter(e.target.value)}
                  className="subtile h-8 rounded-xl pr-2.5 pl-8 text-xs font-bold text-ink outline-none focus:border-accent"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Board Rows */}
      {topTab !== 'weekly' && (
        <div className="glass-bezel">
          <div className="glass-chamber space-y-1.5 p-3 sm:p-4">
            {loadingScope ? (
              <div className="py-8 text-center text-xs font-semibold text-ink-3">
                Loading regional rankings...
              </div>
            ) : activeBoard.rows.length === 0 ? (
              <div className="py-8 text-center text-sm font-semibold text-ink-2">
                {emptyMessage}
              </div>
            ) : (
              activeBoard.rows.map((row) => (
                <LeaderboardRowCard
                  key={row.userId}
                  row={row}
                  isRanked={isRankedTab}
                  rowRef={
                    activeBoard.currentUserRow && row.userId === activeBoard.currentUserRow.userId
                      ? setUserRowEl
                      : undefined
                  }
                />
              ))
            )}
          </div>
        </div>
      )}

      {/* Sticky "Your position" ONLY when not already visible in list */}
      {topTab !== 'weekly' && showDuplicateSafeUserBar && activeBoard.currentUserRow && (
        <div className="sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-20 -mx-2 mt-1 border-t border-line bg-[#F5F7FF] px-2 pt-2 pb-3 shadow-[0_-8px_20px_rgba(15,23,42,0.08)] md:bottom-0 dark:bg-[#141312]">
          <div className="rounded-2xl border border-accent/30 bg-[#FFFFFF] p-2.5 shadow-sm dark:border-[#EBA87B]/35 dark:bg-[#191816]">
            <div className="mb-1 px-1 font-mono text-[10px] font-bold uppercase tracking-wider text-accent">
              Your position
            </div>
            <LeaderboardRowCard row={activeBoard.currentUserRow} isRanked={isRankedTab} />
          </div>
        </div>
      )}
    </div>
  );
}
