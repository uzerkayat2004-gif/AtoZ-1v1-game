export type RuleGatePhase = 'loading' | 'playing' | 'fallback' | 'ready';

export type RuleGateSource = 'entry' | 'hear-rules';

export interface RuleGateState {
  ruleIds: string[];
  activeIndex: number;
  phase: RuleGatePhase;
  source: RuleGateSource;
}

export type ReadyScreenKeyAction =
  | 'dismiss-round-overlay'
  | 'start-from-rule-card'
  | 'start'
  | 'ignore';

export function createRuleGateState(
  ruleIds: string[],
  options: {
    voiceOff: boolean;
    source?: RuleGateSource;
    startReady?: boolean;
  }
): RuleGateState {
  const phase: RuleGatePhase = options.startReady
    ? 'ready'
    : options.voiceOff
      ? 'fallback'
      : 'loading';
  return {
    ruleIds: [...ruleIds],
    activeIndex: 0,
    phase,
    source: options.source ?? 'entry',
  };
}

export function applyRuleGatePlaybackState(
  state: RuleGateState | null,
  pbState: 'loading' | 'playing' | 'fallback'
): RuleGateState | null {
  if (!state) return null;
  if (pbState === 'playing') {
    return { ...state, phase: 'playing' };
  }
  if (pbState === 'fallback') {
    return { ...state, phase: 'fallback' };
  }
  if (state.phase === 'playing' || state.phase === 'ready') {
    return state;
  }
  return { ...state, phase: 'loading' };
}

export function applyRuleGateStep(
  state: RuleGateState | null,
  activeIndex: number
): RuleGateState | null {
  if (!state) return null;
  const clamped = Math.max(0, Math.min(Math.max(0, state.ruleIds.length - 1), activeIndex));
  return { ...state, activeIndex: clamped };
}

/**
 * Called when the rule voice sequence completes naturally.
 * Never dismisses the rule card and never auto-starts a countdown:
 * the rule card stays on screen with the Start button until the user acts.
 */
export function applyRuleGateSequenceFinished(
  state: RuleGateState | null,
  outcomes: ReadonlyArray<{ ok: boolean }>
): RuleGateState | null {
  if (!state) return null;
  const anyPlayed = outcomes.some((o) => o.ok);
  return {
    ...state,
    phase: anyPlayed ? 'ready' : 'fallback',
  };
}

/**
 * Called when the user clicks Skip during rule audio playback.
 * Stops voice but keeps the rule card on screen with the Start button.
 */
export function applyRuleGateSkip(state: RuleGateState | null): RuleGateState | null {
  if (!state) return null;
  return {
    ...state,
    phase: 'ready',
  };
}

export function isReadyStartKey(key: string): boolean {
  return key === 'Enter' || key === ' ' || key === 'Spacebar' || key === 'Space';
}

/**
 * Resolves a keydown event while on the Ready screen (phase === 'ready').
 * - Enter or Space starts the run (or dismisses round overlay), unless Tab
 *   focus is currently on another interactive control (e.g., Hear rules, Back).
 * - Letter keys MUST NEVER start, error, or false-start.
 */
export function resolveReadyScreenKeyAction(
  key: string,
  ctx: {
    hasRoundOverlay: boolean;
    hasRuleCard: boolean;
    isLiveReadyCheck: boolean;
    isRoundBreak: boolean;
    selfReady: boolean;
    focusedOtherControl?: boolean;
  }
): ReadyScreenKeyAction {
  if (!isReadyStartKey(key) || ctx.focusedOtherControl) {
    return 'ignore';
  }
  if (ctx.hasRoundOverlay) {
    return 'dismiss-round-overlay';
  }
  if ((ctx.isLiveReadyCheck || ctx.isRoundBreak) && ctx.selfReady) {
    return 'ignore';
  }
  if (ctx.hasRuleCard) {
    return 'start-from-rule-card';
  }
  return 'start';
}
