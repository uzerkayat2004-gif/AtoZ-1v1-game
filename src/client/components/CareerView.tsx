import { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Clock,
  Flag,
  Flame,
  History,
  Lock,
  Share2,
  Shield,
  Timer,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { formatShortUtcDate } from '../../shared/calendar';
import { getCountryByCode } from '../../shared/countries';
import { getTierInfo, isPlaced } from '../../shared/elo';
import { ALPHABET } from '../../shared/sequences';
import { formatChallengeScore } from '../../shared/scoring';
import type {
  EloHistoryPoint,
  PlayerProfile,
  RankedStanding,
  SoloStatus,
  ThemeMode,
} from '../../shared/types';
import { copyShareCardOrText, renderShareCardBlob, type ShareCardParams } from '../engine/shareCard';
import { formatMs } from '../engine/typingEngine';
import { AvatarCircle } from './AvatarBadge';
import { CountryFlag } from './CountryFlag';
import { ResultImageActions } from './ResultImageActions';
import { ShareCardModal } from './ShareCardModal';
import { TierBadge } from './TierBadge';

type CareerViewProps = {
  profile: PlayerProfile;
  rankedStanding: RankedStanding | null;
  soloStatus: SoloStatus;
  postNumber: number;
  todayPostUrl?: string | null | undefined;
  theme: ThemeMode;
  onOpenCountryPicker: () => void;
  onOpenMyChallenges?: (() => void) | undefined;
  onExplain?: (() => void) | undefined;
};

function EloHistorySvgChart({
  points,
  currentRating,
}: {
  points: readonly EloHistoryPoint[];
  currentRating: number;
}) {
  if (points.length === 0) {
    return (
      <div className="subtile rounded-2xl p-4 text-center text-xs font-semibold text-ink-2">
        Play Ranked 1v1 matches to chart your 14-day Elo climb here. Current rating:{' '}
        <strong className="font-mono text-ink">{currentRating} Elo</strong>.
      </div>
    );
  }

  const normalized: EloHistoryPoint[] =
    points.length === 1
      ? [
          { dayKey: points[0]!.dayKey, elo: points[0]!.elo },
          { dayKey: 'Now', elo: currentRating },
        ]
      : [...points];

  const ratings = normalized.map((p) => p.elo);
  const minElo = Math.min(...ratings) - 25;
  const maxElo = Math.max(...ratings) + 25;
  const span = Math.max(40, maxElo - minElo);

  const width = 460;
  const height = 128;
  const padX = 24;
  const padY = 18;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = normalized.map((pt, idx) => {
    const x =
      normalized.length === 1
        ? width / 2
        : padX + (idx / (normalized.length - 1)) * innerW;
    const y = padY + (1 - (pt.elo - minElo) / span) * innerH;
    return { x, y, ...pt };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1]!.x.toFixed(1)} ${(height - padY).toFixed(1)} L ${coords[0]!.x.toFixed(1)} ${(height - padY).toFixed(1)} Z`;

  return (
    <div className="subtile rounded-2xl p-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-32 w-full overflow-visible"
        role="img"
        aria-label="14-day Elo rating trend"
      >
        <defs>
          <linearGradient id="eloAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal reference lines */}
        <line
          x1={padX}
          y1={padY}
          x2={width - padX}
          y2={padY}
          stroke="currentColor"
          strokeOpacity="0.1"
          strokeDasharray="4 4"
        />
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="currentColor"
          strokeOpacity="0.1"
        />

        <path d={areaPath} fill="url(#eloAreaGrad)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--color-accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {coords.map((c, i) => (
          <g key={`${c.dayKey}-${i}`}>
            <circle cx={c.x} cy={c.y} r="3.5" fill="var(--color-accent)" />
            {(i === 0 || i === coords.length - 1) && (
              <text
                x={c.x}
                y={c.y - 8}
                textAnchor={i === 0 ? 'start' : 'end'}
                fill="currentColor"
                fontSize="10"
                fontFamily="monospace"
                fontWeight="700"
              >
                {c.elo}
              </text>
            )}
          </g>
        ))}
      </svg>

      <div className="mt-1 flex items-center justify-between font-mono text-[10px] font-bold text-ink-3">
        <span>
          {normalized[0]!.dayKey.includes('-')
            ? formatShortUtcDate(normalized[0]!.dayKey)
            : normalized[0]!.dayKey}
        </span>
        <span>Last {points.length} active day{points.length === 1 ? '' : 's'}</span>
        <span>
          {normalized[normalized.length - 1]!.dayKey.includes('-')
            ? formatShortUtcDate(normalized[normalized.length - 1]!.dayKey)
            : 'Today'}
        </span>
      </div>
    </div>
  );
}

export function CareerView({
  profile,
  rankedStanding,
  soloStatus,
  postNumber,
  todayPostUrl,
  theme,
  onOpenCountryPicker,
  onOpenMyChallenges,
  onExplain,
}: CareerViewProps) {
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [copyingCard, setCopyingCard] = useState(false);

  const country = getCountryByCode(profile.countryCode);
  const totalRanked = profile.rankedWins + profile.rankedLosses;
  const placed = isPlaced(totalRanked);
  const winPct = totalRanked > 0 ? Math.round((profile.rankedWins / totalRanked) * 100) : 0;
  const tierInfo = getTierInfo(profile.rating);
  const eloDeltaToday = profile.eloDeltaToday ?? 0;
  const bestWinStreak = Math.max(profile.bestWinStreak ?? 0, profile.rankedWinStreak ?? 0);

  const letterEntries = ALPHABET.map((letter) => {
    const st = profile.letterStats[letter];
    const avgMs = st && st.count > 0 ? Math.round(st.totalMs / st.count) : null;
    return { letter, avgMs };
  });

  const letterAvgMap: Record<string, number> = {};
  for (const item of letterEntries) {
    if (item.avgMs !== null) {
      letterAvgMap[item.letter] = item.avgMs;
    }
  }

  const measuredLetters = letterEntries.filter(
    (x): x is { letter: string; avgMs: number } => x.avgMs !== null
  );
  const slowTop3 = [...measuredLetters].sort((a, b) => b.avgMs - a.avgMs).slice(0, 3);
  const fastTop3 = [...measuredLetters].sort((a, b) => a.avgMs - b.avgMs).slice(0, 3);
  const slowSet = new Set(slowTop3.map((x) => x.letter));
  const maxAvg = slowTop3[0]?.avgMs ?? 500;

  // Build Personal Bests list across Solo, 1v1, Twist, Troll, Sprint
  const storedPbs = Object.entries(profile.modePbs ?? {}).map(([key, pb]) => ({
    key,
    label: pb.label,
    timeMs: pb.timeMs,
    scoreUnit: pb.scoreUnit,
    dateText: pb.setAtDayKey ? formatShortUtcDate(pb.setAtDayKey) : 'Recorded',
  }));
  if (profile.sprintPbMs && !storedPbs.some((p) => p.key === 'sprint:classic')) {
    storedPbs.unshift({
      key: 'sprint:classic',
      label: 'Sprint · Classic A→Z',
      timeMs: profile.sprintPbMs,
      scoreUnit: 'ms',
      dateText: 'All-time PB',
    });
  }
  if (
    (soloStatus.officialTimeMs !== null ||
      (soloStatus.scoreUnit === 'letters' &&
        typeof soloStatus.officialLettersCount === 'number')) &&
    !storedPbs.some((p) => p.key.startsWith('solo:'))
  ) {
    storedPbs.push({
      key: 'solo:today',
      label: "Today's Solo",
      timeMs:
        soloStatus.scoreUnit === 'letters' && typeof soloStatus.officialLettersCount === 'number'
          ? soloStatus.officialLettersCount
          : (soloStatus.officialTimeMs ?? 0),
      scoreUnit: soloStatus.scoreUnit ?? 'ms',
      dateText: 'Today',
    });
  }

  // Trophy Cabinet with unlocked + locked badges & clear unlock hints
  const trophyBadges: Array<{
    id: string;
    icon: string;
    title: string;
    countLabel?: string | undefined;
    unlocked: boolean;
    hint: string;
  }> = [
    {
      id: 'cup-champion',
      icon: '🏆',
      title: 'Cup Champion',
      countLabel: (profile.cupWins ?? 0) > 0 ? `×${profile.cupWins}` : undefined,
      unlocked: (profile.cupWins ?? 0) > 0,
      hint: 'Win a Daily Cup Grand Final',
    },
    {
      id: 'cup-podium',
      icon: '🥇',
      title: 'Cup Podium',
      countLabel: (profile.cupPodiums ?? 0) > 0 ? `×${profile.cupPodiums}` : undefined,
      unlocked: (profile.cupPodiums ?? 0) > 0 || (profile.cupWins ?? 0) > 0,
      hint: 'Finish Top 3 in any Daily Cup',
    },
    {
      id: 'gremlin-slayer',
      icon: '👹',
      title: 'Gremlin Slayer',
      countLabel: (profile.gremlinsSlain ?? 0) > 0 ? `×${profile.gremlinsSlain}` : undefined,
      unlocked: Boolean(profile.gremlinBadgeUnlocked) || (profile.gremlinsSlain ?? 0) > 0,
      hint: 'Beat The Gremlin in Daily Troll',
    },
    {
      id: 'boss-slayer',
      icon: '🤖',
      title: 'Boss Slayer',
      countLabel: (profile.bossesBeaten ?? 0) > 0 ? `×${profile.bossesBeaten}` : undefined,
      unlocked: (profile.bossesBeaten ?? 0) > 0,
      hint: 'Beat any Daily Twist Boss',
    },
    {
      id: 'challenge-maker',
      icon: '💡',
      title: 'Challenge Maker',
      countLabel:
        (profile.challengeMakerCount ?? 0) > 0 ? `×${profile.challengeMakerCount}` : undefined,
      unlocked: (profile.challengeMakerCount ?? 0) > 0,
      hint: 'Publish a Custom Challenge played by rivals',
    },
    {
      id: 'streak-flame',
      icon: '🔥',
      title: '7-Day Streak',
      countLabel: profile.bestStreak >= 7 ? `${profile.bestStreak}d` : undefined,
      unlocked: profile.bestStreak >= 7,
      hint: 'Play AtoZ 7 days in a row',
    },
  ];

  const recentMatches = (profile.recentMatches ?? []).slice(0, 10);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const buildCardParams = (): ShareCardParams => ({
    variant: 'solo',
    username: profile.username,
    avatarUrl: profile.avatarUrl,
    countryCode: profile.countryCode,
    challengeName: soloStatus.officialTimeMs ? "Today's Solo" : 'Solo Sprint PB',
    timeMs: soloStatus.officialTimeMs ?? profile.sprintPbMs,
    rankToday: soloStatus.rank,
    totalPlayers: soloStatus.totalPlayers,
    streak: profile.streak,
    letterAvgMs: Object.keys(letterAvgMap).length > 0 ? letterAvgMap : undefined,
    slowestKey: slowTop3[0] ? { letter: slowTop3[0].letter, ms: slowTop3[0].avgMs } : undefined,
    postNumber,
    theme,
  });

  const handleShareCard = async () => {
    setCopyingCard(true);
    setModalOpen(true);
    try {
      const cardParams = buildCardParams();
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
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextUrl;
        });
      }
      setCopiedMsg(res.message);
    } finally {
      setCopyingCard(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-1 py-2 sm:px-2 sm:py-3">
      {/* 1. Header: Avatar, Name, Flag, Rank Title, Elo + Today's Delta, Plain-Words Placement Progress */}
      <div className="card space-y-4 rounded-3xl p-4 sm:p-6" data-testid="career-header-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AvatarCircle
              username={profile.username}
              avatarUrl={profile.avatarUrl}
              size="lg"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CountryFlag code={country.code} size="inline" />
                <h1 className="text-lg font-extrabold text-ink sm:text-xl">
                  {profile.username}
                </h1>
                {placed ? (
                  <TierBadge tier={tierInfo.tier.name} size="xs" labelOverride={tierInfo.label} />
                ) : (
                  <span className="inline-flex shrink-0 whitespace-nowrap rounded-full border border-line bg-black/5 px-2.5 py-0.5 font-mono text-[11px] font-bold text-ink-2 dark:bg-white/8">
                    Unranked ({totalRanked}/5)
                  </span>
                )}
              </div>
              <p className="mt-0.5 font-mono text-xs font-semibold text-ink-3">
                {country.name} · {country.continent}
                {totalRanked > 0 && rankedStanding?.worldRank
                  ? ` · World #${rankedStanding.worldRank}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onExplain && (
              <button
                type="button"
                onClick={onExplain}
                className="subtile inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                aria-label="What is Career?"
                title="What is Career?"
                data-testid="career-view-help-btn"
              >
                ?
              </button>
            )}
            <button
              type="button"
              onClick={onOpenCountryPicker}
              className="btn btn-secondary btn-sm"
            >
              <Flag className="h-3.5 w-3.5" />
              Change flag
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-extrabold text-ink">
                {profile.rating} Elo
              </span>
              <span className="text-ink-3" aria-hidden="true">·</span>
              <span
                className={`rounded-full border border-line px-2 py-0.5 font-mono text-[11px] font-extrabold ${
                  eloDeltaToday > 0
                    ? 'bg-win/15 text-win'
                    : eloDeltaToday < 0
                      ? 'bg-danger/15 text-danger'
                      : 'bg-black/5 text-ink-3 dark:bg-white/8'
                }`}
              >
                {eloDeltaToday > 0
                  ? `+${eloDeltaToday} today`
                  : eloDeltaToday < 0
                    ? `${eloDeltaToday} today`
                    : '±0 today'}
              </span>
            </div>
            <span className="font-mono text-ink-2">
              {placed
                ? tierInfo.nextTierElo
                  ? `${Math.max(1, tierInfo.nextTierElo - profile.rating)} Elo to next rank`
                  : 'Grandmaster max tier'
                : `${totalRanked}/5 placement matches — play ${Math.max(0, 5 - totalRanked)} more Ranked 1v1 to unlock your tier`}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-accent transition-all duration-500"
              style={{
                width: `${
                  placed ? Math.max(6, tierInfo.progressPct) : Math.max(8, (totalRanked / 5) * 100)
                }%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* 1b. Always-visible Challenges hub card right below the Career header */}
      {onOpenMyChallenges && (
        <button
          type="button"
          onClick={onOpenMyChallenges}
          className="card flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border-accent/35 px-4 py-3.5 text-left transition hover:border-accent"
          data-testid="career-challenges-card"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="subtile flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-accent">
              <Trophy className="h-4 w-4" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="text-sm font-extrabold text-ink">Challenges</div>
              <div className="text-xs font-medium text-ink-2">
                Create, join and track custom challenges · 3 per day
              </div>
            </div>
          </div>
          <span className="shrink-0 font-mono text-xs font-extrabold text-accent">Open →</span>
        </button>
      )}

      {/* 2. 14-Day Elo Trend Graph */}
      <div className="card space-y-2.5 rounded-3xl p-4 sm:p-5" data-testid="career-elo-graph">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-ink sm:text-base">
            <TrendingUp className="h-4 w-4 text-accent" />
            14-Day Elo History
          </h2>
          <span className="font-mono text-xs font-bold text-ink-3">
            {placed ? tierInfo.label : 'Placement'}
          </span>
        </div>
        <EloHistorySvgChart points={profile.eloHistory ?? []} currentRating={profile.rating} />
      </div>

      {/* 3. Record Stats Grid: Wins, Losses, Win Rate, Best Streak, Current Streak, Daily Streak */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className="card rounded-2xl p-3">
          <div className="text-[10px] font-bold uppercase text-ink-3">Wins</div>
          <div className="mt-1 font-mono text-lg font-extrabold text-win">{profile.rankedWins}</div>
        </div>
        <div className="card rounded-2xl p-3">
          <div className="text-[10px] font-bold uppercase text-ink-3">Losses</div>
          <div className="mt-1 font-mono text-lg font-extrabold text-danger">
            {profile.rankedLosses}
          </div>
        </div>
        <div className="card rounded-2xl p-3">
          <div className="text-[10px] font-bold uppercase text-ink-3">Win Rate</div>
          <div className="mt-1 font-mono text-lg font-extrabold text-ink">{winPct}%</div>
        </div>
        <div className="card rounded-2xl p-3">
          <div className="text-[10px] font-bold uppercase text-ink-3">Best Win Streak</div>
          <div className="mt-1 font-mono text-lg font-extrabold text-accent">{bestWinStreak}</div>
        </div>
        <div className="card rounded-2xl p-3">
          <div className="text-[10px] font-bold uppercase text-ink-3">Current Streak</div>
          <div className="mt-1 font-mono text-lg font-extrabold text-ink">
            {profile.rankedWinStreak}
          </div>
        </div>
        <div className="card rounded-2xl p-3">
          <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-ink-3">
            <Flame className="h-3 w-3 text-amber-500" />
            Daily Play
          </div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono">
            <span className="text-lg font-extrabold text-ink">{profile.streak}d</span>
            <span className="whitespace-nowrap text-[10px] font-bold text-ink-3">
              best {profile.bestStreak}d
            </span>
          </div>
        </div>
      </div>

      {/* 4. Personal Bests per Mode & Rule */}
      <div className="card space-y-3 rounded-3xl p-4 sm:p-5" data-testid="career-personal-bests">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-ink sm:text-base">
            <Timer className="h-4 w-4 text-accent" />
            Personal Bests
          </h2>
          <span className="font-mono text-xs font-bold text-ink-3">
            {storedPbs.length} recorded
          </span>
        </div>

        {storedPbs.length === 0 ? (
          <div className="subtile rounded-2xl p-4 text-center text-xs font-semibold text-ink-2">
            No personal bests yet. Complete a Solo, 1v1, Twist, Troll, or Sprint run to start your
            PB wall.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {storedPbs.map((pb) => (
              <div
                key={pb.key}
                className="subtile flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-ink">{pb.label}</div>
                  <div className="font-mono text-[10px] font-bold text-ink-3">{pb.dateText}</div>
                </div>
                <span className="shrink-0 font-mono text-sm font-extrabold text-accent">
                  {formatChallengeScore(pb.timeMs, pb.scoreUnit)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 5. Trophy Cabinet (Unlocked + Locked greyed out with unlock hints) */}
      <div className="card space-y-3 rounded-3xl p-4 sm:p-5" data-testid="career-trophy-cabinet">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-ink sm:text-base">
            <Trophy className="h-4 w-4 text-amber-500" />
            Trophy Cabinet
          </h2>
          <span className="font-mono text-xs font-bold text-ink-2">
            {trophyBadges.filter((b) => b.unlocked).length}/{trophyBadges.length} unlocked
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {trophyBadges.map((b) => (
            <div
              key={b.id}
              data-testid={b.id === 'gremlin-slayer' && b.unlocked ? 'career-gremlin-badge' : undefined}
              className={`flex items-start gap-2.5 rounded-2xl border p-3 transition ${
                b.unlocked
                  ? 'border-amber-400/40 bg-amber-500/8'
                  : 'border-line bg-black/3 opacity-60 grayscale dark:bg-white/4'
              }`}
            >
              <span className="text-xl leading-none">{b.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-extrabold text-ink">{b.title}</span>
                  {b.unlocked ? (
                    b.countLabel ? (
                      <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-amber-700 dark:text-amber-300">
                        {b.countLabel}
                      </span>
                    ) : (
                      <Award className="h-3.5 w-3.5 text-amber-500" />
                    )
                  ) : (
                    <Lock className="h-3 w-3 shrink-0 text-ink-3" />
                  )}
                </div>
                <p className="mt-0.5 text-[11px] font-medium text-ink-2">
                  {b.unlocked ? 'Unlocked' : b.hint}
                </p>
              </div>
            </div>
          ))}
        </div>

        {profile.bossBadges && profile.bossBadges.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-t border-line pt-2.5">
            {profile.bossBadges.slice(0, 8).map((badge) => (
              <span
                key={badge}
                className="rounded-xl border border-purple-400/35 bg-purple-500/10 px-2.5 py-1 font-mono text-[10px] font-bold text-purple-700 dark:text-purple-300"
              >
                🤖 {badge}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 6. Letter Heatmap (Fastest & Slowest explicitly summarized) */}
      <div
        className="card @container space-y-3 rounded-3xl p-4 sm:p-5"
        data-testid="career-letter-heatmap"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-ink sm:text-base">Letter Speed Heatmap</h2>
            <p className="text-xs font-semibold text-ink-2">
              {slowTop3.length > 0 ? (
                <>
                  Your slowest:{' '}
                  <strong className="font-mono text-danger">
                    {slowTop3.map((x) => x.letter).join(', ')}
                  </strong>
                  {' · '}
                  Fastest:{' '}
                  <strong className="font-mono text-win">
                    {fastTop3.map((x) => x.letter).join(', ')}
                  </strong>
                </>
              ) : (
                'Complete a race to reveal your fastest and slowest letters.'
              )}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 @[520px]:grid-cols-9 @[760px]:grid-cols-13">
          {letterEntries.map((item) => {
            const isSlow = slowSet.has(item.letter);
            const ratio = item.avgMs !== null ? item.avgMs / Math.max(150, maxAvg) : 0;
            const cls =
              item.avgMs === null
                ? 'subtile text-ink-3'
                : isSlow
                  ? 'border-danger/60 bg-danger/15 text-danger'
                  : ratio > 0.65
                    ? 'border-amber-400/50 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                    : 'border-win/40 bg-win/12 text-win';
            return (
              <div
                key={item.letter}
                className={`flex min-w-0 flex-col items-center justify-center overflow-hidden rounded-xl border px-0.5 py-2 text-center ${cls}`}
              >
                <span className="font-mono text-xs font-extrabold leading-tight sm:text-sm">
                  {item.letter}
                </span>
                <span className="mt-0.5 whitespace-nowrap font-mono text-[9px] font-bold leading-none opacity-85 sm:text-[10px]">
                  {item.avgMs !== null ? `${item.avgMs}ms` : '—'}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 7. Last 10 Matches */}
      <div className="card space-y-3 rounded-3xl p-4 sm:p-5" data-testid="career-recent-matches">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-ink sm:text-base">
            <History className="h-4 w-4 text-accent" />
            Last 10 Matches
          </h2>
          <span className="font-mono text-xs font-bold text-ink-3">
            {recentMatches.length} recent
          </span>
        </div>

        {recentMatches.length === 0 ? (
          <div className="subtile flex items-center justify-center gap-2 rounded-2xl p-4 text-xs font-semibold text-ink-2">
            <Clock className="h-4 w-4 text-ink-3" />
            <span>No matches recorded yet — race Solo, 1v1, Twist, or Troll to fill your log.</span>
          </div>
        ) : (
          <div className="space-y-1.5">
            {recentMatches.map((m) => (
              <div
                key={`${m.id}-${m.atMs}`}
                className="subtile flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase ${
                      m.result === 'win'
                        ? 'bg-win/15 text-win'
                        : m.result === 'loss'
                          ? 'bg-danger/15 text-danger'
                          : 'bg-accent/15 text-accent'
                    }`}
                  >
                    {m.result === 'win' ? 'WIN' : m.result === 'loss' ? 'LOSS' : 'DONE'}
                  </span>
                  <span className="font-mono text-[10px] font-bold uppercase text-accent">
                    {m.mode}
                  </span>
                  <span className="font-bold text-ink">{m.ruleName ?? m.mode}</span>
                  {m.opponent && <span className="text-ink-2">vs {m.opponent}</span>}
                </div>

                <div className="flex items-center gap-2 font-mono font-bold">
                  {(m.timeMs !== null || typeof m.lettersCount === 'number') && (
                    <span className="text-ink">
                      {m.scoreUnit === 'letters'
                        ? formatChallengeScore(m.lettersCount ?? m.timeMs ?? 0, 'letters')
                        : formatMs(m.timeMs ?? 0)}
                    </span>
                  )}
                  {typeof m.eloDelta === 'number' && m.eloDelta !== 0 && (
                    <span className={m.eloDelta > 0 ? 'text-win' : 'text-danger'}>
                      {m.eloDelta > 0 ? `+${m.eloDelta}` : m.eloDelta} Elo
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Share Card CTA */}
      <div className="card space-y-3 rounded-3xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-accent" />
            <div>
              <h2 className="text-sm font-extrabold text-ink sm:text-base">
                Career Card (1080×1350)
              </h2>
              <p className="text-xs text-ink-2">
                Share, save, or copy your personal 1080×1350 stats PNG card.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={copyingCard}
            onClick={() => void handleShareCard()}
            className="btn btn-primary btn-sm"
          >
            {copiedMsg ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
            {copyingCard ? 'Preparing...' : 'Preview Card'}
          </button>
        </div>

        <ResultImageActions
          spec={{
            resultKey: `career:${profile.userId}:${postNumber}:${profile.rating}:${profile.streak}`,
            badge: 'Career Stats',
            headline:
              soloStatus.scoreUnit === 'letters' &&
              typeof soloStatus.officialLettersCount === 'number'
                ? `${soloStatus.officialLettersCount} letters`
                : soloStatus.officialTimeMs
                  ? formatMs(soloStatus.officialTimeMs)
                  : profile.sprintPbMs
                    ? formatMs(profile.sprintPbMs)
                    : `${profile.rating} Elo`,
            subheadline: `${profile.username} · ${tierInfo.label}`,
            stats: [
              { label: 'Rating', value: `${profile.rating} Elo` },
              { label: 'Streak', value: `${profile.streak}d` },
            ],
            footerNote: `Day ${postNumber}`,
            shareText: `${profile.username} on AtoZ 1v1 · ${profile.rating} Elo (${tierInfo.label}) · ${profile.streak}d streak`,
            postUrl: todayPostUrl,
            richCardParams: buildCardParams(),
          }}
        />
      </div>

      <ShareCardModal
        open={modalOpen}
        previewUrl={previewUrl}
        statusMessage={copiedMsg}
        copying={copyingCard}
        imageSpec={{
          resultKey: `career:${profile.userId}:${postNumber}:${profile.rating}:${profile.streak}`,
          badge: 'Career Stats',
          headline:
            soloStatus.scoreUnit === 'letters' &&
            typeof soloStatus.officialLettersCount === 'number'
              ? `${soloStatus.officialLettersCount} letters`
              : soloStatus.officialTimeMs
                ? formatMs(soloStatus.officialTimeMs)
                : `${profile.rating} Elo`,
          subheadline: `${profile.username} · ${tierInfo.label}`,
          stats: [{ label: 'Rating', value: `${profile.rating} Elo` }],
          shareText: `${profile.username} on AtoZ 1v1 · ${profile.rating} Elo`,
          postUrl: todayPostUrl,
          richCardParams: buildCardParams(),
        }}
        onCopyAgain={() => void handleShareCard()}
        onClose={() => setModalOpen(false)}
      />
    </div>
  );
}
