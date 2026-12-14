import { useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Crown,
  Ghost,
  Home,
  Lock,
  Pencil,
  Play,
  Radio,
  RefreshCw,
  Share2,
  ShieldCheck,
  Swords,
  Trophy,
  Users,
  VolumeX,
  Volume2,
  X,
} from 'lucide-react';
import { showToast } from '../utils/toast';
import { formatLocalTimeWithZone } from '../../shared/calendar';
import { formatChallengeGapSeconds } from '../../shared/customChallenge';
import {
  buildCustomChallengeSharePayload,
  generateChallengeJoinCode,
} from '../../shared/shareLinks';
import type { CustomChallengeView, PlayerProfile } from '../../shared/types';
import { apiClient } from '../engine/apiClient';
import { copyTextToClipboard } from '../engine/shareCard';
import { soundEngine } from '../engine/soundEngine';
import { formatLimitSeconds, formatMs } from '../engine/typingEngine';
import { AvatarCircle } from './AvatarBadge';
import { CountryFlag } from './CountryFlag';
import {
  CreateChallengeForm,
  type EditCustomChallengeSubmitParams,
} from './CreateCustomChallengeModal';
import { ResultImageActions } from './ResultImageActions';
import { TopAudioControls } from './TopAudioControls';

type CustomChallengeViewPanelProps = {
  view: CustomChallengeView;
  profile: PlayerProfile | null;
  loggedIn: boolean;
  initialFocusResults?: boolean | undefined;
  todayPostUrl?: string | null | undefined;
  musicEnabled: boolean;
  onToggleMusic: () => void;
  soundMuted: boolean;
  onToggleSound: () => void;
  onUpdateView: (next: CustomChallengeView) => void;
  onPlayRun: (challengeId: string, isHostSetup: boolean) => void;
  onJoinedLiveRoom: (roomCode: string) => void;
  onBack: () => void;
  onHome?: (() => void) | undefined;
  onRequireLogin: () => void;
};

