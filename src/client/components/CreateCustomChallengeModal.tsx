import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Clock,
  Ghost,
  Radio,
  ShieldCheck,
  Sparkles,
  Swords,
  Timer,
  Type,
  Users,
  X,
} from 'lucide-react';
import {
  CUSTOM_CHALLENGE_LIMIT_SUGGESTIONS,
  CUSTOM_CHALLENGE_MAX_LIMIT_SEC,
  CUSTOM_CHALLENGE_MIN_LIMIT_SEC,
  CUSTOM_CHALLENGE_RULES,
  evaluateCustomChallengeEditImpact,
  evaluateRecordedDraftGhostFit,
  getCustomChallengeRule,
  getCustomChallengeSequence,
  validateCustomChallengeDescription,
  validateCustomChallengeTitle,
  validateCustomLetters,
  validateCustomPlayerLimit,
  validateCustomTimeLimitSec,
  validateCustomTimeOpen,
} from '../../shared/customChallenge';
import {
  FRIEND_INTRO_TAUNTS,
  FRIEND_WIN_TAUNTS,
  sanitizeFriendTauntConfig,
} from '../../shared/taunts';
import type {
  CustomChallengeDurationUnit,
  CustomChallengeMode,
  CustomChallengeRecordedGhost,
  CustomChallengeRuleId,
  CustomChallengeView,
  FriendTauntConfig,
  UserRulePbGhost,
} from '../../shared/types';
import { apiClient } from '../engine/apiClient';
import { formatLimitSeconds, formatMs } from '../engine/typingEngine';
import { FriendTauntPicker } from './FriendTauntPicker';

export type CreateCustomChallengeSubmitParams = {
  mode: CustomChallengeMode;
  ruleId: CustomChallengeRuleId;
  customTitle?: string | null | undefined;
  customDescription?: string | null | undefined;
  limitSec?: number | null | undefined;
  customLetters?: string | undefined;
  playerLimit: number | null;
  playerNoLimit: boolean;
  durationValue: number | null;
  durationUnit: CustomChallengeDurationUnit;
  durationNoLimit: boolean;
  approveJoiners: boolean;
  usePbGhost: boolean;
  skipGhost: boolean;
  recordedGhost?: CustomChallengeRecordedGhost | undefined;
  allowRunAsUser?: boolean | undefined;
  taunts?: FriendTauntConfig | undefined;
};

export type EditCustomChallengeSubmitParams = {
  challengeId: string;
  customTitle?: string | null | undefined;
  customDescription?: string | null | undefined;
  mode: CustomChallengeMode;
  ruleId: CustomChallengeRuleId;
  limitSec?: number | null | undefined;
  customLetters?: string | undefined;
  playerLimit: number | null;
  playerNoLimit: boolean;
  durationValue: number | null;
  durationUnit: CustomChallengeDurationUnit;
  durationNoLimit: boolean;
  updateDuration: boolean;
  approveJoiners: boolean;
  taunts?: FriendTauntConfig | undefined;
  confirmBoardReset: boolean;
};

export type CreateChallengeFormProps = {
  remainingQuota: number;
  creating: boolean;
  error: string | null;
  onCreateAndPlay: (params: CreateCustomChallengeSubmitParams) => void;
  /** Optional saved form draft + confirmed host ghost returned from draft practice runs. */
  initialDraft?: CreateCustomChallengeSubmitParams | null | undefined;
  recordedGhost?: CustomChallengeRecordedGhost | null | undefined;
  onRecordDraftGhost?: ((params: CreateCustomChallengeSubmitParams) => void) | undefined;
  /** When provided, renders the same form pre-filled in Edit mode with Save & Cancel. */
  editingView?: CustomChallengeView | null | undefined;
  onSaveEdit?: ((params: EditCustomChallengeSubmitParams) => Promise<void> | void) | undefined;
  onCancelEdit?: (() => void) | undefined;
};

type CreateCustomChallengeModalProps = CreateChallengeFormProps & {
  open: boolean;
  onClose: () => void;
};

