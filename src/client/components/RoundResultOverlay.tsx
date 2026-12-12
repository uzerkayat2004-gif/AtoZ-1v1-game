import { createPortal } from 'react-dom';
import { Trophy, Minus, XCircle } from 'lucide-react';
import { formatMs } from '../engine/typingEngine';

export type RoundResultOverlayProps = {
  roundNumber: number;
  outcome: 'win' | 'lose' | 'draw';
  selfTimeMs: number | null;
  oppTimeMs: number | null;
  oppName: string;
  selfScore: number;
  oppScore: number;
  onSkip: () => void;
};

/**
 * Full-screen ~2.5s announcement overlay shown when a non-final round ends in a
 * multi-round 1v1 match (before the 30s RoundBreakPanel). Tap anywhere to skip.
 */
export function RoundResultOverlay({
  roundNumber,
  outcome,
  selfTimeMs,
  oppTimeMs,
  oppName,
  selfScore,
  oppScore,
  onSkip,
}: RoundResultOverlayProps) {
  const headline =
    outcome === 'win'
      ? `ROUND ${roundNumber} WON`
      : outcome === 'lose'
        ? `ROUND ${roundNumber} LOST`
        : `ROUND ${roundNumber} DRAW`;

  const accentBorder =
    outcome === 'win'
      ? 'border-emerald-400/55 bg-emerald-950/80 shadow-emerald-500/25'
      : outcome === 'lose'
        ? 'border-rose-400/55 bg-rose-950/80 shadow-rose-500/25'
        : 'border-slate-400/45 bg-slate-900/85 shadow-slate-500/20';

  const headlineColor =
    outcome === 'win'
      ? 'text-emerald-400'
      : outcome === 'lose'
        ? 'text-rose-400'
        : 'text-slate-200';

  const badgeBg =
    outcome === 'win'
      ? 'bg-emerald-500/20 text-emerald-300'
      : outcome === 'lose'
        ? 'bg-rose-500/20 text-rose-300'
        : 'bg-slate-500/25 text-slate-200';

  const selfLabel = selfTimeMs !== null ? formatMs(selfTimeMs) : 'DNF';
  const oppLabel = oppTimeMs !== null ? formatMs(oppTimeMs) : 'DNF';

  const overlayNode = (
    <div
      role="button"
      tabIndex={0}
      onClick={onSkip}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
          e.preventDefault();
          onSkip();
        }
      }}
      className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      data-testid="round-result-overlay"
      data-outcome={outcome}
    >
      <div
        className={`animate-round-pop max-h-[92dvh] w-full max-w-md overflow-y-auto overflow-x-hidden rounded-3xl border-2 px-6 py-8 text-center shadow-2xl ${accentBorder}`}
      >
        <div
          className={`mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl ${badgeBg}`}
        >
          {outcome === 'win' ? (
            <Trophy className="h-6 w-6" />
          ) : outcome === 'lose' ? (
            <XCircle className="h-6 w-6" />
          ) : (
            <Minus className="h-6 w-6" />
          )}
        </div>

        <h2
          className={`font-mono text-3xl font-black uppercase tracking-tight sm:text-4xl ${headlineColor}`}
          data-testid="round-result-headline"
        >
          {headline}
        </h2>

        <p
          className="mt-3 font-mono text-sm font-bold text-white/90 sm:text-base"
          data-testid="round-result-times"
        >
          You {selfLabel} · {oppName} {oppLabel}
        </p>

        <div
          className="mt-4 inline-flex items-center rounded-full border border-white/15 bg-white/10 px-4 py-1 font-mono text-lg font-black tracking-widest text-white"
          data-testid="round-result-score"
        >
          {selfScore} - {oppScore}
        </div>

        <div className="mt-5 text-[11px] font-semibold text-white/55">
          Click anywhere or press Enter / Space to skip
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(overlayNode, document.body) : overlayNode;
}
