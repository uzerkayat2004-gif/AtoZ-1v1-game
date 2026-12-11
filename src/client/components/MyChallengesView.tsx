import { useCallback, useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { showToast } from '../utils/toast';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  Ghost,
  History,
  Home,
  Loader2,
  LogIn,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Share2,
  Swords,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { formatLocalTimeWithZone } from '../../shared/calendar';
import { CUSTOM_CHALLENGE_DAILY_LIMIT } from '../../shared/customChallenge';
import { buildCustomChallengeSharePayload } from '../../shared/shareLinks';
import type {
  CustomChallengeRecordedGhost,
  CustomChallengeView,
  MyChallengesResponse,
  MyChallengeSummary,
} from '../../shared/types';
import { apiClient } from '../engine/apiClient';
import { copyTextToClipboard } from '../engine/shareCard';
import { formatMs } from '../engine/typingEngine';
import {
  CreateChallengeForm,
  type CreateCustomChallengeSubmitParams,
  type EditCustomChallengeSubmitParams,
} from './CreateCustomChallengeModal';
import { TopAudioControls } from './TopAudioControls';

type MyChallengesTab = 'active' | 'joined' | 'finished';
type HubStep = 'list' | 'create' | 'edit';

type MyChallengesViewProps = {
  loggedIn?: boolean | undefined;
  remainingQuota: number;
  creating: boolean;
  createError: string | null;
  joiningCodeLoading?: boolean | undefined;
  refreshSeq?: number | undefined;
  todayPostUrl?: string | null | undefined;
  musicEnabled?: boolean | undefined;
  onToggleMusic?: (() => void) | undefined;
  soundMuted?: boolean | undefined;
  onToggleSound?: (() => void) | undefined;
  onOpenChallenge: (challengeId: string) => void;
  onPlayHostSetupRun?: ((challengeId: string) => void) | undefined;
  onJoinByCode: (code: string) => Promise<void> | void;
  onCreateChallenge: (params: CreateCustomChallengeSubmitParams) => Promise<boolean> | void;
  initialStep?: HubStep | undefined;
  draftParams?: CreateCustomChallengeSubmitParams | null | undefined;
  recordedDraftGhost?: CustomChallengeRecordedGhost | null | undefined;
  onRecordDraftGhost?: ((params: CreateCustomChallengeSubmitParams) => void) | undefined;
  onClearDraft?: (() => void) | undefined;
  onRequireLogin?: (() => void) | undefined;
  onBack: () => void;
  onHome?: (() => void) | undefined;
};

function formatShortDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

function buildItemSharePayload(
  item: MyChallengeSummary,
  todayPostUrl: string | null | undefined
) {
  return buildCustomChallengeSharePayload({
    title: item.title,
    ruleLabel: item.ruleLabel,
    hostUsername: item.hostUsername,
    hostTimeMs: item.hostTimeMs,
    timeLeftLabel: item.timeLeftLabel,
    postUrl: item.postUrl,
    joinCode: item.joinCode,
    mainPostUrl: todayPostUrl,
  });
}

async function shareChallengeSummary(
  item: MyChallengeSummary,
  todayPostUrl: string | null | undefined
): Promise<void> {
  const payload = buildItemSharePayload(item, todayPostUrl);

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: payload.title,
        text: payload.text,
        url: payload.url,
      });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }

  await copyTextToClipboard(payload.fullShareText);
  showToast({
    appearance: 'success',
    text: `Copied invite + join code ${item.joinCode}!`,
  });
}

