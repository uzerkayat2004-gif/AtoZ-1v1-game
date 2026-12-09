/**
 * Pure frame-accurate Web Audio scheduling math for AtoZ v0.0.16.
 * Drives countdown audio + visuals + race start from a single AudioContext clock.
 */

export const MIN_AUDIO_OFFSET_MS = -300;
export const MAX_AUDIO_OFFSET_MS = 300;
export const DEFAULT_COUNTDOWN_LEAD_IN_SEC = 0.15;
export const VOICE_DUCK_GAIN_MULTIPLIER = 0.25; // Duck music to 25% while voice, rule clips, or countdown plays
export const VOICE_CANCEL_FADE_SEC = 0.03; // 30ms click-free cancel ramp

export type CountdownStepSchedule = {
  stepNum: number; // 3, 2, 1, 0 (or 5..0)
  label: string; // '3', '2', '1', 'GO'
  audioTimeSec: number; // AudioContext.currentTime when sound starts
  visualTimeSec: number; // AudioContext.currentTime when visual frame lands (latency + offset compensated)
};

export type CountdownSchedule = {
  startAtAudioSec: number;
  goAtAudioSec: number;
  goAtVisualSec: number;
  outputLatencySec: number;
  userOffsetMs: number;
  steps: CountdownStepSchedule[];
};

export type CountdownFrameState = {
  started: boolean;
  isGo: boolean;
  stepNum: number;
  label: string;
  scheduledVisualSec: number;
  elapsedSinceGoMs: number;
};

export type AudioDebugEntry = {
  stepNum: number;
  label: string;
  scheduledVisualSec: number;
  actualFrameSec: number;
  driftMs: number;
};

export function clampAudioOffsetMs(offsetMs: number): number {
  if (!Number.isFinite(offsetMs)) return 0;
  return Math.max(MIN_AUDIO_OFFSET_MS, Math.min(MAX_AUDIO_OFFSET_MS, Math.round(offsetMs)));
}

export function resolveOutputLatencySec(ctx: {
  outputLatency?: number | undefined;
  baseLatency?: number | undefined;
}): number {
  const outLat = typeof ctx.outputLatency === 'number' && Number.isFinite(ctx.outputLatency) && ctx.outputLatency > 0
    ? ctx.outputLatency
    : 0;
  if (outLat > 0) return Math.min(0.5, outLat);
  const baseLat = typeof ctx.baseLatency === 'number' && Number.isFinite(ctx.baseLatency) && ctx.baseLatency > 0
    ? ctx.baseLatency
    : 0;
  return Math.min(0.5, baseLat);
}

/**
 * Schedules a complete N..1..GO countdown in one burst on AudioContext.currentTime:
 * startAt = ctxCurrentTimeSec + 0.15
 * step N at startAt, N-1 at startAt + 1, ..., 1 at startAt + (N-1), GO at startAt + N.
 */
export function computeCountdownSchedule(params: {
  ctxCurrentTimeSec: number;
  stepCount: number;
  leadInSec?: number | undefined;
  outputLatencySec?: number | undefined;
  userOffsetMs?: number | undefined;
}): CountdownSchedule {
  const stepCount = Math.max(1, Math.floor(params.stepCount));
  const leadInSec = Math.max(0.02, params.leadInSec ?? DEFAULT_COUNTDOWN_LEAD_IN_SEC);
  const outputLatencySec = Math.max(0, params.outputLatencySec ?? 0);
  const userOffsetMs = clampAudioOffsetMs(params.userOffsetMs ?? 0);
  const compensationSec = outputLatencySec + userOffsetMs / 1000;

  const startAtAudioSec = params.ctxCurrentTimeSec + leadInSec;
  const steps: CountdownStepSchedule[] = [];

  for (let i = 0; i <= stepCount; i++) {
    const stepNum = stepCount - i;
    const audioTimeSec = startAtAudioSec + i;
    const visualTimeSec = audioTimeSec + compensationSec;
    steps.push({
      stepNum,
      label: stepNum > 0 ? String(stepNum) : 'GO',
      audioTimeSec,
      visualTimeSec,
    });
  }

  const goStep = steps[steps.length - 1]!;
  return {
    startAtAudioSec,
    goAtAudioSec: goStep.audioTimeSec,
    goAtVisualSec: goStep.visualTimeSec,
    outputLatencySec,
    userOffsetMs,
    steps,
  };
}

/**
 * Evaluates which countdown visual should be displayed on the current rAF frame
 * using the exact same AudioContext.currentTime clock that scheduled the audio.
 */
export function resolveCountdownFrameState(
  schedule: CountdownSchedule,
  ctxCurrentTimeSec: number
): CountdownFrameState {
  const first = schedule.steps[0]!;
  if (ctxCurrentTimeSec >= schedule.goAtVisualSec) {
    return {
      started: true,
      isGo: true,
      stepNum: 0,
      label: 'GO',
      scheduledVisualSec: schedule.goAtVisualSec,
      elapsedSinceGoMs: Math.max(0, (ctxCurrentTimeSec - schedule.goAtVisualSec) * 1000),
    };
  }
  if (ctxCurrentTimeSec < first.visualTimeSec) {
    return {
      started: false,
      isGo: false,
      stepNum: first.stepNum,
      label: first.label,
      scheduledVisualSec: first.visualTimeSec,
      elapsedSinceGoMs: 0,
    };
  }
  let active = first;
  for (const step of schedule.steps) {
    if (ctxCurrentTimeSec >= step.visualTimeSec) {
      active = step;
    } else {
      break;
    }
  }
  return {
    started: true,
    isGo: active.stepNum === 0,
    stepNum: active.stepNum,
    label: active.label,
    scheduledVisualSec: active.visualTimeSec,
    elapsedSinceGoMs: 0,
  };
}

/**
 * Schedules result sting followed strictly by a 300ms pause and then voice line
 * directly on the AudioContext clock (zero setTimeout jitter).
 */
export function computeResultAudioSchedule(params: {
  ctxCurrentTimeSec: number;
  stingDurationSec: number;
  pauseSec?: number | undefined;
  leadInSec?: number | undefined;
}): { stingAtSec: number; voiceAtSec: number } {
  const leadInSec = Math.max(0, params.leadInSec ?? 0.02);
  const pauseSec = Math.max(0, params.pauseSec ?? 0.3);
  const stingAtSec = params.ctxCurrentTimeSec + leadInSec;
  const voiceAtSec = stingAtSec + Math.max(0, params.stingDurationSec) + pauseSec;
  return { stingAtSec, voiceAtSec };
}