export function CustomChallengeViewPanel({
  view,
  profile,
  loggedIn,
  initialFocusResults = false,
  todayPostUrl,
  musicEnabled,
  onToggleMusic,
  soundMuted,
  onToggleSound,
  onUpdateView,
  onPlayRun,
  onJoinedLiveRoom,
  onBack,
  onHome,
  onRequireLogin,
}: CustomChallengeViewPanelProps) {
  const { challenge } = view;
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [resultsHighlighted, setResultsHighlighted] = useState(initialFocusResults);
  const [trashMuted, setTrashMuted] = useState(() => soundEngine.getTrashTalkMuted());
  const introPlayedForRef = useRef<string | null>(null);
  const standingsRef = useRef<HTMLDivElement | null>(null);

  const joinCode = challenge.joinCode ?? generateChallengeJoinCode(challenge.id);
  const sharePayload = buildCustomChallengeSharePayload({
    title: view.title,
    ruleLabel: challenge.ruleLabel,
    hostUsername: challenge.hostUsername,
    hostTimeMs: challenge.hostTimeMs,
    timeLeftLabel: view.timeLeftLabel,
    postUrl: challenge.postUrl,
    joinCode,
    mainPostUrl: todayPostUrl,
  });

  useEffect(() => {
    if (!initialFocusResults) return;
    const raf = requestAnimationFrame(() => {
      standingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(raf);
  }, [initialFocusResults]);

  const scrollToResults = () => {
    setResultsHighlighted(true);
    standingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const ensurePublishedSharePayload = async (_nativeEvent?: globalThis.MouseEvent) => {
    if (challenge.postId && challenge.postUrl) {
      return sharePayload;
    }
    if (!view.viewerIsHost || challenge.status === 'awaiting-host') {
      return sharePayload;
    }
    setPublishing(true);
    try {
      const res = await apiClient.publishCustomChallengePost({
        challengeId: challenge.id,
        allowRunAsUser: false,
      });
      if (res.view) {
        onUpdateView(res.view);
      }
      return buildCustomChallengeSharePayload({
        title: res.view?.title ?? view.title,
        ruleLabel: res.view?.challenge.ruleLabel ?? challenge.ruleLabel,
        hostUsername: res.view?.challenge.hostUsername ?? challenge.hostUsername,
        hostTimeMs: res.view?.challenge.hostTimeMs ?? challenge.hostTimeMs,
        timeLeftLabel: res.view?.timeLeftLabel ?? view.timeLeftLabel,
        postUrl: res.postUrl ?? res.view?.challenge.postUrl ?? challenge.postUrl,
        joinCode: res.view?.challenge.joinCode ?? joinCode,
        mainPostUrl: todayPostUrl,
      });
    } catch {
      return sharePayload;
    } finally {
      setPublishing(false);
    }
  };

  const handleCopyChallengeLink = async (e: MouseEvent<HTMLButtonElement>) => {
    const resolvedPayload = await ensurePublishedSharePayload(e.nativeEvent);
    await copyTextToClipboard(resolvedPayload.copyLink);
    setCopied(true);
    showToast(
      resolvedPayload.isPostPermalink
        ? 'Challenge invite link copied!'
        : `Join code ${joinCode} copied!`
    );
    setTimeout(() => setCopied(false), 1800);
  };

  const handleNativeShare = async (e: MouseEvent<HTMLButtonElement>) => {
    const resolvedPayload = await ensurePublishedSharePayload(e.nativeEvent);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: resolvedPayload.title,
          text: resolvedPayload.text,
          url: resolvedPayload.url,
        });
        showToast('Opened share');
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    await copyTextToClipboard(resolvedPayload.fullShareText);
    setCopied(true);
    showToast(
      resolvedPayload.isPostPermalink
        ? 'Challenge link & details copied!'
        : `Challenge code ${joinCode} copied!`
    );
    setTimeout(() => setCopied(false), 1800);
  };

  // Play host's Intro Taunt once when opponent opens the challenge
  useEffect(() => {
    if (view.viewerIsHost) return;
    if (!challenge.taunts?.introId) return;
    if (introPlayedForRef.current === challenge.id) return;
    introPlayedForRef.current = challenge.id;
    void soundEngine.playFriendTauntById(
      challenge.taunts.introId,
      challenge.hostUsername,
      challenge.taunts.customNote
    );
  }, [challenge.hostUsername, challenge.id, challenge.taunts, view.viewerIsHost]);

  const toggleTrashTalkMute = () => {
    const next = !trashMuted;
    setTrashMuted(next);
    soundEngine.setTrashTalkMuted(next);
    if (next) soundEngine.stopActiveVoice();
    showToast(next ? 'Trash talk muted' : 'Trash talk unmuted');
  };

  const handleRefresh = async () => {
    setBusy(true);
    try {
      const res = await apiClient.getCustomChallenge(challenge.id);
      onUpdateView(res.view);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to refresh challenge.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartGhostOrJoin = async () => {
    if (!loggedIn) {
      onRequireLogin();
      return;
    }
    if (challenge.approveJoiners && view.viewerJoinStatus === 'none') {
      await handleJoinOrRequest();
      return;
    }
    if (view.viewerJoinStatus === 'none') {
      setBusy(true);
      try {
        const res = await apiClient.joinCustomChallenge(challenge.id);
        onUpdateView(res.view);
        if (res.joinStatus === 'pending') {
          showToast({ appearance: 'success', text: 'Join request sent to host!' });
          return;
        }
        if (challenge.mode === 'live') {
          showToast({ appearance: 'success', text: 'Joined Live Lobby! Ready for host to start.' });
          return;
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to join challenge.');
        return;
      } finally {
        setBusy(false);
      }
    }
    onPlayRun(challenge.id, false);
  };

  const handleJoinOrRequest = async () => {
    if (!loggedIn) {
      onRequireLogin();
      return;
    }
    setBusy(true);
    try {
      const res = await apiClient.joinCustomChallenge(challenge.id);
      onUpdateView(res.view);
      showToast({
        appearance: 'success',
        text:
          res.joinStatus === 'pending'
            ? 'Join request sent to host!'
            : 'Joined challenge! Race when ready.',
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to join challenge.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecide = async (targetUserId: string, decision: 'approve' | 'decline') => {
    setBusy(true);
    try {
      const res = await apiClient.decideCustomChallenge({
        challengeId: challenge.id,
        targetUserId,
        decision,
      });
      onUpdateView(res.view);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update joiner.');
    } finally {
      setBusy(false);
    }
  };

  const handlePublishPost = async (_e: MouseEvent<HTMLButtonElement>) => {
    setPublishing(true);
    try {
      const res = await apiClient.publishCustomChallengePost({
        challengeId: challenge.id,
        allowRunAsUser: false,
      });
      onUpdateView(res.view);
      if (res.postUrl) {
        await copyTextToClipboard(res.postUrl);
        showToast({ appearance: 'success', text: 'Invite link copied!' });
      } else {
        const fallbackPayload = buildCustomChallengeSharePayload({
          title: res.view.title,
          ruleLabel: res.view.challenge.ruleLabel,
          hostUsername: res.view.challenge.hostUsername,
          hostTimeMs: res.view.challenge.hostTimeMs,
          timeLeftLabel: res.view.timeLeftLabel,
          postUrl: res.view.challenge.postUrl,
          joinCode: res.view.challenge.joinCode ?? joinCode,
          mainPostUrl: todayPostUrl,
        });
        await copyTextToClipboard(fallbackPayload.copyLink);
        showToast(`Join code ${joinCode} copied!`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to copy challenge invite.');
    } finally {
      setPublishing(false);
    }
  };

  const handleSaveChallengeEdit = async (params: EditCustomChallengeSubmitParams) => {
    setEditSaving(true);
    setEditError(null);
    try {
      const res = await apiClient.editCustomChallenge(params);
      onUpdateView(res.view);
      setEditing(false);
      if (res.needsHostSetupRun) {
        showToast({
          appearance: 'success',
          text: 'Rules updated! Play a new setup run to record your matching ghost.',
        });
        onPlayRun(res.challengeId, true);
      } else if (res.boardReset) {
        showToast({
          appearance: 'success',
          text: 'Challenge updated · Rules changed, board reset.',
        });
      } else if (res.reopened) {
        showToast({ appearance: 'success', text: 'Challenge reopened and saved!' });
      } else {
        showToast({ appearance: 'success', text: 'Challenge updated!' });
      }
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save edits.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleCloseChallenge = async () => {
    setBusy(true);
    try {
      const res = await apiClient.closeCustomChallenge(challenge.id);
      onUpdateView(res.view);
      showToast('Challenge closed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to close challenge.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartLive = async () => {
    setBusy(true);
    try {
      const res = await apiClient.startLiveCustomChallenge(challenge.id);
      onUpdateView(res.view);
      showToast({ appearance: 'success', text: 'Live race started!' });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to start live race.');
    } finally {
      setBusy(false);
    }
  };

  const handleAskLiveDuel = async () => {
    if (!loggedIn) {
      onRequireLogin();
      return;
    }
    setBusy(true);
    try {
      const res = await apiClient.requestLiveCustomChallenge(challenge.id);
      onUpdateView(res.view);
      showToast({ appearance: 'success', text: `Live 1v1 request sent! Room ${res.roomCode}` });
      onJoinedLiveRoom(res.roomCode);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to start live 1v1.');
    } finally {
      setBusy(false);
    }
  };

  const isLiveMode = challenge.mode === 'live';
  const isClosedOrExpired = view.isClosed || view.isExpired;
  const viewerInChallenge = view.viewerIsHost || view.viewerJoinStatus === 'approved';
  const showFullToViewer = view.isFull && !viewerInChallenge;
  const isUnavailableForNonHost =
    !view.viewerIsHost && (isClosedOrExpired || showFullToViewer);
  const closedBannerMessage = view.isExpired
    ? 'This challenge has expired.'
    : showFullToViewer
      ? 'This challenge is full.'
      : 'This challenge is closed.';

  if (editing && view.viewerIsHost) {
    return (
      <div
        className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-3 pb-10 sm:p-5"
        data-testid="custom-challenge-edit-screen"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setEditError(null);
              }}
              className="btn btn-ghost btn-sm px-2 text-xs"
              data-testid="custom-edit-back-btn"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Challenge
            </button>
            <button
              type="button"
              onClick={onHome ?? onBack}
              className="btn btn-ghost btn-sm px-2 text-xs"
              aria-label="Home"
              data-testid="nav-home-btn"
            >
              <Home className="h-3.5 w-3.5" />
              Home
            </button>
          </div>
          <TopAudioControls
            musicEnabled={musicEnabled}
            onToggleMusic={onToggleMusic}
            soundMuted={soundMuted}
            onToggleSound={onToggleSound}
            compact
          />
        </div>

        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
            <Pencil className="h-3.5 w-3.5" />
            Edit Challenge · Code {joinCode}
          </div>
          <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            {view.title}
          </h1>
          <p className="text-xs font-medium text-ink-2">
            Your link, 6-letter code and challenge page stay the same. Editing does not count
            against your 3 challenges per day.
          </p>
        </div>

        <CreateChallengeForm
          key={`${challenge.id}-${challenge.editedAt ?? 0}`}
          remainingQuota={view.remainingDailyQuota}
          creating={editSaving}
          error={editError}
          editingView={view}
          onCreateAndPlay={() => undefined}
          onSaveEdit={handleSaveChallengeEdit}
          onCancelEdit={() => {
            setEditing(false);
            setEditError(null);
          }}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-3 sm:p-5" data-testid="custom-challenge-screen">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onBack}
            className="btn btn-ghost btn-sm px-2 text-xs"
            data-testid="custom-challenge-back-btn"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <button
            type="button"
            onClick={onHome ?? onBack}
            className="btn btn-ghost btn-sm px-2 text-xs"
            aria-label="Home"
            data-testid="nav-home-btn"
          >
            <Home className="h-3.5 w-3.5" />
            Home
          </button>
        </div>

        <div className="flex items-center gap-1">
          {!view.viewerIsHost && challenge.taunts && (
            <button
              type="button"
              onClick={toggleTrashTalkMute}
              className="btn btn-ghost btn-sm px-2 text-[11px] font-bold"
              data-testid="mute-trash-talk-btn"
            >
              {trashMuted ? (
                <>
                  <VolumeX className="h-3.5 w-3.5 text-danger" />
                  Trash Talk Muted
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-accent" />
                  Mute trash talk
                </>
              )}
            </button>
          )}
          <TopAudioControls
            musicEnabled={musicEnabled}
            onToggleMusic={onToggleMusic}
            soundMuted={soundMuted}
            onToggleSound={onToggleSound}
            compact
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRefresh()}
            className="btn btn-ghost btn-sm px-2 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Main Challenge Header Card */}
      <div className="glass-bezel" data-testid="custom-challenge-card">
        <div className="glass-chamber dot-matrix space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                <Swords className="h-3.5 w-3.5" />
                {challenge.ruleLabel}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-black/6 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 dark:bg-white/10">
                {isLiveMode ? <Radio className="h-3 w-3 text-accent" /> : <Ghost className="h-3 w-3" />}
                {isLiveMode ? 'Live Race' : 'Ghost Race'}
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 font-mono text-[10px] font-extrabold text-accent"
                data-testid="custom-challenge-join-code"
              >
                Code: {joinCode}
              </span>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-extrabold ${
                isClosedOrExpired || showFullToViewer
                  ? 'bg-rose-500/15 text-danger'
                  : challenge.status === 'live-racing'
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    : 'bg-emerald-500/15 text-win'
              }`}
              data-testid="custom-challenge-status-badge"
            >
              {view.isExpired
                ? 'Expired'
                : view.isClosed
                  ? 'Closed'
                  : showFullToViewer
                    ? 'Full'
                    : view.isFull && view.viewerJoinStatus === 'approved' && !view.viewerIsHost
                      ? "You're in"
                      : challenge.status === 'live-racing'
                        ? 'Live Now'
                        : challenge.status === 'awaiting-host'
                          ? 'Host Setting Time'
                          : 'Open'}
            </span>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-xl font-extrabold text-ink sm:text-2xl" data-testid="custom-challenge-title">
              {view.title}
            </h1>
            {challenge.editedAt && (
              <span
                className="rounded-full bg-black/5 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-3 dark:bg-white/8"
                data-testid="challenge-edited-label"
              >
                Edited · {formatLocalTimeWithZone(challenge.editedAt)}
              </span>
            )}
          </div>
          <p className="text-xs font-medium text-ink-2">
            {challenge.customDescription ? `${challenge.customDescription} · ` : ''}
            {challenge.ruleDescription} · {formatLimitSeconds(challenge.limitMs)} limit
          </p>

          {view.leaderBannerText && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-3 py-2 text-xs font-extrabold text-amber-800 dark:text-amber-200"
              data-testid="custom-leader-banner"
            >
              <span className="inline-flex items-center gap-1.5">
                <Crown className="h-4 w-4 shrink-0 text-amber-500" />
                <span>{view.leaderBannerText}</span>
              </span>
              {view.isNewLeaderRecent && (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-extrabold text-amber-700 dark:text-amber-300">
                  New leader
                </span>
              )}
            </div>
          )}

          {challenge.rulesChangedResetAt && (
            <div
              className="rounded-xl border border-amber-400/40 bg-amber-500/12 px-3 py-2 text-xs font-extrabold text-amber-800 dark:text-amber-200"
              data-testid="challenge-board-reset-badge"
            >
              Rules changed · board reset
            </div>
          )}

          {view.hostAbsentFallbackTriggered && (
            <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
              {challenge.hostGhost
                ? 'Host stepped away for 5m — switched to Ghost challenge so you can race their ghost anytime.'
                : 'Host stepped away for 5m with no ghost saved — this challenge has closed.'}
            </div>
          )}

          {!view.viewerIsHost && challenge.taunts?.customNote && (
            <div
              className="subtile rounded-xl px-3 py-2 text-xs font-semibold text-ink-2"
              data-testid="challenge-custom-taunt-note"
            >
              <span className="font-extrabold text-accent">{challenge.hostUsername}:</span> &ldquo;
              {challenge.taunts.customNote}&rdquo;
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="subtile rounded-xl px-3 py-2">
              <div className="text-[10px] font-bold uppercase text-ink-3">
                {challenge.hostTimeMs !== null
                  ? `${challenge.hostUsername}'s Best`
                  : 'Target Time'}
              </div>
              <div className="font-mono text-base font-extrabold text-ink">
                {challenge.hostTimeMs !== null
                  ? formatMs(challenge.hostTimeMs)
                  : isLiveMode
                    ? 'Live Lobby'
                    : 'Pending'}
              </div>
            </div>
            <div className="subtile rounded-xl px-3 py-2">
              <div className="text-[10px] font-bold uppercase text-ink-3">Players</div>
              <div className="font-mono text-base font-extrabold text-ink">{view.slotsLabel}</div>
            </div>
            <div className="subtile rounded-xl px-3 py-2">
              <div className="text-[10px] font-bold uppercase text-ink-3">Time Left</div>
              <div
                className="font-mono text-[11px] font-bold text-ink"
                data-testid="custom-time-left-label"
              >
                {view.timeLeftLabel}
              </div>
            </div>
          </div>

          {/* Live Mode Lobby Roster */}
          {isLiveMode && (
            <div className="subtile space-y-2 rounded-xl p-3" data-testid="custom-live-lobby">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                  <Radio className="h-3.5 w-3.5" />
                  Live Lobby ({view.approvedParticipants.length})
                </span>
                <span className="font-mono text-[10px] font-semibold text-ink-3">
                  {challenge.status === 'live-racing'
                    ? 'Race is LIVE!'
                    : view.hostOnline
                      ? 'Host online · Ready to start'
                      : '5m away fallback active'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {view.approvedParticipants.map((p) => (
                  <span
                    key={p.userId}
                    className="inline-flex items-center gap-1.5 rounded-full bg-black/6 px-2.5 py-1 text-xs font-bold text-ink dark:bg-white/10"
                  >
                    <AvatarCircle username={p.username} avatarUrl={p.avatarUrl} size="xs" />
                    <span>{p.username}</span>
                    {p.userId === challenge.hostUserId && (
                      <span className="font-mono text-[9px] font-extrabold text-accent">HOST</span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Ghost Ready Banner for Non-Host */}
          {!isLiveMode && !view.viewerIsHost && !isUnavailableForNonHost && challenge.status !== 'awaiting-host' && (
            <div
              className="subtile flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/25 px-3 py-2.5"
              data-testid="custom-ghost-ready-panel"
            >
              <div className="flex min-w-0 items-center gap-2">
                <AvatarCircle
                  username={challenge.hostUsername}
                  avatarUrl={challenge.hostAvatarUrl}
                  size="xs"
                />
                <div className="min-w-0">
                  <div className="truncate text-xs font-extrabold text-ink">
                    Ready vs {challenge.hostUsername}&apos;s Ghost
                  </div>
                  <div className="text-[11px] font-semibold text-ink-2">
                    {challenge.hostTimeMs !== null
                      ? `Beat ${formatMs(challenge.hostTimeMs)} on ${challenge.ruleLabel}`
                      : `Race ${challenge.ruleLabel} anytime while open`}
                  </div>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 font-mono text-[10px] font-extrabold text-accent">
                GHOST READY
              </span>
            </div>
          )}

          {/* Host Status / Beat-the-Host Banner & Action Row */}
          {view.viewerIsHost && view.hostBeatenByUsername && view.hostBeatenByTimeMs !== null && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-2.5 text-xs font-extrabold text-amber-900 dark:text-amber-200"
              data-testid="custom-host-beaten-banner"
            >
              <span className="inline-flex items-center gap-1.5">
                <Crown className="h-4 w-4 shrink-0 text-amber-500" />
                <span>
                  You&apos;ve been beaten by {view.hostBeatenByUsername} (
                  {formatMs(view.hostBeatenByTimeMs)})
                </span>
              </span>
              {challenge.hostTimeMs !== null && (
                <span className="font-mono text-[11px] font-bold text-ink-2">
                  Your time: {formatMs(challenge.hostTimeMs)}
                </span>
              )}
            </div>
          )}

          {view.viewerIsHost &&
            !(view.hostBeatenByUsername && view.hostBeatenByTimeMs !== null) &&
            challenge.hostTimeMs !== null && (
              <div
                className="subtile flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold text-ink"
                data-testid="custom-host-time-status"
              >
                <span>Your time: {formatMs(challenge.hostTimeMs)}</span>
                {view.isFull && !isClosedOrExpired && (
                  <span className="font-mono text-[11px] font-semibold text-win">
                    Lineup full ({view.slotsLabel})
                  </span>
                )}
              </div>
            )}

          {!view.viewerIsHost && view.viewerJoinStatus === 'approved' && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3 py-2.5 text-xs font-extrabold text-emerald-800 dark:text-emerald-200"
              data-testid="custom-joined-status"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-extrabold text-win">
                  You&apos;re in
                </span>
                <span>
                  {view.viewerBestTimeMs !== null
                    ? `Your time: ${formatMs(view.viewerBestTimeMs)}`
                    : 'Not raced yet'}
                </span>
              </div>
              <span className="font-mono text-[11px] font-bold">
                {view.viewerRank !== null ? `Rank #${view.viewerRank}` : 'Unranked'}
              </span>
            </div>
          )}

          {/* Action Row */}
          <div className="flex flex-wrap gap-2 pt-1">
            {view.viewerIsHost ? (
              <>
                {isClosedOrExpired && (
                  <div
                    className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-500/12 px-3 py-2 text-xs font-extrabold text-danger"
                    data-testid="challenge-closed-banner"
                  >
                    <span>{closedBannerMessage}</span>
                    <button
                      type="button"
                      onClick={scrollToResults}
                      className="btn btn-primary btn-sm"
                      data-testid="challenge-see-results-btn"
                    >
                      <Trophy className="h-3.5 w-3.5" />
                      See results
                    </button>
                  </div>
                )}
                {challenge.status === 'awaiting-host' && (
                  <button
                    type="button"
                    onClick={() => onPlayRun(challenge.id, true)}
                    className="btn btn-primary min-w-fit flex-1 whitespace-nowrap"
                  >
                    <Play className="h-4 w-4 shrink-0 fill-current" />
                    Set Your Time First
                  </button>
                )}
                {!isClosedOrExpired &&
                  challenge.status !== 'awaiting-host' &&
                  (!isLiveMode || challenge.status === 'live-racing') &&
                  (view.hostBeatenByUsername && view.hostBeatenByTimeMs !== null ? (
                    <button
                      type="button"
                      onClick={() => onPlayRun(challenge.id, false)}
                      className="btn btn-primary min-w-fit flex-1 whitespace-nowrap"
                      data-testid="custom-host-take-back-btn"
                    >
                      <Crown className="h-4 w-4 shrink-0" />
                      Take it back
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onPlayRun(challenge.id, false)}
                      className="btn btn-primary min-w-fit flex-1 whitespace-nowrap"
                      data-testid="custom-host-play-again-btn"
                    >
                      <Play className="h-4 w-4 shrink-0 fill-current" />
                      Play again · Beat time
                    </button>
                  ))}
                {isLiveMode && challenge.status === 'open' && !isClosedOrExpired && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStartLive()}
                    className="btn btn-primary min-w-fit flex-1 whitespace-nowrap"
                    data-testid="custom-host-start-live-btn"
                  >
                    <Play className="h-4 w-4 shrink-0 fill-current" />
                    Start Live Race
                  </button>
                )}
                {challenge.status !== 'awaiting-host' && !challenge.postId && (
                  <button
                    type="button"
                    disabled={publishing}
                    onClick={(e) => void handlePublishPost(e)}
                    className="btn btn-primary min-w-fit flex-1 whitespace-nowrap"
                  >
                    <Share2 className="h-4 w-4 shrink-0" />
                    {publishing ? 'Copying link...' : 'Copy Invite Link'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditError(null);
                    setEditing(true);
                  }}
                  className="btn btn-secondary"
                  data-testid="custom-edit-btn"
                >
                  <Pencil className="h-4 w-4" />
                  Edit
                </button>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={(e) => void handleCopyChallengeLink(e)}
                  className="btn btn-secondary"
                  data-testid="custom-copy-link-btn"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {publishing
                    ? 'Creating link...'
                    : copied
                      ? 'Copied'
                      : 'Copy Link'}
                </button>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={(e) => void handleNativeShare(e)}
                  className="btn btn-secondary"
                  data-testid="custom-share-btn"
                >
                  <Share2 className="h-4 w-4" />
                  Share
                </button>
                {challenge.status !== 'closed' && !view.isExpired && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCloseChallenge()}
                    className="btn btn-secondary text-danger"
                    data-testid="close-challenge-btn"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Close
                  </button>
                )}
              </>
            ) : isUnavailableForNonHost ? (
              <div
                className="flex w-full flex-col gap-2 rounded-xl bg-rose-500/12 p-3 text-center"
                data-testid="challenge-closed-banner"
              >
                <div className="text-xs font-extrabold text-danger">{closedBannerMessage}</div>
                <button
                  type="button"
                  onClick={scrollToResults}
                  className="btn btn-primary btn-lg w-full"
                  data-testid="challenge-see-results-btn"
                >
                  <Trophy className="h-4 w-4" />
                  See results
                </button>
              </div>
            ) : view.viewerJoinStatus === 'none' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartGhostOrJoin()}
                className="btn btn-primary btn-lg w-full"
                data-testid="custom-start-challenge-btn"
              >
                {challenge.approveJoiners ? (
                  <>
                    <Users className="h-4 w-4" />
                    Request to join
                  </>
                ) : isLiveMode ? (
                  <>
                    <Radio className="h-4 w-4" />
                    Start challenge (Join Live Lobby)
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    Start challenge
                  </>
                )}
              </button>
            ) : view.viewerJoinStatus === 'pending' ? (
              <div className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500/15 px-3 py-2.5 text-xs font-extrabold text-amber-700 dark:text-amber-300">
                <Clock className="h-4 w-4" />
                Requested · Waiting for {challenge.hostUsername} to accept
              </div>
            ) : view.viewerJoinStatus === 'declined' ? (
              <div className="w-full rounded-xl bg-rose-500/15 px-3 py-2.5 text-center text-xs font-extrabold text-danger">
                Request declined by host.
              </div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={view.isExpired || challenge.status === 'closed'}
                  onClick={() => onPlayRun(challenge.id, false)}
                  className="btn btn-primary btn-lg flex-1"
                  data-testid="custom-start-challenge-btn"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {view.viewerBestTimeMs !== null
                    ? 'Play again'
                    : isLiveMode && challenge.status === 'open'
                      ? 'Warm Up While Waiting in Lobby'
                      : isLiveMode && challenge.status === 'live-racing'
                        ? 'Start Live Race'
                        : 'Start challenge'}
                </button>
                <button
                  type="button"
                  onClick={scrollToResults}
                  className="btn btn-secondary"
                  data-testid="challenge-see-results-btn"
                >
                  <Trophy className="h-4 w-4" />
                  See results
                </button>

                {view.hostOnline && !view.isExpired && challenge.status !== 'closed' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAskLiveDuel()}
                    className="btn btn-secondary"
                  >
                    <Swords className="h-4 w-4" />
                    Ask for live 1v1
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Host Approval Queue */}
      {view.viewerIsHost && view.pendingParticipants.length > 0 && (
        <div className="card space-y-2.5 rounded-2xl p-4" data-testid="custom-approval-queue">
          <div className="flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider text-accent">
            <ShieldCheck className="h-3.5 w-3.5" />
            Pending Join Requests ({view.pendingParticipants.length})
          </div>
          <div className="space-y-1.5">
            {view.pendingParticipants.map((p) => (
              <div
                key={p.userId}
                className="subtile flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <CountryFlag code={p.countryCode} size="inline" />
                  <AvatarCircle username={p.username} avatarUrl={p.avatarUrl} size="xs" />
                  <span className="truncate font-bold text-ink">{p.username}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy || view.isFull}
                    onClick={() => void handleDecide(p.userId, 'approve')}
                    className="btn btn-primary btn-sm px-2.5"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDecide(p.userId, 'decline')}
                    className="btn btn-ghost btn-sm px-2 text-danger"
                    aria-label="Decline"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Share Result Image Actions (Section 10) */}
      <div className="card space-y-2.5 rounded-2xl p-4">
        <div className="font-mono text-xs font-extrabold uppercase tracking-wider text-accent">
          Share Challenge Card
        </div>
        <ResultImageActions
          spec={(() => {
            const viewerBeatGapMs =
              !view.viewerIsHost &&
              view.viewerBestTimeMs !== null &&
              challenge.hostTimeMs !== null &&
              view.viewerBestTimeMs < challenge.hostTimeMs
                ? challenge.hostTimeMs - view.viewerBestTimeMs
                : null;
            const beatByStr =
              viewerBeatGapMs !== null ? formatChallengeGapSeconds(viewerBeatGapMs) : null;
            return {
              resultKey: `custom-view:${challenge.id}:${view.viewerBestTimeMs ?? challenge.hostTimeMs ?? 0}:${beatByStr ?? 'std'}`,
              badge: beatByStr
                ? `👑 BEAT THE HOST · ${challenge.ruleLabel}`
                : `Custom · ${challenge.ruleLabel}`,
              headline:
                view.viewerBestTimeMs !== null
                  ? formatMs(view.viewerBestTimeMs)
                  : challenge.hostTimeMs !== null
                    ? formatMs(challenge.hostTimeMs)
                    : challenge.ruleLabel,
              subheadline: beatByStr
                ? `I beat ${challenge.hostUsername}'s challenge by ${beatByStr}`
                : view.title,
              stats: [
                {
                  label: 'Target',
                  value:
                    challenge.hostTimeMs !== null ? formatMs(challenge.hostTimeMs) : 'Live Lobby',
                },
                {
                  label: 'Players',
                  value: view.slotsLabel,
                },
                ...(beatByStr ? [{ label: 'Faster By', value: beatByStr }] : []),
              ],
              footerNote: profile
                ? profile.username
                : `Hosted by ${challenge.hostUsername}`,
              shareText: beatByStr
                ? `I beat ${challenge.hostUsername}'s challenge by ${beatByStr} on AtoZ 1v1!`
                : sharePayload.text,
              postUrl: sharePayload.url,
            };
          })()}
        />
      </div>

      {/* Live Standings & Accepted Players */}
      <div
        ref={standingsRef}
        className={`card space-y-2.5 rounded-2xl p-4 transition ${
          resultsHighlighted ? 'ring-2 ring-accent/60' : ''
        }`}
        data-testid="custom-standings"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-wider text-accent">
            <Trophy className="h-3.5 w-3.5" />
            Players &amp; Standings
          </span>
          <span className="font-mono text-[11px] font-bold text-ink-2">{view.slotsLabel}</span>
        </div>

        {view.standings.length === 0 && view.approvedParticipants.length === 0 ? (
          <div className="subtile rounded-xl px-3 py-3 text-xs font-semibold text-ink-2">
            No players have accepted yet.
          </div>
        ) : (
          <div className="space-y-1.5">
            {view.standings.map((entry) => {
              const isHost = entry.userId === challenge.hostUserId;
              const isLeader = entry.rank === 1 && entry.completed && entry.bestTimeMs !== null;
              return (
                <div
                  key={entry.userId}
                  className="subtile flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                  data-testid="custom-standing-row"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex w-7 shrink-0 items-center gap-0.5 font-mono font-extrabold text-amber-500">
                      #{entry.rank}
                      {isLeader && (
                        <Crown
                          className="h-3.5 w-3.5 shrink-0 text-amber-500"
                          aria-label="Current #1 leader"
                        />
                      )}
                    </span>
                    <CountryFlag code={entry.countryCode} size="inline" />
                    <AvatarCircle
                      username={entry.username}
                      avatarUrl={entry.avatarUrl}
                      size="xs"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="truncate font-bold text-ink">{entry.username}</span>
                        {isHost && (
                          <span className="rounded-full bg-accent/15 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-accent">
                            HOST
                          </span>
                        )}
                        {entry.beatHost && (
                          <span className="rounded-full bg-win/15 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-win">
                            BEAT HOST
                          </span>
                        )}
                        {isLeader && view.isNewLeaderRecent && (
                          <span
                            className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-amber-700 dark:text-amber-300"
                            data-testid="custom-new-leader-badge"
                          >
                            New leader
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[10px] text-ink-3">
                        Played {formatLocalTimeWithZone(entry.updatedAt)}
                        {entry.rank > 1 && entry.gapToFirstMs !== null && (
                          <span className="ml-1.5 font-bold text-ink-2">
                            {entry.gapToFirstMs > 0
                              ? `+${formatChallengeGapSeconds(entry.gapToFirstMs)}`
                              : 'Tied #1'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono font-extrabold text-ink">
                    {entry.bestTimeMs !== null ? formatMs(entry.bestTimeMs) : 'DNF'}
                  </span>
                </div>
              );
            })}
            {view.approvedParticipants
              .filter((p) => !view.standings.some((e) => e.userId === p.userId))
              .map((p) => {
                const isHost = p.userId === challenge.hostUserId;
                return (
                  <div
                    key={`accepted-${p.userId}`}
                    className="subtile flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs opacity-85"
                    data-testid="custom-accepted-pending-row"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-5 shrink-0 font-mono font-bold text-ink-3">—</span>
                      <CountryFlag code={p.countryCode} size="inline" />
                      <AvatarCircle username={p.username} avatarUrl={p.avatarUrl} size="xs" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="truncate font-bold text-ink">{p.username}</span>
                          {isHost && (
                            <span className="rounded-full bg-accent/15 px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-accent">
                              HOST
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-ink-3">
                          Joined {formatLocalTimeWithZone(p.requestedAt)}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] font-semibold text-ink-3">
                      Not raced
                    </span>
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
}