export function MyChallengesView({
  loggedIn = true,
  remainingQuota,
  creating,
  createError,
  joiningCodeLoading = false,
  refreshSeq = 0,
  todayPostUrl,
  musicEnabled = false,
  onToggleMusic,
  soundMuted = false,
  onToggleSound,
  onOpenChallenge,
  onPlayHostSetupRun,
  onJoinByCode,
  onCreateChallenge,
  initialStep = 'list',
  draftParams = null,
  recordedDraftGhost = null,
  onRecordDraftGhost,
  onClearDraft,
  onRequireLogin,
  onBack,
  onHome,
}: MyChallengesViewProps) {
  const [step, setStep] = useState<HubStep>(initialStep);
  const [editingView, setEditingView] = useState<CustomChallengeView | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [loadingEditId, setLoadingEditId] = useState<string | null>(null);
  const [tab, setTab] = useState<MyChallengesTab>('active');
  const [data, setData] = useState<MyChallengesResponse | null>(null);
  const [loading, setLoading] = useState(loggedIn);
  const [error, setError] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinCodeError, setJoinCodeError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!loggedIn) {
      setData({ active: [], joined: [], finished: [] });
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.getMyChallenges();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your challenges.');
    } finally {
      setLoading(false);
    }
  }, [loggedIn]);

  useEffect(() => {
    let active = true;
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      if (refreshSeq > 0 && initialStep !== 'create') {
        setStep('list');
        setTab('active');
      }
      await loadData();
    })();
    return () => {
      active = false;
    };
  }, [initialStep, loadData, refreshSeq]);

  const handleOpenCreateStep = () => {
    if (!loggedIn) {
      onRequireLogin?.();
      return;
    }
    setStep('create');
  };

  const handleCreateSubmit = async (params: CreateCustomChallengeSubmitParams) => {
    const openedImmediately = await onCreateChallenge(params);
    if (openedImmediately) {
      setStep('list');
      setTab('active');
      await loadData();
    }
  };

  const ensureItemHasPost = async (
    item: MyChallengeSummary,
    _nativeEvent?: globalThis.MouseEvent
  ): Promise<MyChallengeSummary> => {
    if (item.postUrl) return item;
    if (!item.viewerIsHost) return item;
    try {
      const res = await apiClient.publishCustomChallengePost({
        challengeId: item.challengeId,
        allowRunAsUser: false,
      });
      if (res.postUrl) {
        const updated: MyChallengeSummary = {
          ...item,
          postId: res.postId,
          postUrl: res.postUrl,
        };
        setData((prev) => {
          if (!prev) return prev;
          const patch = (list: MyChallengeSummary[]) =>
            list.map((c) => (c.challengeId === item.challengeId ? updated : c));
          return {
            active: patch(prev.active),
            joined: patch(prev.joined),
            finished: patch(prev.finished),
          };
        });
        return updated;
      }
    } catch {
      // Fallback to existing item payload
    }
    return item;
  };

  const handleCopyChallengeLink = async (
    item: MyChallengeSummary,
    e: ReactMouseEvent<HTMLButtonElement>
  ) => {
    const resolvedItem = await ensureItemHasPost(item, e.nativeEvent);
    const payload = buildItemSharePayload(resolvedItem, todayPostUrl);
    await copyTextToClipboard(payload.copyLink);
    setCopiedId(item.challengeId);
    showToast({
      appearance: 'success',
      text: `Copied invite + join code ${resolvedItem.joinCode}!`,
    });
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === item.challengeId ? null : prev));
    }, 1800);
  };

  const handleShareChallenge = async (
    item: MyChallengeSummary,
    e: ReactMouseEvent<HTMLButtonElement>
  ) => {
    const resolvedItem = await ensureItemHasPost(item, e.nativeEvent);
    await shareChallengeSummary(resolvedItem, todayPostUrl);
  };

  const handleCloseChallenge = async (challengeId: string) => {
    setClosingId(challengeId);
    try {
      await apiClient.closeCustomChallenge(challengeId);
      showToast({ appearance: 'success', text: 'Challenge closed and moved to Finished.' });
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to close challenge.');
    } finally {
      setClosingId(null);
    }
  };

  const handleOpen = (challengeId: string) => {
    setOpeningId(challengeId);
    onOpenChallenge(challengeId);
  };

  const handleStartEdit = async (challengeId: string) => {
    setLoadingEditId(challengeId);
    setEditError(null);
    try {
      const res = await apiClient.getCustomChallenge(challengeId);
      setEditingView(res.view);
      setStep('edit');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load challenge for editing.');
    } finally {
      setLoadingEditId(null);
    }
  };

  const handleSaveEdit = async (params: EditCustomChallengeSubmitParams) => {
    setEditSaving(true);
    setEditError(null);
    try {
      const res = await apiClient.editCustomChallenge(params);
      setEditingView(null);
      setStep('list');
      if (res.reopened) {
        setTab('active');
      }
      await loadData();
      if (res.needsHostSetupRun) {
        showToast({
          appearance: 'success',
          text: 'Challenge updated! Play a new setup run to record your matching ghost.',
        });
        onPlayHostSetupRun?.(res.challengeId);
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
      setEditError(err instanceof Error ? err.message : 'Unable to save challenge edits.');
    } finally {
      setEditSaving(false);
    }
  };

  const activeList = data?.active ?? [];
  const joinedList = data?.joined ?? [];
  const finishedList = data?.finished ?? [];
  const currentItems =
    tab === 'active' ? activeList : tab === 'joined' ? joinedList : finishedList;

  // Step 3: Inline Edit Challenge view INSIDE the same Challenges hub page
  if (step === 'edit' && editingView) {
    return (
      <div
        className="mx-auto w-full max-w-2xl space-y-4 overflow-x-hidden px-3 py-3 pb-10 sm:px-5 sm:py-5"
        data-testid="challenges-hub-edit-step"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setEditingView(null);
                setEditError(null);
                setStep('list');
              }}
              className="btn btn-ghost btn-sm"
              data-testid="hub-edit-back-btn"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Challenges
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

          {onToggleMusic && onToggleSound && (
            <TopAudioControls
              musicEnabled={musicEnabled}
              onToggleMusic={onToggleMusic}
              soundMuted={soundMuted}
              onToggleSound={onToggleSound}
              compact
            />
          )}
        </div>

        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
            <Pencil className="h-3.5 w-3.5" />
            Edit Challenge · Code {editingView.challenge.joinCode}
          </div>
          <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            {editingView.title}
          </h1>
          <p className="text-xs font-medium text-ink-2">
            Your link, 6-letter code and challenge post stay the same. Editing does not use your
            daily limit.
          </p>
        </div>

        <CreateChallengeForm
          key={editingView.challenge.id}
          remainingQuota={remainingQuota}
          creating={editSaving}
          error={editError}
          editingView={editingView}
          onCreateAndPlay={() => undefined}
          onSaveEdit={handleSaveEdit}
          onCancelEdit={() => {
            setEditingView(null);
            setEditError(null);
            setStep('list');
          }}
        />
      </div>
    );
  }

  // Step 2: Inline Create Challenge view INSIDE the same Challenges hub page
  if (step === 'create') {
    return (
      <div
        className="mx-auto w-full max-w-2xl space-y-4 overflow-x-hidden px-3 py-3 pb-10 sm:px-5 sm:py-5"
        data-testid="challenges-hub-create-step"
      >
        {/* Same Hub Top Bar with Back Arrow + Home */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClearDraft?.();
                setStep('list');
              }}
              className="btn btn-ghost btn-sm"
              data-testid="hub-create-back-btn"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Challenges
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

          {onToggleMusic && onToggleSound && (
            <TopAudioControls
              musicEnabled={musicEnabled}
              onToggleMusic={onToggleMusic}
              soundMuted={soundMuted}
              onToggleSound={onToggleSound}
              compact
            />
          )}
        </div>

        {/* Same Hub Header Style */}
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
            <Swords className="h-3.5 w-3.5" />
            Challenges
          </div>
          <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            Create Challenge
          </h1>
          <div
            className="font-mono text-xs font-bold text-ink-2"
            data-testid="custom-quota-label"
          >
            {remainingQuota} of {CUSTOM_CHALLENGE_DAILY_LIMIT} challenges left today
          </div>
        </div>

        <CreateChallengeForm
          remainingQuota={remainingQuota}
          creating={creating}
          error={createError}
          initialDraft={draftParams}
          recordedGhost={recordedDraftGhost}
          onRecordDraftGhost={onRecordDraftGhost}
          onCreateAndPlay={(params) => void handleCreateSubmit(params)}
        />
      </div>
    );
  }

  // Step 1: Challenges Hub List (Active / Joined / Finished + Join with code + + New)
  return (
    <div
      className="mx-auto w-full max-w-2xl space-y-4 overflow-x-hidden px-3 py-3 pb-10 sm:px-5 sm:py-5"
      data-testid="my-challenges-view"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onBack}
            className="btn btn-ghost btn-sm"
            data-testid="my-challenges-back-btn"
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

        <div className="flex items-center gap-1.5">
          {onToggleMusic && onToggleSound && (
            <TopAudioControls
              musicEnabled={musicEnabled}
              onToggleMusic={onToggleMusic}
              soundMuted={soundMuted}
              onToggleSound={onToggleSound}
              compact
            />
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="btn btn-ghost btn-sm"
            aria-label="Refresh challenges"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleOpenCreateStep}
            className="btn btn-primary btn-sm"
            data-testid="my-challenges-create-btn"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </div>
      </div>

      {/* Header + Daily Quota */}
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
          <Swords className="h-3.5 w-3.5" />
          Challenges Hub
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
            Challenges
          </h1>
          <span
            className="rounded-full bg-black/6 px-2.5 py-0.5 font-mono text-[11px] font-bold text-ink-2 dark:bg-white/10"
            data-testid="hub-quota-label"
          >
            {remainingQuota} of {CUSTOM_CHALLENGE_DAILY_LIMIT} challenges left today
          </span>
        </div>
        <p className="text-xs text-ink-2">
          Create, join and track custom challenges · 3 per day.
        </p>
      </div>

      {/* Join with 6-letter code right inside the Challenges hub */}
      <form
        className="card space-y-2 rounded-2xl p-3.5 text-left"
        data-testid="join-challenge-code-form"
        onSubmit={(e) => {
          e.preventDefault();
          const cleaned = joinCodeInput.toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (cleaned.length !== 6) {
            setJoinCodeError('Enter a 6-character challenge code (e.g. K7QX2M).');
            return;
          }
          setJoinCodeError(null);
          void onJoinByCode(cleaned);
        }}
      >
        <div className="text-xs font-extrabold text-ink">Join with code</div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            inputMode="text"
            autoCapitalize="characters"
            maxLength={8}
            value={joinCodeInput}
            onChange={(e) => {
              setJoinCodeInput(
                e.target.value
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, '')
                  .slice(0, 6)
              );
              if (joinCodeError) setJoinCodeError(null);
            }}
            placeholder="K7QX2M"
            aria-label="Challenge join code"
            data-testid="join-challenge-code-input"
            className="min-w-0 flex-1 rounded-xl border border-line bg-[var(--color-surface)] px-3 py-2 font-mono text-sm font-extrabold tracking-widest text-ink uppercase outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={joiningCodeLoading}
            className="btn btn-primary btn-sm shrink-0 px-4"
            data-testid="join-challenge-code-btn"
          >
            {joiningCodeLoading ? 'Opening...' : 'Join'}
          </button>
        </div>
        {joinCodeError && (
          <div className="text-[11px] font-semibold text-danger">{joinCodeError}</div>
        )}
      </form>

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-line bg-black/4 p-1 dark:bg-white/5">
        {(
          [
            { id: 'active' as const, label: 'Active', count: activeList.length },
            { id: 'joined' as const, label: 'Joined', count: joinedList.length },
            { id: 'finished' as const, label: 'Finished', count: finishedList.length },
          ] as const
        ).map((item) => {
          const isCurrent = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              data-testid={`my-challenges-tab-${item.id}`}
              className={`flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-extrabold transition ${
                isCurrent
                  ? 'bg-accent text-[var(--color-accent-ink)] shadow-xs'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <span className="truncate">{item.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${
                  isCurrent ? 'bg-black/15' : 'bg-black/8 dark:bg-white/10'
                }`}
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Loading / Logged-out / Error / Empty / List */}
      {!loggedIn ? (
        <div
          className="card space-y-3 rounded-2xl p-6 text-center"
          data-testid="my-challenges-empty-guest"
        >
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-accent/12 text-accent">
            <Swords className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <div className="text-sm font-extrabold text-ink">No challenges yet</div>
            <p className="text-xs text-ink-2">
              Sign in or create a local challenge to view runs you made or joined.
            </p>
          </div>
          {onRequireLogin && (
            <button type="button" onClick={onRequireLogin} className="btn btn-primary btn-sm">
              <LogIn className="h-3.5 w-3.5" />
              Log in
            </button>
          )}
        </div>
      ) : loading && !data ? (
        <div className="card flex flex-col items-center justify-center gap-2 rounded-2xl p-8 text-center">
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
          <div className="text-xs font-bold text-ink-2">Loading your challenges...</div>
        </div>
      ) : error ? (
        <div className="card space-y-3 rounded-2xl p-5 text-center">
          <div className="text-xs font-bold text-danger">{error}</div>
          <button type="button" onClick={() => void loadData()} className="btn btn-secondary btn-sm">
            Retry
          </button>
        </div>
      ) : currentItems.length === 0 ? (
        <div
          className="card space-y-3 rounded-2xl p-6 text-center"
          data-testid={`my-challenges-empty-${tab}`}
        >
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-accent/12 text-accent">
            {tab === 'active' ? (
              <Swords className="h-5 w-5" />
            ) : tab === 'joined' ? (
              <Users className="h-5 w-5" />
            ) : (
              <History className="h-5 w-5" />
            )}
          </div>
          <div className="space-y-1">
            <div className="text-sm font-extrabold text-ink">
              {activeList.length + joinedList.length + finishedList.length === 0
                ? 'No challenges yet'
                : tab === 'active'
                  ? 'No active challenges yet'
                  : tab === 'joined'
                    ? 'No joined challenges yet'
                    : 'No finished challenges yet'}
            </div>
            <p className="text-xs text-ink-2">
              {tab === 'active'
                ? 'Create a custom challenge with any rule and share the invite link or join code.'
                : tab === 'joined'
                  ? 'Join a challenge with an invite link or enter a 6-letter code above.'
                  : 'Ended or closed challenges stay here with final standings for 30 days.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {tab === 'active' && (
              <button
                type="button"
                onClick={handleOpenCreateStep}
                className="btn btn-primary btn-sm"
                data-testid="hub-empty-create-btn"
              >
                <Plus className="h-3.5 w-3.5" />
                Create challenge
              </button>
            )}
            {tab !== 'finished' && finishedList.length > 0 && (
              <button
                type="button"
                onClick={() => setTab('finished')}
                className="btn btn-secondary btn-sm"
                data-testid="my-challenges-jump-finished"
              >
                View {finishedList.length} Finished →
              </button>
            )}
            {tab !== 'joined' && joinedList.length > 0 && (
              <button
                type="button"
                onClick={() => setTab('joined')}
                className="btn btn-secondary btn-sm"
                data-testid="my-challenges-jump-joined"
              >
                View {joinedList.length} Joined →
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5" data-testid={`my-challenges-list-${tab}`}>
          {currentItems.map((item) => {
            const endedDateLabel = formatShortDate(
              item.closedAt ?? item.expiresAt ?? item.createdAt
            );

            return (
              <div
                key={item.challengeId}
                className="card space-y-2.5 rounded-2xl p-3.5 transition hover:border-accent/50"
                data-testid={`my-challenge-card-${item.challengeId}`}
              >
                {/* Card Top Row */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpen(item.challengeId)}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-extrabold text-ink">
                        {item.title}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent/12 px-2 py-0.5 font-mono text-[10px] font-extrabold text-accent">
                        {item.mode === 'live' ? (
                          <Radio className="h-2.5 w-2.5" />
                        ) : (
                          <Ghost className="h-2.5 w-2.5" />
                        )}
                        {item.mode === 'live' ? 'Live' : 'Ghost'}
                      </span>
                      <span className="rounded-full bg-black/6 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 dark:bg-white/10">
                        {item.joinCode}
                      </span>
                      {item.editedAt && (
                        <span
                          className="rounded-full bg-black/5 px-2 py-0.5 font-mono text-[9.5px] font-bold text-ink-3 dark:bg-white/8"
                          data-testid="challenge-edited-label"
                        >
                          Edited · {formatLocalTimeWithZone(item.editedAt)}
                        </span>
                      )}
                    </div>
                    {item.customDescription && (
                      <div className="mt-0.5 truncate text-[11px] font-medium text-ink-2">
                        {item.customDescription}
                      </div>
                    )}
                    {item.rulesChangedResetAt && (
                      <div
                        className="mt-1 inline-flex rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[9.5px] font-extrabold text-amber-700 dark:text-amber-300"
                        data-testid="challenge-board-reset-badge"
                      >
                        Rules changed · board reset
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-semibold text-ink-2">
                      <span>{item.ruleLabel}</span>
                      {!item.viewerIsHost && <span>Host {item.hostUsername}</span>}
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3 text-ink-3" />
                        {item.slotsLabel}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 text-ink-3" />
                        {tab === 'finished' ? endedDateLabel : item.timeLeftLabel}
                      </span>
                    </div>
                  </button>
                </div>

                {/* Stats Row tailored per tab */}
                {tab === 'active' && (
                  <div className="subtile flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-ink-2">
                      <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                      <span className="truncate">
                        {item.leaderUsername && item.leaderTimeMs !== null
                          ? `Leader: ${item.leaderUsername}`
                          : 'Waiting for first run'}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono font-extrabold text-ink">
                      {item.leaderTimeMs !== null
                        ? formatMs(item.leaderTimeMs)
                        : item.hostTimeMs !== null
                          ? `Target ${formatMs(item.hostTimeMs)}`
                          : 'Open'}
                    </span>
                  </div>
                )}

                {tab === 'joined' && (
                  <div className="subtile flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs">
                    <span className="font-semibold text-ink-2">
                      My time:{' '}
                      <strong className="font-mono text-ink">
                        {item.myTimeMs !== null ? formatMs(item.myTimeMs) : 'Not raced yet'}
                      </strong>
                    </span>
                    <span className="font-mono font-extrabold text-accent">
                      {item.myRank !== null
                        ? `#${item.myRank} of ${item.totalFinished}`
                        : 'Unranked'}
                    </span>
                  </div>
                )}

                {tab === 'finished' && (
                  <div className="space-y-1.5">
                    <div className="subtile flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-ink-2">
                        <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span className="truncate">
                          {item.winnerUsername && item.winnerTimeMs !== null
                            ? `Winner: ${item.winnerUsername} (${formatMs(item.winnerTimeMs)})`
                            : 'No completed runs'}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] font-bold text-ink-3">
                        {item.myRank !== null
                          ? `You #${item.myRank}`
                          : `${item.totalFinished} finished`}
                      </span>
                    </div>
                    {item.topStandings.length > 1 && (
                      <div className="flex flex-wrap gap-1.5 px-1 text-[11px] font-semibold text-ink-2">
                        {item.topStandings.map((row) => (
                          <span
                            key={`${item.challengeId}-top-${row.rank}`}
                            className="rounded-lg bg-black/5 px-2 py-0.5 font-mono text-[10px] dark:bg-white/8"
                          >
                            #{row.rank} {row.username}{' '}
                            {row.bestTimeMs !== null ? formatMs(row.bestTimeMs) : 'DNF'}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Action Buttons Row */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={openingId === item.challengeId}
                    onClick={() => handleOpen(item.challengeId)}
                    className="btn btn-primary btn-card-cta"
                    data-testid={`my-challenge-open-${item.challengeId}`}
                  >
                    <ExternalLink className="h-4 w-4" />
                    Open
                  </button>

                  {tab === 'active' && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => void handleCopyChallengeLink(item, e)}
                        className="btn btn-secondary btn-sm"
                        data-testid={`my-challenge-copy-link-${item.challengeId}`}
                      >
                        {copiedId === item.challengeId ? (
                          <Check className="h-3.5 w-3.5 text-win" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === item.challengeId ? 'Copied' : 'Copy Link'}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => void handleShareChallenge(item, e)}
                        className="btn btn-secondary btn-sm"
                        data-testid={`my-challenge-share-${item.challengeId}`}
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        Share
                      </button>

                      {item.viewerIsHost && (
                        <button
                          type="button"
                          disabled={loadingEditId === item.challengeId}
                          onClick={() => void handleStartEdit(item.challengeId)}
                          className="btn btn-secondary btn-sm"
                          data-testid={`my-challenge-edit-${item.challengeId}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          {loadingEditId === item.challengeId ? 'Loading...' : 'Edit'}
                        </button>
                      )}

                      {item.viewerIsHost && item.status !== 'closed' && (
                        <button
                          type="button"
                          disabled={closingId === item.challengeId}
                          onClick={() => void handleCloseChallenge(item.challengeId)}
                          className="btn btn-ghost btn-sm text-danger hover:bg-danger/10"
                          data-testid={`my-challenge-close-${item.challengeId}`}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          {closingId === item.challengeId ? 'Closing...' : 'Close'}
                        </button>
                      )}
                    </>
                  )}

                  {tab === 'finished' && item.viewerIsHost && (
                    <button
                      type="button"
                      disabled={loadingEditId === item.challengeId}
                      onClick={() => void handleStartEdit(item.challengeId)}
                      className="btn btn-secondary btn-sm"
                      data-testid={`my-challenge-edit-${item.challengeId}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      {loadingEditId === item.challengeId ? 'Loading...' : 'Edit / Reopen'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