function deriveInitialDurationParts(
  view: CustomChallengeView | null | undefined
): { value: string; unit: CustomChallengeDurationUnit; noLimit: boolean } {
  const ch = view?.challenge;
  if (!ch) return { value: '24', unit: 'hours', noLimit: false };
  if (ch.durationMs === null && ch.expiresAt === null) {
    return { value: '24', unit: 'hours', noLimit: true };
  }
  const ms = ch.durationMs ?? 24 * 3_600_000;
  if (ms >= 86_400_000 && ms % 86_400_000 === 0) {
    return { value: String(Math.round(ms / 86_400_000)), unit: 'days', noLimit: false };
  }
  if (ms >= 3_600_000 && ms % 3_600_000 === 0) {
    return { value: String(Math.round(ms / 3_600_000)), unit: 'hours', noLimit: false };
  }
  return { value: String(Math.max(5, Math.round(ms / 60_000))), unit: 'minutes', noLimit: false };
}

/**
 * Shared inline challenge Create / Edit form rendered inside the Challenges hub and Challenge view.
 */
export function CreateChallengeForm({
  remainingQuota,
  creating,
  error,
  onCreateAndPlay,
  initialDraft = null,
  recordedGhost = null,
  onRecordDraftGhost,
  editingView = null,
  onSaveEdit,
  onCancelEdit,
}: CreateChallengeFormProps) {
  const isEditMode = Boolean(editingView);
  const existingCh = editingView?.challenge ?? null;
  const draft = !isEditMode ? initialDraft : null;
  const initialDur = deriveInitialDurationParts(editingView);
  const initialRule = getCustomChallengeRule(
    existingCh?.ruleId ?? draft?.ruleId ?? 'classic'
  );

  const [customTitle, setCustomTitle] = useState(
    existingCh?.customTitle ?? draft?.customTitle ?? ''
  );
  const [customDescription, setCustomDescription] = useState(
    existingCh?.customDescription ?? draft?.customDescription ?? ''
  );
  const [mode, setMode] = useState<CustomChallengeMode>(
    existingCh?.mode ?? draft?.mode ?? 'ghost'
  );
  const [ruleId, setRuleId] = useState<CustomChallengeRuleId>(
    existingCh?.ruleId ?? draft?.ruleId ?? 'classic'
  );
  const [limitSecInput, setLimitSecInput] = useState(
    String(
      existingCh
        ? Math.round(existingCh.limitMs / 1000)
        : draft?.limitSec ?? Math.round(initialRule.limitMs / 1000)
    )
  );
  const [lettersInput, setLettersInput] = useState(
    existingCh?.sequence?.join('') ??
      draft?.customLetters ??
      getCustomChallengeSequence(initialRule.id).join('')
  );
  const [playerLimitInput, setPlayerLimitInput] = useState(
    existingCh
      ? existingCh.playerLimit !== null
        ? String(existingCh.playerLimit)
        : '10'
      : draft?.playerLimit !== null && draft?.playerLimit !== undefined
        ? String(draft.playerLimit)
        : '10'
  );
  const [playerNoLimit, setPlayerNoLimit] = useState(
    existingCh ? existingCh.playerLimit === null : draft?.playerNoLimit ?? false
  );
  const [durationInput, setDurationInput] = useState(
    draft?.durationValue !== null && draft?.durationValue !== undefined
      ? String(draft.durationValue)
      : initialDur.value
  );
  const [durationUnit, setDurationUnit] = useState<CustomChallengeDurationUnit>(
    draft?.durationUnit ?? initialDur.unit
  );
  const [durationNoLimit, setDurationNoLimit] = useState(
    draft?.durationNoLimit ?? initialDur.noLimit
  );
  const [durationTouched, setDurationTouched] = useState(
    Boolean(editingView && (editingView.isExpired || existingCh?.status === 'closed'))
  );
  const [approveJoiners, setApproveJoiners] = useState(
    existingCh?.approveJoiners ?? draft?.approveJoiners ?? false
  );

  const [introId, setIntroId] = useState(
    existingCh?.taunts?.introId ?? draft?.taunts?.introId ?? FRIEND_INTRO_TAUNTS[0]?.id ?? ''
  );
  const [winId, setWinId] = useState(
    existingCh?.taunts?.winId ?? draft?.taunts?.winId ?? FRIEND_WIN_TAUNTS[0]?.id ?? ''
  );
  const [customNote, setCustomNote] = useState(
    existingCh?.taunts?.customNote ?? draft?.taunts?.customNote ?? ''
  );
  const [pendingResetConfirm, setPendingResetConfirm] = useState(false);

  const [pbGhosts, setPbGhosts] = useState<Record<string, UserRulePbGhost>>({});
  const [pbLoading, setPbLoading] = useState(false);

  useEffect(() => {
    if (isEditMode) return;
    let active = true;
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      setPbLoading(true);
      try {
        const res = await apiClient.getPbGhosts(
          CUSTOM_CHALLENGE_RULES.map((r) => r.canonicalRuleId)
        );
        if (active) setPbGhosts(res.ghosts ?? {});
      } catch {
        // Safe offline/unauthenticated fallback
      } finally {
        if (active) setPbLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isEditMode]);

  const selectedRule =
    CUSTOM_CHALLENGE_RULES.find((r) => r.id === ruleId) ?? CUSTOM_CHALLENGE_RULES[0]!;
  const matchingPb = pbGhosts[selectedRule.canonicalRuleId] ?? null;
  const quotaExhausted = !isEditMode && remainingQuota <= 0;

  const titleCheck = validateCustomChallengeTitle(customTitle);
  const descCheck = validateCustomChallengeDescription(customDescription);
  const limitSecCheck = validateCustomTimeLimitSec(limitSecInput, selectedRule.limitMs);
  const lettersCheck = validateCustomLetters(
    lettersInput,
    getCustomChallengeSequence(selectedRule.id)
  );
  const limitCheck = validateCustomPlayerLimit(playerLimitInput, playerNoLimit);
  const timeCheck = validateCustomTimeOpen(durationInput, durationUnit, durationNoLimit);
  const tauntCheck = sanitizeFriendTauntConfig({
    introId: introId || null,
    winId: winId || null,
    customNote: customNote || null,
  });

  const existingJoinedCount = editingView?.joinedCount ?? 0;
  const maxPlayersTooLowError =
    isEditMode &&
    limitCheck.ok &&
    limitCheck.value !== null &&
    limitCheck.value < existingJoinedCount
      ? `Cannot lower max players to ${limitCheck.value} — ${existingJoinedCount} ${existingJoinedCount === 1 ? 'player has' : 'players have'} already joined.`
      : null;

  const hasValidationError =
    !titleCheck.ok ||
    !descCheck.ok ||
    !limitSecCheck.ok ||
    !lettersCheck.ok ||
    !limitCheck.ok ||
    !timeCheck.ok ||
    !tauntCheck.ok ||
    Boolean(maxPlayersTooLowError);

  const existingPlayedCount = editingView?.standings.length ?? 0;
  const editImpact =
    isEditMode && existingCh && limitSecCheck.ok && lettersCheck.ok
      ? evaluateCustomChallengeEditImpact({
          existing: existingCh,
          playedCount: existingPlayedCount,
          next: {
            mode,
            ruleId: selectedRule.id,
            limitMs: limitSecCheck.value,
            sequence: lettersCheck.value,
          },
        })
      : null;

  const handleRulePick = (nextRuleId: CustomChallengeRuleId) => {
    setRuleId(nextRuleId);
    const nextRule = getCustomChallengeRule(nextRuleId);
    setLimitSecInput(String(Math.round(nextRule.limitMs / 1000)));
    setLettersInput(getCustomChallengeSequence(nextRuleId).join(''));
    setPendingResetConfirm(false);
  };

  const buildDraftParams = (
    usePbGhost: boolean,
    skipGhost: boolean,
    attachedGhost?: CustomChallengeRecordedGhost | null
  ): CreateCustomChallengeSubmitParams => ({
    mode,
    ruleId,
    customTitle: titleCheck.ok ? titleCheck.value : null,
    customDescription: descCheck.ok ? descCheck.value : null,
    limitSec: limitSecCheck.ok ? Math.round(limitSecCheck.value / 1000) : null,
    customLetters: lettersCheck.ok ? lettersCheck.value.join('') : undefined,
    playerLimit: limitCheck.ok ? limitCheck.value : null,
    playerNoLimit,
    durationValue: durationNoLimit ? null : Number(durationInput),
    durationUnit,
    durationNoLimit,
    approveJoiners,
    usePbGhost,
    skipGhost,
    ...(attachedGhost ? { recordedGhost: attachedGhost } : {}),
    allowRunAsUser: false,
    taunts: tauntCheck.ok ? tauntCheck.value : undefined,
  });

  const submitWithStrategy = async (
    usePbGhost: boolean,
    skipGhost: boolean,
    _e?: ReactMouseEvent<HTMLButtonElement>,
    attachedGhost?: CustomChallengeRecordedGhost | null
  ) => {
    if (hasValidationError || quotaExhausted || creating) return;
    onCreateAndPlay(buildDraftParams(usePbGhost, skipGhost, attachedGhost));
  };

  const triggerRecordDraftGhost = () => {
    if (hasValidationError || quotaExhausted || creating) return;
    if (onRecordDraftGhost) {
      onRecordDraftGhost(buildDraftParams(false, false));
      return;
    }
    onCreateAndPlay(buildDraftParams(false, false));
  };

  const handleSaveClick = (confirmBoardReset: boolean) => {
    if (!isEditMode || !existingCh || !onSaveEdit || hasValidationError || creating) return;
    if (editImpact?.requiresBoardReset && !confirmBoardReset) {
      setPendingResetConfirm(true);
      return;
    }
    setPendingResetConfirm(false);
    void onSaveEdit({
      challengeId: existingCh.id,
      customTitle: titleCheck.ok ? titleCheck.value : null,
      customDescription: descCheck.ok ? descCheck.value : null,
      mode,
      ruleId,
      limitSec: limitSecCheck.ok ? Math.round(limitSecCheck.value / 1000) : null,
      customLetters: lettersCheck.ok ? lettersCheck.value.join('') : undefined,
      playerLimit: limitCheck.ok ? limitCheck.value : null,
      playerNoLimit,
      durationValue: durationNoLimit ? null : Number(durationInput),
      durationUnit,
      durationNoLimit,
      updateDuration: durationTouched,
      approveJoiners,
      taunts: tauntCheck.ok ? tauntCheck.value : undefined,
      confirmBoardReset,
    });
  };

  const defaultSeqStr = getCustomChallengeSequence(selectedRule.id).join('');
  const canUseMatchingPb = Boolean(
    matchingPb &&
      lettersCheck.ok &&
      lettersCheck.value.join('') === defaultSeqStr &&
      limitSecCheck.ok &&
      matchingPb.timeMs <= limitSecCheck.value
  );
  const recordedGhostFit =
    !isEditMode && limitSecCheck.ok && lettersCheck.ok
      ? evaluateRecordedDraftGhostFit({
          recordedGhost,
          ruleId: selectedRule.id,
          limitMs: limitSecCheck.value,
          sequence: lettersCheck.value,
        })
      : { ok: false as const, reason: 'missing' as const, message: null };
  const recordedGhostMatches = Boolean(!isEditMode && recordedGhost && recordedGhostFit.ok);

  return (
    <div
      className="card space-y-4 rounded-2xl p-4 sm:p-5"
      data-testid={isEditMode ? 'edit-challenge-form' : 'hub-create-challenge-form'}
    >
      {/* 0. CHALLENGE NAME / TITLE */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-3">
            Challenge Name (optional)
          </span>
          <span className="font-mono text-[10px] text-ink-3">{customTitle.length}/80</span>
        </div>
        <input
          type="text"
          maxLength={80}
          value={customTitle}
          onChange={(e) => setCustomTitle(e.target.value)}
          placeholder={`e.g. Friday Night ${selectedRule.label}`}
          className="subtile h-9 w-full rounded-xl px-3 text-xs font-bold text-ink outline-none focus:border-accent"
          data-testid="challenge-title-input"
        />
        {!titleCheck.ok && (
          <p className="text-[11px] font-semibold text-danger">{titleCheck.error}</p>
        )}
      </div>

      {/* 1. MODE ROW AT TOP: Ghost or Live */}
      <div className="space-y-1.5" data-testid="custom-mode-selector">
        <div className="text-[11px] font-bold uppercase tracking-wider text-ink-3">Mode</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('ghost');
              setPendingResetConfirm(false);
            }}
            data-testid="mode-option-ghost"
            className={`flex cursor-pointer flex-col items-start rounded-xl px-3 py-2 text-left transition ${
              mode === 'ghost'
                ? 'bg-accent text-[var(--color-accent-ink)]'
                : 'subtile text-ink hover:border-accent/50'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
              <Ghost className="h-3.5 w-3.5 shrink-0" />
              Ghost
            </span>
            <span
              className={`mt-0.5 text-[10px] leading-snug ${
                mode === 'ghost' ? 'opacity-90' : 'text-ink-2'
              }`}
            >
              People race your recorded ghost any time while the challenge is open.
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('live');
              setPendingResetConfirm(false);
            }}
            data-testid="mode-option-live"
            className={`flex cursor-pointer flex-col items-start rounded-xl px-3 py-2 text-left transition ${
              mode === 'live'
                ? 'bg-accent text-[var(--color-accent-ink)]'
                : 'subtile text-ink hover:border-accent/50'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
              <Radio className="h-3.5 w-3.5 shrink-0" />
              Live
            </span>
            <span
              className={`mt-0.5 text-[10px] leading-snug ${
                mode === 'live' ? 'opacity-90' : 'text-ink-2'
              }`}
            >
              Real-time race. Joiners wait in a lobby and race together when you press Start (or
              full).
            </span>
          </button>
        </div>
      </div>

      {/* 2. RULE SELECTOR */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-ink-3">Rule</div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {CUSTOM_CHALLENGE_RULES.map((rule) => {
            const pb = pbGhosts[rule.canonicalRuleId];
            return (
              <button
                key={rule.id}
                type="button"
                onClick={() => handleRulePick(rule.id)}
                data-testid={`rule-option-${rule.id}`}
                className={`cursor-pointer rounded-xl px-2.5 py-1.5 text-left text-xs font-bold transition ${
                  ruleId === rule.id
                    ? 'bg-accent text-[var(--color-accent-ink)]'
                    : 'subtile text-ink-2 hover:text-ink'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate font-extrabold">{rule.label}</span>
                  {pb && !isEditMode && (
                    <span
                      className={`shrink-0 font-mono text-[9px] font-extrabold ${
                        ruleId === rule.id ? 'opacity-90' : 'text-win'
                      }`}
                    >
                      {formatMs(pb.timeMs)}
                    </span>
                  )}
                </div>
                <div
                  className={`truncate text-[10px] ${
                    ruleId === rule.id ? 'opacity-85' : 'text-ink-3'
                  }`}
                >
                  {formatLimitSeconds(rule.limitMs)} limit
                </div>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] font-medium text-ink-2">{selectedRule.description}</p>
      </div>

      {/* 2b. TIME LIMIT (SECONDS) + LETTERS SEQUENCE */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[0.42fr_0.58fr]">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-3">
            <Timer className="h-3.5 w-3.5" />
            Time Limit ({CUSTOM_CHALLENGE_MIN_LIMIT_SEC}–{CUSTOM_CHALLENGE_MAX_LIMIT_SEC}s)
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={CUSTOM_CHALLENGE_MIN_LIMIT_SEC}
              max={CUSTOM_CHALLENGE_MAX_LIMIT_SEC}
              step={1}
              inputMode="numeric"
              value={limitSecInput}
              onChange={(e) => {
                setLimitSecInput(e.target.value);
                setPendingResetConfirm(false);
              }}
              className="subtile h-9 w-full rounded-xl px-3 font-mono text-xs font-extrabold text-ink outline-none focus:border-accent"
              data-testid="challenge-time-limit-input"
            />
            <span className="shrink-0 font-mono text-xs font-bold text-ink-3">sec</span>
          </div>
          {!limitSecCheck.ok && (
            <p className="text-[11px] font-semibold text-danger">{limitSecCheck.error}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-3">
            <span className="inline-flex items-center gap-1">
              <Type className="h-3.5 w-3.5" />
              Letters (A–Z)
            </span>
            <span className="font-mono text-[10px]">
              {lettersCheck.ok ? `${lettersCheck.value.length} letters` : ''}
            </span>
          </div>
          <input
            type="text"
            value={lettersInput}
            onChange={(e) => {
              setLettersInput(e.target.value.toUpperCase());
              setPendingResetConfirm(false);
            }}
            placeholder="ABCDEFGHIJKLMNOPQRSTUVWXYZ"
            className="subtile h-9 w-full rounded-xl px-3 font-mono text-xs font-extrabold tracking-wider text-ink uppercase outline-none focus:border-accent"
            data-testid="challenge-letters-input"
          />
          {!lettersCheck.ok && (
            <p className="text-[11px] font-semibold text-danger">{lettersCheck.error}</p>
          )}
        </div>
      </div>

      {/* 3. PLAYER LIMIT: Typeable (1..999) + No Limit + Quick Suggestions */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-3">
          <Users className="h-3.5 w-3.5" />
          Max Players (1–999)
          {isEditMode && existingJoinedCount > 0 && (
            <span className="font-mono text-[10px] text-ink-2">
              · {existingJoinedCount} already joined
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            max={999}
            step={1}
            inputMode="numeric"
            disabled={playerNoLimit}
            value={playerNoLimit ? '' : playerLimitInput}
            onChange={(e) => {
              setPlayerNoLimit(false);
              setPlayerLimitInput(e.target.value);
            }}
            placeholder="e.g. 10"
            className="subtile h-9 min-w-0 flex-1 rounded-xl px-3 font-mono text-xs font-extrabold text-ink outline-none focus:border-accent disabled:opacity-45"
            data-testid="player-limit-input"
          />
          <button
            type="button"
            onClick={() => setPlayerNoLimit((v) => !v)}
            data-testid="player-limit-nolimit-chip"
            className={`h-9 shrink-0 cursor-pointer rounded-xl px-3 font-mono text-xs font-bold transition ${
              playerNoLimit
                ? 'bg-accent text-[var(--color-accent-ink)]'
                : 'subtile text-ink-2 hover:text-ink'
            }`}
          >
            No limit
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold text-ink-3">Quick-fill:</span>
          {CUSTOM_CHALLENGE_LIMIT_SUGGESTIONS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => {
                setPlayerNoLimit(false);
                setPlayerLimitInput(String(n));
              }}
              className="subtile cursor-pointer rounded-lg px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 hover:border-accent hover:text-ink"
            >
              {n}
            </button>
          ))}
        </div>
        {!limitCheck.ok && (
          <p className="text-[11px] font-semibold text-danger" data-testid="player-limit-error">
            {limitCheck.error}
          </p>
        )}
        {maxPlayersTooLowError && (
          <p className="text-[11px] font-semibold text-danger" data-testid="player-limit-error">
            {maxPlayersTooLowError}
          </p>
        )}
      </div>

      {/* 4. TIME OPEN / END TIME: Typeable + Unit (minutes/hours/days) + No Limit */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-3">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" />
            {isEditMode ? 'New End Time / Duration (5 min – 30 days)' : 'Time Open (5 min – 30 days)'}
          </span>
          {isEditMode && (editingView?.isExpired || existingCh?.status === 'closed') && (
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-extrabold text-win">
              Saves &amp; reopens challenge
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            disabled={durationNoLimit}
            value={durationNoLimit ? '' : durationInput}
            onChange={(e) => {
              setDurationNoLimit(false);
              setDurationInput(e.target.value);
              setDurationTouched(true);
            }}
            placeholder="24"
            className="subtile h-9 w-20 shrink-0 rounded-xl px-2.5 font-mono text-xs font-extrabold text-ink outline-none focus:border-accent disabled:opacity-45"
            data-testid="time-open-input"
          />
          <select
            disabled={durationNoLimit}
            value={durationUnit}
            onChange={(e) => {
              setDurationNoLimit(false);
              setDurationUnit(e.target.value as CustomChallengeDurationUnit);
              setDurationTouched(true);
            }}
            className="subtile h-9 min-w-0 flex-1 rounded-xl px-2 font-mono text-xs font-bold text-ink outline-none focus:border-accent disabled:opacity-45"
            data-testid="time-open-unit"
          >
            <option value="minutes">minutes</option>
            <option value="hours">hours</option>
            <option value="days">days</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setDurationNoLimit((v) => !v);
              setDurationTouched(true);
            }}
            data-testid="time-open-nolimit-chip"
            className={`h-9 shrink-0 cursor-pointer rounded-xl px-3 font-mono text-xs font-bold transition ${
              durationNoLimit
                ? 'bg-accent text-[var(--color-accent-ink)]'
                : 'subtile text-ink-2 hover:text-ink'
            }`}
          >
            No limit
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold text-ink-3">Quick-fill:</span>
          {[
            { label: '1h', val: '1', unit: 'hours' as const },
            { label: '6h', val: '6', unit: 'hours' as const },
            { label: '24h', val: '24', unit: 'hours' as const },
          ].map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => {
                setDurationNoLimit(false);
                setDurationInput(s.val);
                setDurationUnit(s.unit);
                setDurationTouched(true);
              }}
              className="subtile cursor-pointer rounded-lg px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 hover:border-accent hover:text-ink"
            >
              {s.label}
            </button>
          ))}
        </div>
        {!timeCheck.ok && (
          <p className="text-[11px] font-semibold text-danger" data-testid="time-open-error">
            {timeCheck.error}
          </p>
        )}
      </div>

      {/* 4b. DESCRIPTION / MESSAGE */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-ink-3">
            Message / Description (optional)
          </span>
          <span className="font-mono text-[10px] text-ink-3">{customDescription.length}/160</span>
        </div>
        <input
          type="text"
          maxLength={160}
          value={customDescription}
          onChange={(e) => setCustomDescription(e.target.value)}
          placeholder="Optional note shown on the challenge card"
          className="subtile h-9 w-full rounded-xl px-3 text-xs font-medium text-ink outline-none focus:border-accent"
          data-testid="challenge-description-input"
        />
        {!descCheck.ok && (
          <p className="text-[11px] font-semibold text-danger">{descCheck.error}</p>
        )}
      </div>

      {/* 5. TRASH TALK (Voiced intro + win taunts + optional text note) */}
      <FriendTauntPicker
        introId={introId}
        onChangeIntroId={setIntroId}
        winId={winId}
        onChangeWinId={setWinId}
        customNote={customNote}
        onChangeCustomNote={setCustomNote}
        noteError={tauntCheck.ok ? null : tauntCheck.error}
      />

      {/* Approve Joiners Switch */}
      <button
        type="button"
        role="switch"
        aria-checked={approveJoiners}
        onClick={() => setApproveJoiners((v) => !v)}
        className="subtile flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-left"
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-ink">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
            Approve joiners
          </div>
          <div className="text-[10px] text-ink-2">
            {approveJoiners
              ? 'Players request to join until you accept them.'
              : 'Off by default — anyone joins automatically until full.'}
          </div>
        </div>
        <span
          className={`flex h-5 w-10 shrink-0 items-center rounded-full p-0.5 transition ${
            approveJoiners ? 'bg-accent justify-end' : 'bg-black/20 justify-start dark:bg-white/20'
          }`}
        >
          <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
        </span>
      </button>

      {error && <div className="text-xs font-semibold text-danger">{error}</div>}

      {/* EDIT MODE: Board-Reset Warning Confirmation + Save / Cancel */}
      {isEditMode ? (
        <div className="space-y-2.5 pt-1">
          {pendingResetConfirm && editImpact?.requiresBoardReset && (
            <div
              className="space-y-2.5 rounded-2xl border border-amber-400/50 bg-amber-500/12 p-3.5 text-left"
              data-testid="edit-board-reset-warning"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
                <div className="space-y-1 text-xs">
                  <div className="font-extrabold text-amber-800 dark:text-amber-200">
                    This resets the board. {editImpact.playedCount}{' '}
                    {editImpact.playedCount === 1 ? "player's time" : "players' times"} will be
                    cleared.
                  </div>
                  {editImpact.needsHostSetupRun && (
                    <div className="font-semibold text-ink-2">
                      You will also play a new Ghost setup run so your ghost matches the updated
                      rules.
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={creating || hasValidationError}
                  onClick={() => handleSaveClick(true)}
                  className="btn btn-primary btn-sm flex-1"
                  data-testid="edit-confirm-reset-btn"
                >
                  {creating ? 'Saving...' : 'Confirm & Reset Board'}
                </button>
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setPendingResetConfirm(false)}
                  className="btn btn-secondary btn-sm"
                  data-testid="edit-cancel-reset-btn"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {!pendingResetConfirm && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={creating || hasValidationError}
                onClick={() => handleSaveClick(false)}
                className="btn btn-primary btn-lg flex-1"
                data-testid="edit-challenge-save-btn"
              >
                <Check className="h-4 w-4" />
                {creating ? 'Saving changes...' : 'Save'}
              </button>
              {onCancelEdit && (
                <button
                  type="button"
                  disabled={creating}
                  onClick={onCancelEdit}
                  className="btn btn-secondary btn-lg"
                  data-testid="edit-challenge-cancel-btn"
                >
                  Cancel
                </button>
              )}
            </div>
          )}
        </div>
      ) : recordedGhostMatches && recordedGhost ? (
        <div className="space-y-2">
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-3 py-2 text-xs font-extrabold text-emerald-800 dark:text-emerald-200"
            data-testid="draft-ghost-ready-card"
          >
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4 shrink-0 text-win" />
              Base ghost ready: {formatMs(recordedGhost.timeMs)}
            </span>
            <span className="font-mono text-[10px] font-bold opacity-85">
              {recordedGhost.accuracyPct}% acc
            </span>
          </div>
          <button
            type="button"
            disabled={creating || quotaExhausted || hasValidationError}
            onClick={(e) => void submitWithStrategy(false, false, e, recordedGhost)}
            className="btn btn-primary btn-lg w-full"
            data-testid="create-custom-challenge-submit"
          >
            <Swords className="h-4 w-4 shrink-0" />
            <span className="truncate">
              {quotaExhausted
                ? 'Daily limit reached (3/3 today)'
                : creating
                  ? 'Creating challenge...'
                  : `Create Challenge (with ${formatMs(recordedGhost.timeMs)} ghost)`}
            </span>
          </button>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
            <button
              type="button"
              disabled={creating || quotaExhausted || hasValidationError}
              onClick={triggerRecordDraftGhost}
              className="btn btn-ghost btn-sm text-[11px] font-bold text-ink-2 hover:text-ink"
              data-testid="create-custom-record-new-ghost"
            >
              Record a new ghost (re-run)
            </button>
            {mode === 'live' && (
              <button
                type="button"
                disabled={creating || quotaExhausted || hasValidationError}
                onClick={(e) => void submitWithStrategy(false, true, e)}
                className="btn btn-ghost btn-sm text-[11px] font-bold text-ink-2 hover:text-ink"
                data-testid="create-custom-skip-ghost"
              >
                Skip ghost
              </button>
            )}
          </div>
        </div>
      ) : canUseMatchingPb && matchingPb ? (
        <div className="space-y-1.5">
          <button
            type="button"
            disabled={creating || quotaExhausted || hasValidationError || pbLoading}
            onClick={(e) => void submitWithStrategy(true, false, e)}
            className="btn btn-primary btn-lg w-full"
            data-testid="create-custom-challenge-submit"
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span className="truncate">
              {quotaExhausted
                ? 'Daily limit reached (3/3 today)'
                : creating
                  ? 'Posting challenge...'
                  : `Post Challenge (use my best: ${formatMs(matchingPb.timeMs)})`}
            </span>
          </button>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
            <button
              type="button"
              disabled={creating || quotaExhausted || hasValidationError}
              onClick={triggerRecordDraftGhost}
              className="btn btn-ghost btn-sm text-[11px] font-bold text-ink-2 hover:text-ink"
              data-testid="create-custom-record-new-ghost"
            >
              Record a new ghost
            </button>
            {mode === 'live' && (
              <button
                type="button"
                disabled={creating || quotaExhausted || hasValidationError}
                onClick={(e) => void submitWithStrategy(false, true, e)}
                className="btn btn-ghost btn-sm text-[11px] font-bold text-ink-2 hover:text-ink"
                data-testid="create-custom-skip-ghost"
              >
                Skip ghost
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          {recordedGhost && !recordedGhostMatches && (
            <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
              {(!recordedGhostFit.ok && recordedGhostFit.message) ||
                'Challenge rule or letters changed — record a fresh base time for these settings.'}
            </div>
          )}
          <button
            type="button"
            disabled={creating || quotaExhausted || hasValidationError}
            onClick={triggerRecordDraftGhost}
            className="btn btn-primary btn-lg w-full"
            data-testid="create-custom-challenge-submit"
          >
            <Check className="h-4 w-4" />
            {quotaExhausted
              ? 'Daily limit reached (3/3 today)'
              : creating
                ? 'Launching practice run...'
                : mode === 'live'
                  ? 'Record Opening Ghost (Play First)'
                  : 'Set Your Time (Play First)'}
          </button>

          {mode === 'live' && (
            <div className="flex justify-center">
              <button
                type="button"
                disabled={creating || quotaExhausted || hasValidationError}
                onClick={(e) => void submitWithStrategy(false, true, e)}
                className="btn btn-ghost btn-sm text-[11px] font-bold text-ink-2 hover:text-ink"
                data-testid="create-custom-skip-ghost"
              >
                Skip ghost (open Live lobby right away)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CreateCustomChallengeModal({
  open,
  onClose,
  ...formProps
}: CreateCustomChallengeModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  const modalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2 sm:p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Create Challenge"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-bezel max-h-[94dvh] w-full max-w-lg overflow-y-auto overflow-x-hidden">
        <div className="glass-chamber space-y-3 p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Swords className="h-4 w-4 shrink-0 text-accent" />
              <h2 className="truncate text-base font-extrabold text-ink sm:text-lg">
                New Challenge
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-ghost btn-sm shrink-0 px-1.5"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <CreateChallengeForm {...formProps} />
        </div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
