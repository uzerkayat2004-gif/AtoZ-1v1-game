import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bot,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Flame,
  Gamepad2,
  HelpCircle,
  LogIn,
  Moon,
  Palette,
  Pencil,
  Play,
  Settings,
  Shield,
  Snowflake,
  Sun,
  Swords,
  Timer,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { BOT_PRESETS } from '../../shared/bots';
import {
  formatLocalResetTimeShort,
  formatShortUtcDate,
} from '../../shared/calendar';
import { isCupMatchPlayableNow } from '../../shared/cup';
import { getCountryByCode } from '../../shared/countries';
import { formatPlacementLabel, getTierInfo, isPlaced } from '../../shared/elo';
import { SEQUENCE_LABELS } from '../../shared/sequences';
import type { FeatureExplainerId } from '../../shared/featureExplainers';
import { getDailyAnnouncerForDay } from '../../shared/voices';
import type {
  AudioProfile,
  BotPreset,
  CupMatch,
  CupTournamentView,
  GameSettings,
  InitPayload,
  LeaderboardRow,
  LivePulseData,
  SequenceMode,
  SeriesFormat,
  ThemeMode,
} from '../../shared/types';
import { AvatarCircle } from '../components/AvatarBadge';
import { BoardsView } from '../components/BoardsView';
import { CareerView } from '../components/CareerView';
import { CountryFlag } from '../components/CountryFlag';
import { CupView } from '../components/CupView';
import { Logo } from '../components/Logo';
import { SkinsView } from '../components/SkinsView';
import { preloadTabChunk } from '../engine/navPerf';
import { ScreenNavBar } from '../components/ScreenNavBar';
import { TierBadge } from '../components/TierBadge';
import { TopAudioControls } from '../components/TopAudioControls';
import { getServerNowMs } from '../engine/apiClient';
import { soundEngine } from '../engine/soundEngine';
import { formatLimitSeconds, formatMs } from '../engine/typingEngine';

export type ShellNavTab = 'today' | '1v1' | 'cup' | 'modes' | 'skins' | 'rankings' | 'career';

type HomeViewProps = {
  init: InitPayload;
  livePulse?: LivePulseData | null | undefined;
  cup: CupTournamentView | null;
  cupLoading: boolean;
  cupJoining: boolean;
  cupStartingMatch: boolean;
  activeTab: ShellNavTab;
  initialModesSub?: 'grid' | 'dojo' | undefined;
  onSelectTab: (tab: ShellNavTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  musicEnabled: boolean;
  onToggleMusic: () => void;
  soundMuted: boolean;
  onToggleSound: () => void;
  settings: GameSettings;
  audioProfile: AudioProfile;
  onUpdateSetting: <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => void;
  onOpenSettings: () => void;
  onOpenHowToPlay: () => void;
  onUpdatePlayerName: (name: string) => Promise<void>;
  onOpenCountryPicker: () => void;
  onRefreshBoards: () => void;
  refreshingBoards: boolean;
  onRefreshCup: () => void;
  onJoinCup: () => void;
  onPlayCupMatch: (match: CupMatch) => void;
  onStartSoloDaily: () => void;
  onStartDuelDaily: () => void;
  onStartTwistDaily: () => void;
  onStartTrollDaily: () => void;
  onStartRanked: () => void;
  onOpenFriendDuel: () => void;
  onOpenMyChallenges: () => void;
  onStartSprint: () => void;
  onStartBotDojo: (bot: BotPreset, seq: SequenceMode, fmt: SeriesFormat) => void;
  onOpenFinalBoards?: (() => void) | undefined;
  onPlayTodayPost?: (() => void) | undefined;
  onRequireLogin: () => void;
  onTriggerFeature: (featureId: FeatureExplainerId, onContinue: () => void) => void;
  onReplayFeatureExplainer: (featureId: FeatureExplainerId) => void;
};

const NAV_ITEMS: Array<{ id: ShellNavTab; label: string; icon: typeof Swords }> = [
  { id: 'today', label: 'Today', icon: CalendarDays },
  { id: '1v1', label: '1v1', icon: Swords },
  { id: 'cup', label: 'Cup', icon: Trophy },
  { id: 'modes', label: 'Modes', icon: Gamepad2 },
  { id: 'skins', label: 'Skins', icon: Palette },
  { id: 'rankings', label: 'Rankings', icon: BarChart3 },
  { id: 'career', label: 'Career', icon: Shield },
];

const TODAY_PODIUM_STORAGE_KEY = 'atoz:ui:todayPodiumTab';

function readStoredPodiumTab(): '1v1' | 'solo' {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(TODAY_PODIUM_STORAGE_KEY);
      if (raw === '1v1' || raw === 'solo') return raw;
    }
  } catch {
    // ignore storage errors
  }
  return '1v1';
}

