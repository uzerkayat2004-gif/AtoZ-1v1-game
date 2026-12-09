import { Check, Clock, Loader2, SkipForward, Trophy, Volume2 } from 'lucide-react';
import { formatMs } from '../engine/typingEngine';

export type RoundBreakUiProps = {
  completedRound: number;
  nextRound: number;
  seriesFormat: number;
  selfName: string;
  oppName: string;
  selfScore: number;
  oppScore: number;
  selfTimeMs: number | null;
  oppTimeMs: number | null;
  wonRound: boolean;
  replayed?: boolean | undefined;
  breakLeftSec: number;
  selfReady: boolean;
  oppReady: boolean;
  oppIsInstantBot: boolean;
  pending: boolean;
  nextRoundLabel?: string | undefined;
  onReady: () => void;
  canHearRules?: boolean | undefined;
  voicePlaying?: boolean | undefined;
  onHearRules?: (() => void) | undefined;
  onSkipVoice?: (() => void) | undefined;
};

/**
 * Shared inter-round break screen rendered between rounds in all multi-round modes
 * (Live 1v1 Daily/Ranked/Friend, Daily Cup Bo3/Bo5, and Bot Dojo Bo3/Bo5).
 */
export function RoundBreakPanel({
  completedRound,
  nextRound,
  seriesFormat,
  selfName,
  oppName,
  selfScore,
  oppScore,
  selfTimeMs,
  oppTimeMs,
  wonRound,
  replayed = false,
  breakLeftSec,
  selfReady,
  oppReady,
  oppIsInstantBot,
  pending,
  nextRoundLabel,
  onReady,
  canHearRules = false,
  voicePlaying = false,
  onHearRules,
  onSkipVoice,
}: RoundBreakUiProps) {
  const outcomeTitle = replayed
    ? `Round ${completedRound} Draw · Replay`
    : wonRound
      ? `Round ${completedRound} Won`
      : `Round ${completedRound} Lost`;
  const outcomeCls = replayed
    ? 'border border-slate-400/45 bg-slate-500/20 text-slate-700 dark:text-slate-200'
    : wonRound
      ? 'border border-emerald-500/50 bg-emerald-500/22 text-emerald-700 dark:text-emerald-300'
      : 'border border-rose-500/50 bg-rose-500/22 text-rose-700 dark:text-rose-300';

  return (
    <div
      className="card-glass w-full space-y-2.5 p-3 text-center sm:space-y-3 sm:p-4"
      data-testid="round-break-card"
    >
      {/* Top status bar: Round outcome + Series score + 30s break timer */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 font-mono text-xs font-black uppercase tracking-wide shadow-sm sm:text-sm ${outcomeCls}`}
            data-testid="round-break-outcome"
          >
            <Trophy className="h-3.5 w-3.5 shrink-0" />
            {outcomeTitle}
          </span>
          <span
            className="rounded-full bg-black/6 px-2.5 py-1 font-mono text-xs font-bold text-ink-2 dark:bg-white/8"
            data-testid="round-break-score"
          >
            {selfScore}–{oppScore} · {seriesFormat === 1 ? '1 round' : `Bo${seriesFormat}`}
          </span>
        </div>

        <span
          className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 font-mono text-xs font-extrabold text-accent"
          data-testid="round-break-timer"
        >
          <Clock className="h-3.5 w-3.5 shrink-0" />
          Break · {breakLeftSec}s
        </span>
      </div>

      {/* Round N times comparison */}
      <div
        className="grid grid-cols-2 gap-2.5 text-center"
        data-testid="round-break-result"
      >
        <div className="subtile flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-2.5">
          <span
            className="w-full truncate whitespace-nowrap text-xs font-extrabold text-ink"
            title={selfName}
          >
            {selfName}
          </span>
          <span
            className={`whitespace-nowrap font-mono text-[11px] font-extrabold ${
              selfReady ? 'text-win' : 'text-ink-3'
            }`}
          >
            {selfReady ? 'Ready ✔' : 'Waiting...'}
          </span>
          <div className="font-mono text-sm font-extrabold text-ink">
            {selfTimeMs !== null ? formatMs(selfTimeMs) : 'DNF'}
          </div>
        </div>

        <div className="subtile flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-2.5">
          <span
            className="w-full truncate whitespace-nowrap text-xs font-extrabold text-ink"
            title={oppName}
          >
            {oppName}
          </span>
          <span
            className={`whitespace-nowrap font-mono text-[11px] font-extrabold ${
              oppReady ? 'text-win' : 'text-ink-3'
            }`}
            data-testid="round-break-opp-status"
          >
            {oppReady ? 'Ready ✔' : 'Waiting...'}
          </span>
          <div className="font-mono text-sm font-extrabold text-ink">
            {oppTimeMs !== null ? formatMs(oppTimeMs) : 'DNF'}
          </div>
        </div>
      </div>

      {/* Next round + Ready CTA / Waiting banner */}
      {!selfReady ? (
        <div className="space-y-1.5">
          <button
            type="button"
            disabled={pending}
            onClick={onReady}
            className="btn btn-primary btn-lg min-h-12 w-full text-base font-extrabold shadow-md"
            data-testid="round-break-ready-btn"
          >
            <Check className="h-5 w-5 shrink-0" />
            {pending ? 'Confirming...' : 'Ready'}
          </button>
          <div className="text-[11px] font-semibold text-ink-3">
            Round {nextRound}
            {nextRoundLabel ? ` (${nextRoundLabel})` : ''} starts on 5s countdown once{' '}
            {oppReady || oppIsInstantBot ? 'you click Ready' : 'both are ready'}, or in {breakLeftSec}s
          </div>
        </div>
      ) : (
        <div
          className="flex flex-col items-center justify-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/12 px-3 py-2.5"
          data-testid="waiting-for-opponent-ready"
        >
          <div className="flex items-center gap-2 font-mono text-xs font-extrabold text-win sm:text-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            Waiting for opponent...
          </div>
          <div className="text-[11px] font-semibold text-ink-2">
            Round {nextRound} countdown starts when {oppName} hits Ready or in {breakLeftSec}s
          </div>
        </div>
      )}

      {(canHearRules || voicePlaying) && (onHearRules || onSkipVoice) && (
        <div className="flex items-center justify-center gap-2">
          {canHearRules && onHearRules && (
            <button
              type="button"
              onClick={onHearRules}
              className="btn btn-ghost btn-sm text-xs text-ink-2"
              data-testid="hear-rules-btn"
            >
              <Volume2 className="h-3.5 w-3.5 text-accent" />
              Hear rules
            </button>
          )}
          {voicePlaying && onSkipVoice && (
            <button
              type="button"
              onClick={onSkipVoice}
              className="btn btn-ghost btn-sm text-xs text-danger"
              data-testid="skip-voice-btn"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Skip
            </button>
          )}
        </div>
      )}
    </div>
  );
}
