import { useEffect, useMemo, useState } from 'react';
import { computeGhostCursorAtElapsed } from '../../shared/ghosts';
import type { GhostRun } from '../../shared/types';
import { formatMs } from '../engine/typingEngine';
import { AvatarCircle } from './AvatarBadge';

const PREVIEW_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function LiveGhostPreviewStrip({
  ghosts,
  limitMs,
  compact = false,
  loading = false,
}: {
  ghosts: GhostRun[];
  limitMs?: number | undefined;
  compact?: boolean | undefined;
  loading?: boolean | undefined;
}) {
  const [elapsedMs, setElapsedMs] = useState(0);

  const { loopDurationMs, simMaxMs } = useMemo(() => {
    const slowestEffective = ghosts.reduce((mx, g) => {
      const capped =
        g.isBot && limitMs && limitMs > 0 ? Math.min(g.totalMs, limitMs + 400) : g.totalMs;
      return Math.max(mx, capped);
    }, 5000);
    return {
      loopDurationMs: Math.min(9500, Math.max(4500, slowestEffective + 1000)),
      simMaxMs: Math.max(4500, slowestEffective + 900),
    };
  }, [ghosts, limitMs]);

  useEffect(() => {
    if (loading) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      return;
    }

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const cycle = (now - start) % loopDurationMs;
      setElapsedMs((cycle / loopDurationMs) * simMaxMs);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [loading, loopDurationMs, simMaxMs]);

  const hasRealRuns = ghosts.some((g) => !g.isBot);

  if (loading) {
    return (
      <div className="subtile w-full space-y-1 rounded-2xl px-2.5 py-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="whitespace-nowrap font-mono text-[9px] font-extrabold uppercase tracking-wider text-accent">
            Live Race Preview · A→Z
          </span>
          <span className="whitespace-nowrap font-mono text-[9px] font-bold text-ink-3">
            Loading runs...
          </span>
        </div>
        <div className="space-y-1">
          {[1, 2, 3].map((lane) => (
            <div key={lane} className="flex h-4 items-center gap-1.5 opacity-60">
              <span className="w-3 font-mono text-[9px] font-extrabold text-ink-3">{lane}</span>
              <div className="h-3.5 flex-1 animate-pulse rounded-md bg-black/8 dark:bg-white/8" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="subtile w-full space-y-1 rounded-2xl px-2.5 py-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="whitespace-nowrap font-mono text-[9px] font-extrabold uppercase tracking-wider text-accent">
          Live Race Preview · A→Z
        </span>
        <span className="whitespace-nowrap font-mono text-[9px] font-bold text-ink-3">
          {hasRealRuns ? "Today's top runs" : 'Bots warming up'}
        </span>
      </div>

      <div className="space-y-1">
        {ghosts.slice(0, 3).map((g, idx) => {
          const isDnf = Boolean(g.isBot && limitMs && limitMs > 0 && g.totalMs > limitMs);
          const totalLetters = Math.max(1, g.offsetsMs.length);
          const effectiveElapsed = isDnf && limitMs ? Math.min(elapsedMs, limitMs) : elapsedMs;
          const cursor = computeGhostCursorAtElapsed(g.offsetsMs, effectiveElapsed);
          const litCount = Math.min(isDnf ? 25 : 26, Math.round((cursor / totalLetters) * 26));
          return (
            <div key={g.userId} className="flex items-center gap-1.5">
              <div
                className={`flex shrink-0 items-center gap-1.5 ${
                  compact ? 'w-[90px] sm:w-[116px]' : 'w-[126px] sm:w-[152px]'
                }`}
              >
                <span className="w-3 font-mono text-[9px] font-extrabold text-ink-3">
                  {idx + 1}
                </span>
                <AvatarCircle
                  username={g.username}
                  avatarUrl={g.avatarUrl}
                  isBot={Boolean(g.isBot)}
                  size="xs"
                />
                <span className="truncate text-[10px] font-bold text-ink">{g.username}</span>
              </div>

              <div
                className="grid flex-1 gap-[1px] rounded-md bg-black/5 p-0.5 dark:bg-white/5"
                style={{ gridTemplateColumns: 'repeat(26, minmax(0, 1fr))' }}
              >
                {PREVIEW_LETTERS.map((ch, lIdx) => {
                  const active = lIdx === Math.min(25, litCount);
                  const done = lIdx < litCount;
                  return (
                    <span
                      key={ch}
                      className={`flex h-3.5 items-center justify-center rounded-[2px] font-mono text-[7px] font-extrabold transition-colors sm:text-[8px] ${
                        done
                          ? 'bg-win/85 text-white'
                          : active
                            ? 'bg-accent text-[var(--color-accent-ink)]'
                            : 'text-ink-3/60'
                      }`}
                    >
                      {ch}
                    </span>
                  );
                })}
              </div>

              <span
                className={`w-12 shrink-0 text-right font-mono text-[9px] font-bold ${
                  isDnf ? 'text-loss' : 'text-ink-2'
                }`}
              >
                {isDnf ? 'DNF' : formatMs(g.totalMs)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