export function HomeView({
  init,
  livePulse,
  cup,
  cupLoading,
  cupJoining,
  cupStartingMatch,
  activeTab,
  initialModesSub = 'grid',
  onSelectTab,
  theme,
  onToggleTheme,
  musicEnabled,
  onToggleMusic,
  soundMuted,
  onToggleSound,
  settings,
  audioProfile,
  onUpdateSetting,
  onOpenSettings,
  onOpenHowToPlay,
  onUpdatePlayerName,
  onOpenCountryPicker,
  onRefreshBoards,
  refreshingBoards,
  onRefreshCup,
  onJoinCup,
  onPlayCupMatch,
  onStartSoloDaily,
  onStartDuelDaily,
  onStartTwistDaily,
  onStartTrollDaily,
  onStartRanked,
  onOpenFriendDuel,
  onOpenMyChallenges,
  onStartSprint,
  onStartBotDojo,
  onOpenFinalBoards,
  onPlayTodayPost,
  onRequireLogin,
  onTriggerFeature,
  onReplayFeatureExplainer,
}: HomeViewProps) {
  const [modesSub, setModesSub] = useState<'grid' | 'dojo'>(() => initialModesSub);
  const [tabHistory, setTabHistory] = useState<ShellNavTab[]>([]);
  const [dojoSeq, setDojoSeq] = useState<SequenceMode>('classic');
  const [dojoFmt, setDojoFmt] = useState<SeriesFormat>(3);
  const [podiumTab, setPodiumTab] = useState<'1v1' | 'solo'>(readStoredPodiumTab);
  const podium1v1Ref = useRef<HTMLButtonElement | null>(null);
  const podiumSoloRef = useRef<HTMLButtonElement | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [savingName, setSavingName] = useState(false);

  const selectPodiumTab = (next: '1v1' | 'solo', focusTab = false) => {
    setPodiumTab(next);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(TODAY_PODIUM_STORAGE_KEY, next);
      }
    } catch {
      // ignore storage errors
    }
    if (focusTab) {
      if (next === '1v1') podium1v1Ref.current?.focus();
      else podiumSoloRef.current?.focus();
    }
  };

  const handlePodiumSwitchKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      selectPodiumTab(podiumTab === '1v1' ? 'solo' : '1v1', true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectPodiumTab('1v1', true);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectPodiumTab('solo', true);
    }
  };
  const [nowMs, setNowMs] = useState(() => getServerNowMs());

  useEffect(() => {
    const t = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNowMs(getServerNowMs());
    }, 15_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [activeTab, modesSub]);

  const {
    daily,
    profile,
    soloStatus,
    duelStatus,
    twistStatus,
    trollStatus,
    loggedIn,
    rankedStanding,
    cupSummary,
    voiceState,
  } = init;
  const resetShortLabel = formatLocalResetTimeShort(nowMs);
  const shortDateLabel = formatShortUtcDate(daily.dayKey);
  const displayDayNumber = daily.postNumber;
  const activeAnnouncer = getDailyAnnouncerForDay(init.postDayKey);
  const announcerName = voiceState?.announcerName ?? activeAnnouncer.name;
  const announcerArchetype = voiceState?.announcerArchetype ?? activeAnnouncer.archetype;
  const elo = profile?.rating ?? 1000;
  const rankedPlayed = (profile?.rankedWins ?? 0) + (profile?.rankedLosses ?? 0);
  const placed = isPlaced(rankedPlayed);
  const tierInfo = getTierInfo(elo);
  const playerCountry = getCountryByCode(profile?.countryCode);

  const cupActiveMatch = cup?.viewerActiveMatch ?? null;
  const cupPlayableMatch = isCupMatchPlayableNow(cupActiveMatch, profile?.userId ?? null)
    ? cupActiveMatch
    : null;
  const cupFinalMatch = cup?.playoffMatches.find((m) => m.roundKind === 'final') ?? null;
  const cupDecided = Boolean(
    cupSummary.grandFinalReadyToWatch ||
      cupSummary.phase === 'finished' ||
      cupSummary.champion
  );
  const cupBotsWon = Boolean(
    cupSummary.champion?.isBot ||
      (cupFinalMatch && cupFinalMatch.p1?.isBot && cupFinalMatch.p2?.isBot)
  );
  const cupStatusChip: 'SIGN-UPS OPEN' | 'LIVE NOW' | 'FINISHED' = cupDecided
    ? 'FINISHED'
    : cupSummary.phase === 'joining'
      ? 'SIGN-UPS OPEN'
      : 'LIVE NOW';
  const cupStatusChipCls =
    cupStatusChip === 'SIGN-UPS OPEN'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
      : cupStatusChip === 'LIVE NOW'
        ? 'bg-amber-500/18 text-amber-700 dark:text-amber-300'
        : 'bg-black/8 text-ink-2 dark:bg-white/10';

  const cupYourRankLabel = (() => {
    if (cupSummary.champion && profile && cupSummary.champion.userId === profile.userId) {
      return '🏆 #1';
    }
    const podiumHit = profile
      ? (cupSummary.topPodium ?? []).find((p) => p.userId === profile.userId)
      : undefined;
    if (podiumHit) return podiumHit.placeLabel;
    if (cup?.viewerEliminated) return 'Out';
    if (cupSummary.joined) return 'In';
    return '—';
  })();

  const commitSwitchTab = (tab: ShellNavTab) => {
    soundEngine.unlockFromGesture();
    if (tab !== activeTab) {
      setTabHistory((prev) => [...prev.slice(-15), activeTab]);
    }
    onSelectTab(tab);
    if (tab === 'modes') setModesSub('grid');
  };

  const switchTab = (tab: ShellNavTab) => {
    commitSwitchTab(tab);
  };

  const handleSubTabBack = () => {
    if (activeTab === 'modes' && modesSub === 'dojo') {
      setModesSub('grid');
      return;
    }
    if (tabHistory.length > 0) {
      const prevTab = tabHistory[tabHistory.length - 1] ?? 'today';
      setTabHistory((prev) => prev.slice(0, -1));
      onSelectTab(prevTab);
      return;
    }
    onSelectTab('today');
  };

  const handleGoHomeTab = () => {
    setTabHistory([]);
    setModesSub('grid');
    onSelectTab('today');
  };

  const ruleDebugEnabled =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('ruledebug') === '1';

  return (
    <div className="relative z-10 flex h-dvh w-full flex-row overflow-hidden">
      {/* Desktop Left Sidebar (collapses to compact top nav on narrow viewports < md) */}
      <aside className="hidden md:flex h-full w-60 lg:w-64 shrink-0 flex-col p-3">
        <div className="glass-dock flex h-full flex-col justify-between overflow-y-auto rounded-3xl p-3.5">
          <div className="space-y-4">
            <div className="px-1 pt-1">
              <button
                type="button"
                onClick={() => switchTab('today')}
                className="cursor-pointer"
              >
                <Logo />
              </button>
            </div>

            <nav className="flex flex-col gap-1">
              {NAV_ITEMS.map((item) => {
                const active = activeTab === item.id;
                const Icon = item.icon;
                const explainableTab: FeatureExplainerId | null =
                  item.id === 'cup' || item.id === 'rankings' || item.id === 'career'
                    ? item.id
                    : null;
                return (
                  <div key={item.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => switchTab(item.id)}
                      onMouseEnter={() => preloadTabChunk(item.id)}
                      onFocus={() => preloadTabChunk(item.id)}
                      onTouchStart={() => preloadTabChunk(item.id)}
                      aria-current={active ? 'page' : undefined}
                      data-testid={`sidebar-nav-${item.id}`}
                      className={`flex min-w-0 flex-1 cursor-pointer touch-manipulation items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold transition ${
                        active
                          ? 'border border-indigo-200/80 bg-indigo-50/90 text-ink shadow-2xs dark:border-white/10 dark:bg-[#262522]'
                          : 'text-ink-2 hover:bg-black/4 hover:text-ink dark:hover:bg-white/4'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${active ? 'text-accent' : 'opacity-75'}`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                    {explainableTab && (
                      <button
                        type="button"
                        onClick={() => onReplayFeatureExplainer(explainableTab)}
                        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-xs font-extrabold text-ink-3 transition hover:bg-black/6 hover:text-accent dark:hover:bg-white/8"
                        aria-label={`What is ${item.label}?`}
                        title={`What is ${item.label}?`}
                        data-testid={`feature-help-nav-${explainableTab}`}
                      >
                        ?
                      </button>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>

          <div className="space-y-2.5 border-t border-line pt-3">
            {profile ? (
              <div className="subtile flex w-full flex-col gap-2 rounded-2xl px-3 py-2.5 text-left">
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => switchTab('career')}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left transition hover:text-accent"
                  >
                    <AvatarCircle
                      username={profile.username}
                      avatarUrl={profile.avatarUrl}
                      size="sm"
                    />
                    <CountryFlag code={playerCountry.code} size="inline" />
                    <span
                      className="min-w-0 flex-1 truncate text-xs font-extrabold text-ink"
                      title={profile.username}
                      data-testid="sidebar-player-name"
                    >
                      {profile.username}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNameInput(profile.username);
                      setEditingName((v) => !v);
                    }}
                    className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink-3 transition hover:bg-black/6 hover:text-accent dark:hover:bg-white/10"
                    aria-label="Edit player name"
                    title="Edit player name"
                    data-testid="sidebar-edit-name-btn"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>

                {editingName && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = nameInput.trim();
                      if (!clean || savingName) return;
                      setSavingName(true);
                      void onUpdatePlayerName(clean)
                        .then(() => setEditingName(false))
                        .finally(() => setSavingName(false));
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      maxLength={20}
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setEditingName(false);
                        }
                      }}
                      placeholder="Player"
                      aria-label="Player name"
                      data-testid="player-name-input"
                      autoFocus
                      className="w-full min-w-0 rounded-lg border border-line bg-[var(--color-well)] px-2 py-1 text-xs font-bold text-ink"
                    />
                    <button
                      type="submit"
                      disabled={savingName || !nameInput.trim()}
                      data-testid="player-name-save-btn"
                      className="btn btn-primary btn-sm px-2 py-1 text-[11px]"
                    >
                      Save
                    </button>
                  </form>
                )}

                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  {placed ? (
                    <TierBadge
                      tier={tierInfo.tier.name}
                      size="xs"
                      labelOverride={tierInfo.label}
                    />
                  ) : (
                    <span className="inline-flex shrink-0 whitespace-nowrap rounded-full border border-line bg-black/5 px-2 py-0.5 font-mono text-[10px] leading-none font-bold text-ink-3 dark:bg-white/8">
                      {formatPlacementLabel(rankedPlayed)}
                    </span>
                  )}

                  <span className="sr-only"> · </span>
                  <span className="shrink-0 whitespace-nowrap font-mono text-xs font-extrabold text-accent">
                    {profile.rating} Elo
                  </span>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={onRequireLogin}
                className="btn btn-secondary w-full btn-sm text-xs"
              >
                <LogIn className="h-3.5 w-3.5" />
                Log in
              </button>
            )}

            <div className="flex items-center justify-between gap-2 px-1">
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn btn-ghost btn-sm px-2 text-xs text-ink-2"
                aria-label="Open settings"
              >
                <Settings className="h-4 w-4" />
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                className="btn btn-ghost btn-sm px-2"
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Right Column: Persistent Top Bar + Scrollable Main Content (+ Fixed Mobile Bottom Nav) */}
      <div className="flex min-w-0 flex-1 flex-col h-full overflow-x-hidden">
        {/* Persistent Top Utility Bar */}
        <div
          className="today-desktop-topbar flex items-center justify-between gap-2 border-b border-line/60 px-3 py-2 sm:px-6 lg:px-8"
          data-testid="desktop-top-bar"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-xs font-semibold text-ink-3">
            <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border border-line bg-white/70 px-2 py-0.5 font-mono text-[11px] font-bold text-ink-2 sm:gap-1.5 sm:px-2.5 dark:bg-[#1E1D1B]">
              <span className="shrink-0">🎙️</span>
              <span className="whitespace-nowrap sm:hidden">{announcerName}</span>
              <span className="hidden truncate sm:inline">
                {announcerArchetype.toLowerCase().includes(announcerName.toLowerCase())
                  ? announcerArchetype
                  : `${announcerName} · ${announcerArchetype}`}
              </span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenHowToPlay}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line-strong bg-white/90 px-2.5 py-1.5 text-xs font-extrabold text-ink shadow-xs transition hover:border-accent hover:text-accent dark:border-white/12 dark:bg-[#262522] dark:text-[#F5F2EB] dark:hover:border-accent"
              data-testid="how-to-play-btn"
            >
              <HelpCircle className="h-3.5 w-3.5 text-accent" />
              <span>How to Play</span>
            </button>
            <TopAudioControls
              musicEnabled={musicEnabled}
              onToggleMusic={onToggleMusic}
              soundMuted={soundMuted}
              onToggleSound={onToggleSound}
            />
            <button
              type="button"
              onClick={onToggleTheme}
              className="btn btn-ghost btn-sm px-2 md:hidden"
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn btn-ghost btn-sm px-2 md:hidden"
              aria-label="Open settings"
              title="Settings"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <main
          ref={mainScrollRef}
          className="today-main-scroll min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-3.5 pt-3.5 pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:px-6 md:pt-4 md:pb-6 lg:px-8"
        >
        {activeTab !== 'today' && (
          <div className="mx-auto mb-2.5 w-full max-w-3xl">
            <ScreenNavBar
              onBack={handleSubTabBack}
              onHome={handleGoHomeTab}
              backLabel={activeTab === 'modes' && modesSub === 'dojo' ? 'All Modes' : 'Back'}
            />
          </div>
        )}
        {/* TAB 1: TODAY (Default) — Clean single-column layout */}
        {activeTab === 'today' && (
          <div className="today-clean-stack animate-tab-enter mx-auto flex w-full max-w-3xl flex-col gap-3.5" data-testid="today-clean-layout">
            {init.isPastDayPost && (
              <div
                className="subtile flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent/25 px-3.5 py-2 text-xs"
                data-testid="past-post-home-banner"
              >
                <span className="font-bold text-ink-2">
                  Opened from {init.postDaily.formattedDate} archive · Playing today&apos;s AtoZ
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onOpenFinalBoards && (
                    <button
                      type="button"
                      onClick={onOpenFinalBoards}
                      className="btn btn-ghost btn-sm px-2 text-xs"
                      data-testid="home-open-final-boards-btn"
                    >
                      Final boards
                    </button>
                  )}
                  {onPlayTodayPost && init.todayPostUrl && (
                    <button
                      type="button"
                      onClick={onPlayTodayPost}
                      className="btn btn-primary btn-sm px-2.5 text-xs"
                    >
                      Play today&apos;s challenge
                    </button>
                  )}
                </div>
              </div>
            )}
            {/* a) One compact line: "Day N · Dec 1" + streak + "Resets 5:30 AM IST" */}
            <div
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-0.5"
              data-testid="today-header-line"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-ink sm:text-lg">
                  Day {displayDayNumber} · {shortDateLabel}
                </h1>
                {profile && profile.streak > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-400/40 bg-amber-500/12 px-2 py-0.5 font-mono text-[11px] font-extrabold text-amber-700 dark:text-[#F5DFC9]">
                    <Flame className="h-3 w-3 text-amber-500" />
                    {profile.streak}d streak
                  </span>
                )}
                {profile && (profile.streakFreezes ?? 0) > 0 && (
                  <span
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-sky-400/40 bg-sky-500/12 px-2 py-0.5 font-mono text-[11px] font-extrabold text-sky-700 dark:text-sky-200"
                    title="Streak Freeze automatically protects your streak if you miss 1 day (max 2). Earn more at 3-day milestones or 4/4 Daily Grand Slam."
                    data-testid="today-streak-freeze-pill"
                  >
                    <Snowflake className="h-3 w-3 text-sky-500" />
                    {profile.streakFreezes} {profile.streakFreezes === 1 ? 'freeze' : 'freezes'}
                  </span>
                )}
                {livePulse && livePulse.runsToday > 0 && (
                  <span
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300"
                    data-testid="today-live-pulse-pill"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {livePulse.runsToday.toLocaleString()} runs today
                  </span>
                )}
              </div>

              <span
                className="inline-flex items-center gap-1 font-mono text-xs font-bold text-ink-2"
                data-testid="today-reset-label"
              >
                <Clock className="h-3.5 w-3.5 shrink-0 text-accent" />
                <span>{resetShortLabel}</span>
              </span>
            </div>

            {/* a) Big 1v1 / Solo Switch directly below "Resets 5:30 AM IST" + Today's Top 3 Podium */}
            {(() => {
              type PodiumDisplayRow = LeaderboardRow & { isBot?: boolean | undefined };
              const soloRows: PodiumDisplayRow[] = init.boards['today-solo']?.rows.slice(0, 3) ?? [];
              const duelRows: PodiumDisplayRow[] = init.boards['today-1v1']?.rows.slice(0, 3) ?? [];

              const mainColumns = [
                {
                  id: '1v1' as const,
                  title: '1v1',
                  rows: duelRows,
                  onPlay: loggedIn ? onStartDuelDaily : onRequireLogin,
                  playLabel: loggedIn ? 'Play 1v1' : 'Log in',
                  youText:
                    duelStatus.completed && duelStatus.rank !== null
                      ? `#${duelStatus.rank} of ${duelStatus.totalPlayers} today`
                      : 'Not played yet',
                },
                {
                  id: 'solo' as const,
                  title: 'Solo',
                  rows: soloRows,
                  onPlay: loggedIn ? onStartSoloDaily : onRequireLogin,
                  playLabel: loggedIn ? 'Race Solo' : 'Log in',
                  youText:
                    soloStatus.completed && soloStatus.rank !== null
                      ? `#${soloStatus.rank} of ${soloStatus.totalPlayers} today`
                      : 'Not played yet',
                },
              ];

              const activeCol =
                mainColumns.find((col) => col.id === podiumTab) ?? mainColumns[0]!;

              const renderPodiumColumn = (col: (typeof mainColumns)[number]) => {
                const first = col.rows[0] ?? null;
                const runners = col.rows.slice(1, 3);
                const yesterdayRows =
                  col.id === '1v1'
                    ? (livePulse?.yesterdayDuelTop3 ?? [])
                    : (livePulse?.yesterdaySoloTop3 ?? []);
                return (
                  <div
                    key={col.id}
                    className="subtile today-podium-col-box flex min-w-0 flex-col rounded-2xl p-2.5 sm:p-3"
                    data-testid={`today-podium-col-${col.id}`}
                  >
                    <div className="today-podium-body flex min-h-[168px] flex-col justify-between">
                      {!first ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
                          {yesterdayRows.length > 0 && (
                            <div
                              className="w-full rounded-xl border border-line/80 bg-black/3 px-2.5 py-1.5 text-left dark:bg-white/4"
                              data-testid={`today-yesterday-champions-${col.id}`}
                            >
                              <div className="mb-1 flex items-center justify-between font-mono text-[9.5px] font-extrabold uppercase tracking-wider text-ink-3">
                                <span>Yesterday&apos;s Champions</span>
                                <span>{livePulse?.yesterdayDayKey ?? ''}</span>
                              </div>
                              <div className="space-y-0.5">
                                {yesterdayRows.slice(0, 3).map((yRow) => (
                                  <div
                                    key={yRow.userId}
                                    className="flex items-center justify-between gap-2 text-[11px]"
                                  >
                                    <span className="min-w-0 flex-1 break-words font-bold leading-tight text-ink">
                                      <span className="mr-1 font-mono text-[10px] text-amber-600 dark:text-amber-300">
                                        #{yRow.rank}
                                      </span>
                                      {yRow.username}
                                    </span>
                                    <span className="shrink-0 font-mono text-[10px] font-extrabold text-ink-2">
                                      {yRow.displayValue}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          <p className="text-xs font-bold text-ink-2">No one yet. Be #1 today</p>
                          <button
                            type="button"
                            onClick={col.onPlay}
                            className="btn btn-primary btn-sm"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            {col.playLabel}
                          </button>
                        </div>
                      ) : (
                        <>
                          {/* #1 Podium Centerpiece (visually larger with crown) */}
                          <div className="today-podium-rank1 flex items-center rounded-xl border border-amber-400/45 bg-amber-500/10 p-2">
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <div className="relative shrink-0">
                                <AvatarCircle
                                  username={first.username}
                                  avatarUrl={first.avatarUrl}
                                  isBot={Boolean(first.isBot)}
                                  size="md"
                                />
                                <span
                                  className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] text-black shadow-xs"
                                  aria-label="Rank 1 crown"
                                >
                                  <Crown className="h-2.5 w-2.5 fill-current" />
                                </span>
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 items-center gap-1">
                                  <span className="shrink-0 font-mono text-[10px] font-extrabold text-amber-600 dark:text-amber-300">
                                    #1
                                  </span>
                                  {!first.isBot && <CountryFlag code={first.countryCode} size="inline" />}
                                  <span className="min-w-0 flex-1 break-words text-[11px] font-extrabold leading-tight text-ink sm:text-xs">
                                    {first.username}
                                  </span>
                                  {first.isBot && (
                                    <span className="shrink-0 rounded bg-black/10 px-1 py-0.5 font-mono text-[9px] font-extrabold uppercase text-ink-2 dark:bg-white/15">
                                      BOT
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 font-mono text-sm font-extrabold leading-tight text-ink">
                                  {first.displayValue}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* #2 and #3 */}
                          {[2, 3].map((slotRank, idx) => {
                            const row = runners[idx];
                            return (
                              <div
                                key={slotRank}
                                className="today-podium-runner flex items-center justify-between gap-2 rounded-lg bg-black/4 px-2 py-1.5 text-xs dark:bg-white/5"
                              >
                                {row ? (
                                  <>
                                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                      <span className="shrink-0 font-mono text-[10px] font-extrabold text-ink-3">
                                        #{slotRank}
                                      </span>
                                      <AvatarCircle
                                        username={row.username}
                                        avatarUrl={row.avatarUrl}
                                        isBot={Boolean(row.isBot)}
                                        size="xs"
                                      />
                                      {!row.isBot && <CountryFlag code={row.countryCode} size="inline" />}
                                      <span className="min-w-0 flex-1 break-words text-[11px] font-bold leading-tight text-ink">
                                        {row.username}
                                      </span>
                                      {row.isBot && (
                                        <span className="shrink-0 rounded bg-black/10 px-1 py-0.5 font-mono text-[9px] font-extrabold uppercase text-ink-2 dark:bg-white/15">
                                          BOT
                                        </span>
                                      )}
                                    </div>
                                    <span className="shrink-0 font-mono text-[11px] font-extrabold text-ink-2">
                                      {row.displayValue}
                                    </span>
                                  </>
                                ) : (
                                  <span className="font-mono text-[10px] font-bold text-ink-3">
                                    #{slotRank} · Open spot
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </>
                      )}
                    </div>
                  </div>
                );
              };

              return (
                <>
                  {/* Prominent full-width 1v1 / Solo segmented switch directly below Resets line */}
                  <div
                    role="tablist"
                    aria-label="Today's Top 3 board"
                    data-testid="today-podium-switch"
                    className="relative grid h-[52px] w-full shrink-0 grid-cols-2 rounded-2xl border border-line-strong bg-white/95 p-[2px] shadow-sm dark:border-white/12 dark:bg-[#1B1A18]"
                  >
                    <span
                      aria-hidden="true"
                      data-testid="today-podium-switch-thumb"
                      className={`pointer-events-none absolute top-[2px] bottom-[2px] left-[2px] w-[calc(50%-2px)] rounded-[14px] bg-gradient-to-b from-[#6C5EFF] to-[#5B4CFF] shadow-[0_2px_10px_rgba(91,76,255,0.35)] transition-transform duration-150 ease-out dark:from-[#F1B68D] dark:to-[#E49E70] dark:shadow-[0_2px_8px_rgba(235,168,123,0.35)] ${
                        podiumTab === 'solo' ? 'translate-x-full' : 'translate-x-0'
                      }`}
                    />
                    {mainColumns.map((col) => {
                      const selected = podiumTab === col.id;
                      const Icon = col.id === '1v1' ? Swords : Timer;
                      return (
                        <button
                          key={col.id}
                          ref={col.id === '1v1' ? podium1v1Ref : podiumSoloRef}
                          id={`today-podium-tab-${col.id}`}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          aria-controls="today-podium-panel"
                          tabIndex={selected ? 0 : -1}
                          onClick={() => selectPodiumTab(col.id)}
                          onKeyDown={handlePodiumSwitchKeyDown}
                          data-testid={`today-podium-switch-${col.id}`}
                          className={`relative z-10 flex h-12 min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] text-[17px] font-extrabold tracking-tight transition-colors duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                            selected
                              ? 'text-white dark:text-[#1C130C]'
                              : 'text-ink-2 hover:text-ink dark:text-[#F5F2EB] dark:hover:text-white'
                          }`}
                        >
                          <Icon className="h-[18px] w-[18px] shrink-0" />
                          <span>{col.title}</span>
                        </button>
                      );
                    })}
                  </div>

                  {daily.communityAuthorUsername && (
                    <div className="inline-flex w-fit items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
                      💡 Today&apos;s challenge by {daily.communityAuthorUsername}
                    </div>
                  )}

                  <section
                    id="today-podium-panel"
                    role="tabpanel"
                    aria-labelledby={`today-podium-tab-${activeCol.id}`}
                    className="glass-bezel today-podium-bezel"
                    data-testid="today-podium-section"
                  >
                    <div className="glass-chamber dot-matrix today-podium-chamber space-y-2.5 p-3 sm:p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Crown className="h-4 w-4 text-amber-500" />
                          <h2
                            className="text-base font-extrabold tracking-tight text-ink sm:text-lg"
                            data-testid="today-podium-title"
                          >
                            Today&apos;s Top 3 · {activeCol.title}
                          </h2>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => switchTab('rankings')}
                            className="cursor-pointer font-mono text-[11px] font-bold text-accent hover:underline"
                            data-testid="today-all-rankings-btn"
                          >
                            All Rankings →
                          </button>
                        </div>
                      </div>

                      {renderPodiumColumn(activeCol)}

                      {/* Single "You: #X of Y today" line across upfront 1v1 & Solo */}
                      <div
                        className="today-podium-you flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2 font-mono text-[11px] font-bold text-ink-2"
                        data-testid="today-podium-you-line"
                      >
                        <span className="text-ink-3">You:</span>
                        {mainColumns.map((col) => (
                          <span key={col.id}>
                            <strong className="text-ink">{col.title}</strong> {col.youText}
                          </span>
                        ))}
                      </div>
                    </div>
                  </section>
                </>
              );
            })()}

            {/* Daily 4-Mode Grand Slam Checklist Strip */}
            {(() => {
              const slamItems = [
                {
                  id: 'solo',
                  label: 'Solo',
                  done: Boolean(soloStatus.completed),
                  icon: Timer,
                  onClick: loggedIn ? onStartSoloDaily : onRequireLogin,
                },
                {
                  id: '1v1',
                  label: '1v1',
                  done: Boolean(duelStatus.completed),
                  icon: Swords,
                  onClick: loggedIn ? onStartDuelDaily : onRequireLogin,
                },
                {
                  id: 'twist',
                  label: 'Twist',
                  done: Boolean(twistStatus.completed),
                  icon: Zap,
                  onClick: loggedIn ? onStartTwistDaily : onRequireLogin,
                },
                {
                  id: 'troll',
                  label: 'Troll',
                  done: Boolean(trollStatus?.completed),
                  icon: Flame,
                  onClick: loggedIn ? onStartTrollDaily : onRequireLogin,
                },
              ];
              const doneCount = slamItems.filter((item) => item.done).length;
              const isGrandSlam = doneCount === 4;
              return (
                <div
                  className={`card rounded-2xl p-3 sm:p-3.5 ${
                    isGrandSlam ? 'border-win/40 ring-1 ring-win/25' : ''
                  }`}
                  data-testid="today-grand-slam-strip"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-ink-2">
                      <Trophy className={`h-3.5 w-3.5 ${isGrandSlam ? 'text-amber-500' : 'text-accent'}`} />
                      Daily Grand Slam
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-extrabold ${
                        isGrandSlam
                          ? 'bg-win/15 text-win'
                          : 'bg-accent/12 text-accent'
                      }`}
                      data-testid="today-grand-slam-count"
                    >
                      {isGrandSlam ? '4/4 COMPLETE!' : `${doneCount}/4 today`}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-1.5">
                    {slamItems.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={item.onClick}
                          data-testid={`grand-slam-${item.id}`}
                          className={`flex cursor-pointer items-center justify-center gap-1 rounded-xl border px-1.5 py-1.5 text-[11px] font-extrabold transition select-none ${
                            item.done
                              ? 'border-win/35 bg-win/12 text-win'
                              : 'border-line bg-black/3 text-ink-2 hover:border-accent/40 hover:text-ink dark:bg-white/5'
                          }`}
                        >
                          {item.done ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <Icon className="h-3.5 w-3.5 shrink-0 text-accent" />
                          )}
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-1">
                    {slamItems.map((item) => (
                      <div
                        key={`bar-${item.id}`}
                        className={`h-1 rounded-full transition-colors ${
                          item.done
                            ? isGrandSlam
                              ? 'bg-win'
                              : 'bg-accent'
                            : 'bg-black/8 dark:bg-white/10'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* b) Challenge Cards in strict order: Solo hero, 1v1, Twist, Troll, Cup */}
            <div className="card space-y-3 rounded-2xl p-4 sm:p-5" data-testid="today-card-solo">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                  <Timer className="h-3.5 w-3.5" />
                  TODAY&apos;S SOLO
                </span>
                <span className="rounded-full bg-black/5 px-2.5 py-0.5 font-mono text-[11px] font-bold text-ink-2 dark:bg-white/8">
                  {daily.solo.countdownSprint
                    ? `${formatLimitSeconds(daily.solo.limitMs)} blitz · Unlimited A–Z`
                    : `${daily.solo.letterCount} letters · ${formatLimitSeconds(daily.solo.limitMs)} limit`}
                </span>
              </div>

              <div className="space-y-1.5 overflow-visible">
                <h2 className="text-xl font-extrabold leading-tight tracking-tight text-ink sm:text-2xl">
                  {daily.solo.name}
                </h2>
                <p
                  className="overflow-visible whitespace-normal break-words text-xs font-semibold italic leading-relaxed text-ink-2 sm:text-sm"
                  data-testid="today-solo-tagline"
                >
                  &ldquo;{daily.trollLine}&rdquo;
                </p>
              </div>

              <div className="subtile flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs">
                {soloStatus.completed &&
                (daily.solo.countdownSprint
                  ? soloStatus.officialLettersCount !== null &&
                    soloStatus.officialLettersCount !== undefined
                  : soloStatus.officialTimeMs !== null) ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 font-bold text-win">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      {daily.solo.countdownSprint &&
                      typeof soloStatus.officialLettersCount === 'number'
                        ? `${soloStatus.officialLettersCount} ${soloStatus.officialLettersCount === 1 ? 'letter' : 'letters'}`
                        : formatMs(soloStatus.officialTimeMs!)}
                    </span>
                    <span className="font-mono font-bold text-ink-2">
                      {soloStatus.unverified
                        ? 'Pending review'
                        : soloStatus.rank !== null
                          ? `#${soloStatus.rank} of ${soloStatus.totalPlayers} today`
                          : 'Locked'}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-ink-2">
                      {daily.solo.countdownSprint
                        ? 'Highest letter count wins today'
                        : 'First finish locks your rank'}
                    </span>
                    <span className="font-mono font-bold text-ink-3">
                      {soloStatus.totalPlayers} played today
                    </span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={loggedIn ? onStartSoloDaily : onRequireLogin}
                className="btn btn-primary btn-lg w-full"
                data-testid="today-solo-btn"
              >
                <Timer className="h-4 w-4" />
                {!loggedIn
                  ? 'Log in to Race Solo'
                  : soloStatus.completed
                    ? daily.solo.countdownSprint
                      ? 'Beat your score'
                      : 'Beat your time'
                    : 'Race Solo'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            {/* c) Mode cards following Solo hero: 1v1, Twist, Troll, Cup */}
            <div className="flex flex-col gap-2.5" data-testid="today-mode-rows">
              {/* Row 1: Today's 1v1 */}
              <div
                className="card flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                data-testid="today-card-1v1"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="subtile mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-accent">
                    <Swords className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-extrabold text-ink">
                        1v1 · {daily.duel.name}
                      </span>
                      <span className="rounded-full bg-black/5 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 dark:bg-white/8">
                        {daily.duel.kind === 'win-streak'
                          ? '3 Wins'
                          : daily.duel.seriesFormat === 1
                            ? '1 round'
                            : daily.duel.seriesFormat === 5
                              ? 'Bo5'
                              : daily.duel.seriesFormat === 7
                                ? 'Bo7'
                                : 'Bo3'}{' '}
                        · {formatLimitSeconds(daily.duel.roundLimitMs)}
                      </span>
                    </div>
                    <p className="whitespace-normal break-words text-xs font-medium leading-snug text-ink-2">
                      {daily.duelHook}
                    </p>
                    <div className="pt-0.5 font-mono text-[11px] font-bold text-ink-3">
                      {duelStatus.completed && duelStatus.officialTimeMs !== null ? (
                        <span className="text-win">
                          ✓ {formatMs(duelStatus.officialTimeMs)}
                          {duelStatus.rank !== null ? ` · #${duelStatus.rank} today` : ''}
                        </span>
                      ) : daily.duel.kind === 'win-streak' && duelStatus.streakCount > 0 ? (
                        <span className="text-accent">
                          Streak {duelStatus.streakCount}/3 wins
                        </span>
                      ) : (
                        'Head-to-head live duel'
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={loggedIn ? onStartDuelDaily : onRequireLogin}
                  className="btn btn-primary btn-card-cta w-full shrink-0 sm:w-auto"
                  data-testid="today-1v1-btn"
                >
                  {!loggedIn ? 'Log in' : '1v1 Me'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>

              {/* Collapsible "More" section (collapsed by default): Twist, Troll, and Daily Cup */}
              <div className="space-y-2.5" data-testid="home-more-section">
                <button
                  type="button"
                  onClick={() => setMoreOpen((prev) => !prev)}
                  aria-expanded={moreOpen}
                  aria-controls="home-more-panel"
                  className="card flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition hover:border-accent"
                  data-testid="home-more-toggle"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-ink">More</div>
                    <div className="text-xs font-medium text-ink-2">
                      Twist, Troll &amp; Daily Cup
                    </div>
                  </div>
                  <span className="subtile inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-ink-2">
                    {moreOpen ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </span>
                </button>

                {moreOpen && (
                  <div
                    id="home-more-panel"
                    className="space-y-2.5"
                    data-testid="home-more-content"
                  >
                    {/* Twist, Troll & Cup Top 3 Mini-Boards (real players only, no bots) */}
                    {(() => {
                      const isHumanRowId = (uid: string) =>
                        !uid.startsWith('bot:') && !uid.startsWith('bot-') && !uid.startsWith('cupbot-');
                      const twistRows = (init.boards['today-twist']?.rows ?? [])
                        .filter((r) => isHumanRowId(r.userId))
                        .slice(0, 3);
                      const trollRows = (init.boards['today-troll']?.rows ?? [])
                        .filter((r) => isHumanRowId(r.userId))
                        .slice(0, 3);
                      const cupRows = (cupSummary.topPodium ?? [])
                        .filter((p) => !p.isBot && isHumanRowId(p.userId))
                        .slice(0, 3)
                        .map((p) => ({
                          displayName: p.username,
                          displayValue: p.displayValue || p.placeLabel,
                        }));

                      const moreBoards = [
                        {
                          id: 'twist',
                          title: 'Twist',
                          rows: twistRows.map((r) => ({
                            displayName: r.username,
                            displayValue: r.displayValue,
                          })),
                          youText:
                            twistStatus.completed && twistStatus.rank !== null
                              ? `#${twistStatus.rank}`
                              : 'Not played',
                        },
                        {
                          id: 'troll',
                          title: 'Troll',
                          rows: trollRows.map((r) => ({
                            displayName: r.username,
                            displayValue: r.displayValue,
                          })),
                          youText:
                            trollStatus?.completed && trollStatus.rank !== null
                              ? `#${trollStatus.rank}`
                              : 'Not played',
                        },
                        {
                          id: 'cup',
                          title: 'Cup',
                          rows: cupRows,
                          youText: cupYourRankLabel !== '—' ? cupYourRankLabel : 'Not entered',
                        },
                      ];

                      return (
                        <div
                          className="grid grid-cols-1 gap-2 md:grid-cols-3"
                          data-testid="home-more-boards"
                        >
                          {moreBoards.map((board) => (
                            <div
                              key={board.id}
                              className="subtile flex min-h-[132px] flex-col rounded-2xl p-3"
                              data-testid={`home-more-board-${board.id}`}
                            >
                              <div className="mb-2 flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                                  {board.title} Top 3
                                </span>
                              </div>
                              {board.rows.length === 0 ? (
                                <div
                                  className="flex flex-1 items-center justify-center py-2 text-center"
                                  data-testid={`home-more-board-empty-${board.id}`}
                                >
                                  <p className="text-xs font-medium text-ink-3">No scores yet</p>
                                </div>
                              ) : (
                                <div className="flex-1 space-y-1.5">
                                  {board.rows.map((row, idx) => (
                                    <div
                                      key={`${board.id}-${idx}`}
                                      className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 font-sans text-xs tabular-nums"
                                    >
                                      <span className="font-bold text-ink-3">#{idx + 1}</span>
                                      <span
                                        className="min-w-0 truncate font-bold text-ink"
                                        title={row.displayName}
                                      >
                                        {row.displayName}
                                      </span>
                                      <span className="shrink-0 text-right font-semibold text-ink-2">
                                        {row.displayValue}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div
                                className="mt-2 border-t border-line pt-1.5 font-sans text-[11px] font-semibold text-ink-3"
                                data-testid={`home-more-board-you-${board.id}`}
                              >
                                You: {board.youText}
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}

                    {/* Row 2: Daily Twist */}
                    <div
                      className="card flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      data-testid="today-twist-card"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="subtile mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-purple-600 dark:text-purple-300">
                          <Zap className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-sm font-extrabold text-ink">
                              Twist · {twistStatus.twist.name}
                            </span>
                            <span className="rounded-full bg-black/5 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 dark:bg-white/8">
                              Boss: {twistStatus.boss.name} ({formatMs(twistStatus.bossTargetMs)})
                            </span>
                          </div>
                          <p className="whitespace-normal break-words text-xs font-medium leading-snug text-ink-2">
                            {twistStatus.twist.rule}
                          </p>
                          <div className="pt-0.5 font-mono text-[11px] font-bold text-ink-3">
                            {twistStatus.completed && twistStatus.officialTimeMs !== null ? (
                              <span className="text-win">
                                ✓ {formatMs(twistStatus.officialTimeMs)}
                                {twistStatus.rank ? ` · #${twistStatus.rank} today` : ''}
                              </span>
                            ) : twistStatus.beatenByCount >= 5 ? (
                              `${twistStatus.beatenByCount} beat boss today`
                            ) : (
                              `Beat ${twistStatus.boss.name} for the Boss badge`
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={loggedIn ? onStartTwistDaily : onRequireLogin}
                        className="btn btn-primary btn-card-cta w-full shrink-0 sm:w-auto"
                        data-testid="play-twist-btn"
                      >
                        {loggedIn ? 'Play Twist' : 'Log in'}
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Row 3: Daily Troll ("The Gremlin") */}
                    {trollStatus && (
                      <div
                        className="card flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                        data-testid="today-troll-card"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <span className="subtile mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base">
                            👹
                          </span>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-sm font-extrabold text-ink">
                                Troll · The Gremlin
                              </span>
                              {trollStatus.chaosVariant && (
                                <span
                                  className="rounded-full bg-lime-500/15 px-2 py-0.5 font-mono text-[10px] font-extrabold text-lime-700 dark:text-lime-300"
                                  data-testid="today-troll-variant-badge"
                                >
                                  {trollStatus.chaosVariant.badge}
                                </span>
                              )}
                              <span className="rounded-full bg-black/5 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 dark:bg-white/8">
                                {trollStatus.difficultyLabel ?? 'Today'} · Target{' '}
                                {formatMs(trollStatus.gremlinTargetMs)}
                              </span>
                            </div>
                            <p className="whitespace-normal break-words text-xs font-medium leading-snug text-ink-2">
                              {trollStatus.chaosVariant?.tagline ??
                                `${trollStatus.pranks.length} secret pranks seeded for everyone today — beat The Gremlin for Gremlin Slayer.`}{' '}
                              ({trollStatus.pranks.length} pranks ·{' '}
                              {trollStatus.clickOnly ? 'On-screen keys only' : 'Keyboard & tap'})
                            </p>
                            <div className="pt-0.5 font-mono text-[11px] font-bold text-ink-3">
                              {trollStatus.completed && trollStatus.officialTimeMs !== null ? (
                                <span className="text-win">
                                  ✓ {formatMs(trollStatus.officialTimeMs)}
                                  {trollStatus.rank ? ` · #${trollStatus.rank}` : ''}
                                  {trollStatus.beatGremlin ? ' · Slayer' : ''}
                                </span>
                              ) : trollStatus.trollStreak > 0 ? (
                                `${trollStatus.trollStreak}d troll streak`
                              ) : (
                                'Face today’s pranks'
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={loggedIn ? onStartTrollDaily : onRequireLogin}
                          className="btn btn-primary btn-card-cta w-full shrink-0 sm:w-auto"
                          data-testid="play-troll-btn"
                        >
                          {!loggedIn
                            ? 'Log in'
                            : trollStatus.completed
                              ? 'Replay Troll'
                              : 'Play Troll'}
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      </div>
                    )}

                    {/* Row 4: Daily Cup */}
                    <div
                      className="card flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      data-testid="today-cup-card"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="subtile mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-amber-600 dark:text-amber-300">
                          <Trophy className="h-4 w-4" />
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-sm font-extrabold text-ink">Daily Cup</span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-extrabold ${cupStatusChipCls}`}
                              data-testid="today-cup-status-pill"
                            >
                              {cupStatusChip}
                            </span>
                            <button
                              type="button"
                              onClick={() => onReplayFeatureExplainer('cup')}
                              className="subtile inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[11px] font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                              aria-label="What is Daily Cup?"
                              title="What is Daily Cup?"
                              data-testid="feature-help-cup"
                            >
                              ?
                            </button>
                          </div>
                          <p className="whitespace-normal break-words text-xs font-medium leading-snug text-ink-2">
                            {cupDecided && cupBotsWon
                              ? "Bots won your bracket — try again tomorrow."
                              : cupDecided
                                ? `${cupSummary.champion?.username ?? 'Champion'} won the Cup — watch the Final replay.`
                                : cup?.viewerEliminated
                                  ? "You're out — view bracket & Today's Standings."
                                  : `Async Ghost Tournament · Join anytime, play straight through.`}
                          </p>
                          <div className="pt-0.5 font-mono text-[11px] font-bold text-ink-3">
                            {cupPlayableMatch
                              ? `Up next: ${cupPlayableMatch.roundLabel} (Bo${cupPlayableMatch.seriesFormat})`
                              : cupSummary.joined
                                ? `Entered · ${cup?.humanEntrantCount ?? cupSummary.entrantCount} ${(cup?.humanEntrantCount ?? cupSummary.entrantCount) === 1 ? 'player' : 'players'}`
                                : (cup?.humanEntrantCount ?? 0) > 0
                                  ? `${cup?.humanEntrantCount} contenders today · ${((cup?.groups?.length ?? 0) > 0 ? cup!.groups.length * 4 : (cup?.bracketSize ?? 4) * 2)}-player field`
                                  : `Open all day · ${(cup?.bracketSize ?? 4) * 2}-player GSL bracket`}
                          </div>
                        </div>
                      </div>

                      {cupPlayableMatch || (cupSummary.viewerHasPlayableMatch && !cupDecided) ? (
                        <button
                          type="button"
                          disabled={cupStartingMatch}
                          onClick={() =>
                            onTriggerFeature('cup', () => {
                              if (!loggedIn) {
                                onRequireLogin();
                              } else if (cupPlayableMatch) {
                                onPlayCupMatch(cupPlayableMatch);
                              } else {
                                commitSwitchTab('cup');
                              }
                            })
                          }
                          className="btn btn-primary btn-card-cta w-full shrink-0 sm:w-auto"
                          data-testid="today-cup-action-btn"
                        >
                          <Play className="h-4 w-4 fill-current" />
                          {cupStartingMatch ? 'Starting...' : 'Play Match'}
                        </button>
                      ) : cupDecided ? (
                        <button
                          type="button"
                          onClick={() => switchTab('cup')}
                          className="btn btn-primary btn-card-cta w-full shrink-0 sm:w-auto"
                          data-testid="today-cup-action-btn"
                        >
                          <Play className="h-4 w-4 fill-current" />
                          Watch Final
                        </button>
                      ) : cupSummary.canJoin && !cupSummary.joined ? (
                        <button
                          type="button"
                          disabled={cupJoining}
                          onClick={() =>
                            onTriggerFeature('cup', () => {
                              if (!loggedIn) onRequireLogin();
                              else onJoinCup();
                            })
                          }
                          className="btn btn-primary btn-card-cta w-full shrink-0 sm:w-auto"
                          data-testid="today-cup-action-btn"
                        >
                          {!loggedIn ? 'Log in' : cupJoining ? 'Joining...' : 'Join Cup'}
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => switchTab('cup')}
                          className="btn btn-primary btn-card-cta w-full shrink-0 sm:w-auto"
                          data-testid="today-cup-action-btn"
                        >
                          View Cup
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* d) "Your day": compact rank strip across all modes */}
            <div className="card space-y-2 rounded-2xl p-3.5" data-testid="today-your-day-strip">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-ink-3">
                  Your day
                </span>
                <button
                  type="button"
                  onClick={() => switchTab('rankings')}
                  className="cursor-pointer font-mono text-[11px] font-bold text-accent hover:underline"
                >
                  All Rankings →
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1.5 text-center">
                {[
                  {
                    label: 'Solo',
                    value: soloStatus.rank !== null ? `#${soloStatus.rank}` : '—',
                    done: soloStatus.completed,
                  },
                  {
                    label: '1v1',
                    value: duelStatus.rank !== null ? `#${duelStatus.rank}` : '—',
                    done: duelStatus.completed,
                  },
                  {
                    label: 'Twist',
                    value: twistStatus.rank !== null ? `#${twistStatus.rank}` : '—',
                    done: twistStatus.completed,
                  },
                  {
                    label: 'Troll',
                    value: trollStatus?.rank != null ? `#${trollStatus.rank}` : '—',
                    done: Boolean(trollStatus?.completed),
                  },
                  {
                    label: 'Cup',
                    value: cupYourRankLabel,
                    done: cupSummary.joined,
                  },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => switchTab(item.label === 'Cup' ? 'cup' : 'rankings')}
                    className="subtile flex min-w-0 cursor-pointer flex-col items-center rounded-xl px-1.5 py-2 transition hover:border-accent"
                  >
                    <span className="text-[10px] font-bold text-ink-3">{item.label}</span>
                    <span
                      className={`mt-0.5 truncate font-mono text-xs font-extrabold ${
                        item.done ? 'text-accent' : 'text-ink-2'
                      }`}
                    >
                      {item.value}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: 1v1 VS STAGE */}
        {activeTab === '1v1' && (
          <div className="animate-tab-enter m-auto flex w-full max-w-4xl flex-col items-center space-y-4 py-2 text-center sm:space-y-5 sm:py-4">
            <button
              type="button"
              onClick={() => switchTab('modes')}
              className="subtile inline-flex cursor-pointer items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold text-ink transition hover:border-accent"
            >
              <Swords className="h-3.5 w-3.5 text-accent" />
              <span>Ranked 1v1 · Best of 3</span>
              <span className="text-accent">Modes →</span>
            </button>

            <div className="glass-bezel w-full">
              <div className="glass-chamber dot-matrix grid grid-cols-1 items-center gap-4 p-4 sm:grid-cols-[1fr_auto_1fr] sm:gap-6 sm:p-7">
                {/* Player Pod */}
                <div className="flex flex-col items-center">
                  <div className="relative">
                    <AvatarCircle
                      username={profile?.username ?? 'Player'}
                      avatarUrl={profile?.avatarUrl}
                      size="lg"
                    />
                    <span
                      className="subtile absolute -right-2 -bottom-1 flex h-6 w-6 items-center justify-center rounded-full shadow-xs"
                      title={playerCountry.name}
                    >
                      <CountryFlag code={playerCountry.code} size="inline" />
                    </span>
                  </div>
                  <div className="mt-3 text-base font-extrabold text-ink">
                    {profile?.username ?? 'Player'}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
                    {placed ? (
                      <TierBadge
                        tier={tierInfo.tier.name}
                        size="xs"
                        labelOverride={tierInfo.label}
                      />
                    ) : (
                      <span className="rounded-full border border-line bg-black/5 px-2.5 py-0.5 font-mono text-[10px] font-bold text-ink-2 dark:bg-white/8">
                        {formatPlacementLabel(rankedPlayed)}
                      </span>
                    )}
                    <span className="text-ink-3" aria-hidden="true">·</span>
                    <span className="font-mono text-xs font-extrabold text-accent">{elo} Elo</span>
                  </div>
                </div>

                {/* Center VS */}
                <div className="font-mono text-2xl font-extrabold tracking-widest text-accent sm:text-3xl">
                  VS
                </div>

                {/* Opponent Pod */}
                <div className="flex flex-col items-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-dashed border-ink-3/40 bg-white/50 font-mono text-xl font-extrabold text-ink-3 dark:bg-white/5">
                    ?
                  </div>
                  <div className="mt-3 text-base font-bold text-ink-3">Opponent</div>
                  <div className="mt-1 font-mono text-xs font-semibold text-ink-3">
                    Elo matched · Live 1v1
                  </div>
                </div>
              </div>
            </div>

            {/* Max 2 Big Action Buttons */}
            <div className="grid w-full max-w-md grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() =>
                  onTriggerFeature('ranked', loggedIn ? onStartRanked : onRequireLogin)
                }
                className="btn btn-primary btn-lg w-full"
              >
                <Swords className="h-4 w-4" />
                Play Match
              </button>

              <button
                type="button"
                onClick={() =>
                  onTriggerFeature('invite', loggedIn ? onOpenFriendDuel : onRequireLogin)
                }
                className="btn btn-secondary btn-lg w-full"
                data-testid="invite-friend-btn"
              >
                <Users className="h-4 w-4" />
                Invite a friend
              </button>
            </div>

            <div className="relative w-full max-w-md">
              <button
                type="button"
                onClick={() => onTriggerFeature('challenges', onOpenMyChallenges)}
                className="card flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3.5 pr-12 text-left transition hover:border-accent"
                data-testid="open-challenges-hub-btn"
              >
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-ink">Challenges</div>
                  <div className="text-xs text-ink-2">
                    Create, join and track custom challenges · 3 per day
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-accent" />
              </button>
              <button
                type="button"
                onClick={() => onReplayFeatureExplainer('challenges')}
                className="subtile absolute top-1/2 right-3 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                aria-label="What is Challenges?"
                title="What is Challenges?"
              >
                ?
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: MODES */}
        {activeTab === 'modes' && (
          <div key={`modes-${modesSub}`} className="animate-tab-enter w-full space-y-5">
            {modesSub === 'grid' ? (
              <>
                <div>
                  <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
                    Game Modes
                  </h1>
                  <p className="text-xs font-medium text-ink-2 sm:text-sm">
                    Pick how you want to race from A to Z.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2" data-testid="modes-grid">
                  {/* 1. Ranked 1v1 */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerFeature('ranked', loggedIn ? onStartRanked : onRequireLogin)
                      }
                      className="card group flex h-full w-full cursor-pointer flex-col items-start justify-between gap-5 rounded-2xl p-5 text-left transition hover:-translate-y-0.5 hover:border-accent"
                      data-testid="modes-ranked-card"
                    >
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-[var(--color-accent-ink)]">
                        <Swords className="h-5 w-5" />
                      </span>
                      <div className="w-full">
                        <div className="flex items-center justify-between">
                          <span className="text-base font-extrabold text-ink">Ranked 1v1</span>
                          <ArrowRight className="h-4 w-4 text-accent transition group-hover:translate-x-1" />
                        </div>
                        <p className="mt-1 text-xs font-medium text-ink-2">
                          {loggedIn
                            ? `Best of 3 · ${placed ? tierInfo.label : formatPlacementLabel(rankedPlayed)} (${elo} Elo)`
                            : 'Log in to compete for Elo'}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onReplayFeatureExplainer('ranked')}
                      className="subtile absolute top-3.5 right-3.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                      aria-label="What is Ranked 1v1?"
                      title="What is Ranked 1v1?"
                      data-testid="feature-help-ranked"
                    >
                      ?
                    </button>
                  </div>

                  {/* 2. Invite a friend */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerFeature('invite', loggedIn ? onOpenFriendDuel : onRequireLogin)
                      }
                      className="card group flex h-full w-full cursor-pointer flex-col items-start justify-between gap-5 rounded-2xl p-5 text-left transition hover:-translate-y-0.5 hover:border-accent"
                      data-testid="modes-invite-card"
                    >
                      <span className="subtile flex h-10 w-10 items-center justify-center rounded-xl text-accent">
                        <Users className="h-5 w-5" />
                      </span>
                      <div className="w-full">
                        <div className="flex items-center justify-between">
                          <span className="text-base font-extrabold text-ink">Invite a friend</span>
                          <ArrowRight className="h-4 w-4 text-ink-2 transition group-hover:translate-x-1" />
                        </div>
                        <p className="mt-1 text-xs font-medium text-ink-2">
                          Share a direct 1v1 lobby invite link · Bo3 or Bo5
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onReplayFeatureExplainer('invite')}
                      className="subtile absolute top-3.5 right-3.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                      aria-label="What is Invite a friend?"
                      title="What is Invite a friend?"
                      data-testid="feature-help-invite"
                    >
                      ?
                    </button>
                  </div>

                  {/* 3. Challenges */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => onTriggerFeature('challenges', onOpenMyChallenges)}
                      className="card group flex h-full w-full cursor-pointer flex-col items-start justify-between gap-5 rounded-2xl p-5 text-left transition hover:-translate-y-0.5 hover:border-accent"
                      data-testid="modes-challenges-card"
                    >
                      <span className="subtile flex h-10 w-10 items-center justify-center rounded-xl text-purple-500">
                        <Swords className="h-5 w-5" />
                      </span>
                      <div className="w-full">
                        <div className="flex items-center justify-between">
                          <span className="text-base font-extrabold text-ink">Challenges</span>
                          <ArrowRight className="h-4 w-4 text-ink-2 transition group-hover:translate-x-1" />
                        </div>
                        <p className="mt-1 text-xs font-medium text-ink-2">
                          Create, join and track custom challenges · 3 per day
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onReplayFeatureExplainer('challenges')}
                      className="subtile absolute top-3.5 right-3.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                      aria-label="What is Challenges?"
                      title="What is Challenges?"
                      data-testid="feature-help-challenges"
                    >
                      ?
                    </button>
                  </div>

                  {/* 4. Bot Dojo */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => onTriggerFeature('dojo', () => setModesSub('dojo'))}
                      className="card group flex h-full w-full cursor-pointer flex-col items-start justify-between gap-5 rounded-2xl p-5 text-left transition hover:-translate-y-0.5 hover:border-accent"
                      data-testid="modes-dojo-card"
                    >
                      <span className="subtile flex h-10 w-10 items-center justify-center rounded-xl text-win">
                        <Bot className="h-5 w-5" />
                      </span>
                      <div className="w-full">
                        <div className="flex items-center justify-between">
                          <span className="text-base font-extrabold text-ink">Bot Dojo</span>
                          <ArrowRight className="h-4 w-4 text-ink-2 transition group-hover:translate-x-1" />
                        </div>
                        <p className="mt-1 text-xs font-medium text-ink-2">
                          7 tiered training bots from Bronze to Grandmaster
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onReplayFeatureExplainer('dojo')}
                      className="subtile absolute top-3.5 right-3.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                      aria-label="What is Bot Dojo?"
                      title="What is Bot Dojo?"
                      data-testid="feature-help-dojo"
                    >
                      ?
                    </button>
                  </div>

                  {/* 5. Solo Sprint */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerFeature('sprint', loggedIn ? onStartSprint : onRequireLogin)
                      }
                      className="card group flex h-full w-full cursor-pointer flex-col items-start justify-between gap-5 rounded-2xl p-5 text-left transition hover:-translate-y-0.5 hover:border-accent"
                      data-testid="modes-sprint-card"
                    >
                      <span className="subtile flex h-10 w-10 items-center justify-center rounded-xl text-amber-500">
                        <Zap className="h-5 w-5" />
                      </span>
                      <div className="w-full">
                        <div className="flex items-center justify-between">
                          <span className="text-base font-extrabold text-ink">Solo Sprint</span>
                          <ArrowRight className="h-4 w-4 text-ink-2 transition group-hover:translate-x-1" />
                        </div>
                        <p className="mt-1 text-xs font-medium text-ink-2">
                          {profile?.sprintPbMs
                            ? `Personal Best · ${formatMs(profile.sprintPbMs)}`
                            : 'Pure A→Z speed trial + ghost race'}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onReplayFeatureExplainer('sprint')}
                      className="subtile absolute top-3.5 right-3.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                      aria-label="What is Solo Sprint?"
                      title="What is Solo Sprint?"
                      data-testid="feature-help-sprint"
                    >
                      ?
                    </button>
                  </div>

                  {/* 6. Daily Cup */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => onTriggerFeature('cup', () => switchTab('cup'))}
                      className="card group flex h-full w-full cursor-pointer flex-col items-start justify-between gap-5 rounded-2xl p-5 text-left transition hover:-translate-y-0.5 hover:border-accent"
                      data-testid="modes-cup-card"
                    >
                      <span className="subtile flex h-10 w-10 items-center justify-center rounded-xl text-amber-500">
                        <Trophy className="h-5 w-5" />
                      </span>
                      <div className="w-full">
                        <div className="flex items-center justify-between">
                          <span className="text-base font-extrabold text-ink">Daily Cup</span>
                          <ArrowRight className="h-4 w-4 text-ink-2 transition group-hover:translate-x-1" />
                        </div>
                        <p className="mt-1 text-xs font-medium text-ink-2">
                          {cupPlayableMatch
                            ? `Next match ready: ${cupPlayableMatch.roundLabel}`
                            : 'Async Ghost Tournament · GSL groups & Bo5 Finals'}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onReplayFeatureExplainer('cup')}
                      className="subtile absolute top-3.5 right-3.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                      aria-label="What is Daily Cup?"
                      title="What is Daily Cup?"
                      data-testid="feature-help-modes-cup"
                    >
                      ?
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <div className="glass-bezel">
                  <div className="glass-chamber space-y-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-extrabold text-ink">Bot Dojo</h2>
                        <p className="text-xs text-ink-2">Offline sparring — ready up &amp; warm up.</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(['classic', 'reverse', 'shuffled'] as SequenceMode[]).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setDojoSeq(m)}
                            className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold ${
                              dojoSeq === m
                                ? 'bg-accent text-[var(--color-accent-ink)]'
                                : 'subtile text-ink-2'
                            }`}
                          >
                            {SEQUENCE_LABELS[m]}
                          </button>
                        ))}
                        {([3, 5] as SeriesFormat[]).map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setDojoFmt(f)}
                            className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold ${
                              dojoFmt === f
                                ? 'bg-accent text-[var(--color-accent-ink)]'
                                : 'subtile text-ink-2'
                            }`}
                          >
                            Bo{f}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="bot-dojo-presets">
                      {BOT_PRESETS.map((bot) => (
                        <button
                          key={bot.id}
                          type="button"
                          onClick={() => onStartBotDojo(bot, dojoSeq, dojoFmt)}
                          data-testid={`bot-dojo-preset-${bot.id}`}
                          className="subtile flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition hover:border-accent"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                              <span
                                className="text-[13px] font-extrabold leading-tight text-ink whitespace-normal break-words sm:text-sm"
                                data-testid={`bot-dojo-name-${bot.id}`}
                              >
                                {bot.name}
                              </span>
                              <TierBadge tier={bot.tier} size="xs" />
                            </div>
                            <div className="mt-0.5 text-[11px] leading-snug text-ink-2 whitespace-normal break-words">
                              {bot.tagline}
                            </div>
                          </div>
                          <ArrowRight className="h-4 w-4 shrink-0 text-accent" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3B: KEYBOARD SKINS STUDIO */}
        {activeTab === 'skins' && (
          <div className="animate-tab-enter">
            <SkinsView
              profile={profile}
              settings={settings}
              audioProfile={audioProfile}
              onUpdateSetting={onUpdateSetting}
            />
          </div>
        )}

        {/* TAB 3: DAILY CUP */}
        {activeTab === 'cup' && (
          <div className="animate-tab-enter">
            <CupView
              cup={cup}
              loading={cupLoading}
              joining={cupJoining}
              startingMatch={cupStartingMatch}
              profile={profile}
              loggedIn={loggedIn}
              postNumber={daily.postNumber}
              todayPostUrl={init.todayPostUrl}
              theme={theme}
              onRefresh={onRefreshCup}
              onJoinCup={onJoinCup}
              onPlayMatch={onPlayCupMatch}
              onRequireLogin={onRequireLogin}
              onExplain={() => onReplayFeatureExplainer('cup')}
            />
          </div>
        )}

        {/* TAB 4: RANKINGS */}
        {activeTab === 'rankings' && (
          <div className="animate-tab-enter">
            <BoardsView
              boards={init.boards}
              cupSummary={cupSummary}
              livePulse={livePulse}
              dayKey={init.postDayKey}
              profile={profile}
              rankedStanding={rankedStanding}
              onRefresh={onRefreshBoards}
              refreshing={refreshingBoards}
              onExplain={() => onReplayFeatureExplainer('rankings')}
            />
          </div>
        )}

        {/* TAB 5: CAREER */}
        {activeTab === 'career' && (
          <div className="animate-tab-enter">
            {profile ? (
              <CareerView
                profile={profile}
                rankedStanding={rankedStanding}
                soloStatus={soloStatus}
                postNumber={daily.postNumber}
                todayPostUrl={init.todayPostUrl}
                theme={theme}
                onOpenCountryPicker={onOpenCountryPicker}
                onOpenMyChallenges={onOpenMyChallenges}
                onExplain={() => onReplayFeatureExplainer('career')}
              />
            ) : (
            <div className="mx-auto max-w-md space-y-3 py-6 text-center">
              <button
                type="button"
                onClick={() => onTriggerFeature('challenges', onOpenMyChallenges)}
                className="card flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left transition hover:border-accent"
                data-testid="career-challenges-card"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-extrabold text-ink">Challenges</div>
                  <div className="text-xs font-medium text-ink-2">
                    Create, join and track custom challenges · 3 per day
                  </div>
                </div>
                <span className="shrink-0 font-mono text-xs font-extrabold text-accent">Open →</span>
              </button>

              <div className="card relative space-y-4 rounded-3xl p-6">
                <button
                  type="button"
                  onClick={() => onReplayFeatureExplainer('career')}
                  className="subtile absolute top-4 right-4 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-xs font-extrabold text-ink-2 transition hover:border-accent hover:text-accent"
                  aria-label="What is Career?"
                  title="What is Career?"
                  data-testid="career-view-help-btn"
                >
                  ?
                </button>
                <h2 className="text-lg font-extrabold text-ink">Log in to view your Career</h2>
                <p className="text-xs text-ink-2">
                  Sign in to track PBs, streaks, Elo rating, and your slowest-letter heatmap.
                </p>
                <button type="button" onClick={onRequireLogin} className="btn btn-primary w-full">
                  <LogIn className="h-4 w-4" />
                  Log in
                </button>
              </div>
            </div>
          )}
          </div>
        )}
        <div className="h-5 shrink-0" aria-hidden="true" />
        </main>

        {/* Fixed Mobile Bottom Navigation Bar (< 768px) — all 7 tabs visible with thumb reach */}
        <nav
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-7 border-t border-line/80 bg-[var(--color-surface)]/98 px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(15,23,42,0.06)] md:hidden dark:shadow-[0_-4px_24px_rgba(0,0,0,0.45)]"
          aria-label="Primary navigation"
          data-testid="mobile-bottom-nav"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                onTouchStart={() => preloadTabChunk(item.id)}
                onMouseEnter={() => preloadTabChunk(item.id)}
                onFocus={() => preloadTabChunk(item.id)}
                aria-current={active ? 'page' : undefined}
                data-testid={`mobile-nav-${item.id}`}
                className={`flex min-w-0 cursor-pointer touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[9.5px] font-extrabold transition select-none sm:text-[10px] ${
                  active
                    ? 'bg-accent/14 text-accent'
                    : 'text-ink-2 active:bg-black/5 dark:active:bg-white/5'
                }`}
              >
                <Icon className="h-[17px] w-[17px] shrink-0 sm:h-[18px] sm:w-[18px]" />
                <span className="max-w-full truncate px-0.5 leading-tight">
                  {item.id === 'rankings' ? (
                    <>
                      <span className="sm:hidden">Ranks</span>
                      <span className="hidden sm:inline">Rankings</span>
                    </>
                  ) : (
                    item.label
                  )}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {ruleDebugEnabled && (
        <div
          data-testid="rule-debug-overlay"
          className="pointer-events-none fixed left-2 bottom-20 z-50 max-w-xs rounded-xl border border-indigo-400/40 bg-black/85 p-2.5 font-mono text-[10px] text-indigo-200 shadow-xl sm:bottom-2"
        >
          <div className="font-extrabold text-white">TODAY RULE DEBUG ({daily.dayKey})</div>
          <div>solo: {daily.solo.ruleId ?? daily.solo.kind} → {daily.solo.explainerClipId ?? '?'}</div>
          <div>1v1: {daily.duel.ruleId ?? daily.duel.kind} → {daily.duel.explainerClipId ?? '?'}</div>
          <div>
            twist: {twistStatus.twist.ruleId ?? twistStatus.twist.id} →{' '}
            {twistStatus.twist.explainerClipId ?? '?'}
          </div>
          <div>troll: {'troll:gremlin'}</div>
        </div>
      )}
    </div>
  );
}
