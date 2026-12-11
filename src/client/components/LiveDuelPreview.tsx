import { useEffect, useRef, useState } from 'react';
import { Trophy, Zap } from 'lucide-react';
import { ALPHABET } from '../../shared/sequences';

/** Animated Arcade VS Broadcast Cabinet with live keystroke trails & Tug-of-War clash bar. */
export function LiveDuelPreview() {
  const [p1, setP1] = useState(0);
  const [p2, setP2] = useState(0);
  const [p2Stunned, setP2Stunned] = useState(false);
  const [ms, setMs] = useState(0);
  const [finished, setFinished] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const updateActive = (inView: boolean) => {
      setIsVisible(inView && document.visibilityState !== 'hidden');
    };
    let currentlyInView = false;
    const observer = new IntersectionObserver(
      (entries) => {
        currentlyInView = Boolean(entries[0]?.isIntersecting);
        updateActive(currentlyInView);
      },
      { threshold: 0.05 },
    );
    observer.observe(el);
    const onVis = () => updateActive(currentlyInView);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    const clear = () => {
      timers.current.forEach((id) => window.clearTimeout(id));
      timers.current = [];
    };
    if (!isVisible) {
      clear();
      return;
    }
    const at = (fn: () => void, t: number) => timers.current.push(window.setTimeout(fn, t));

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      at(() => {
        setP1(26);
        setP2(24);
        setMs(3312);
        setFinished(true);
      }, 0);
      return clear;
    }

    const run = () => {
      clear();
      setP1(0);
      setP2(0);
      setP2Stunned(false);
      setMs(0);
      setFinished(false);

      let t1 = 500;
      let t2 = 490;
      for (let i = 1; i <= 26; i++) {
        t1 += 118 + ((i * 17) % 24);
        const k1 = i;
        const time1 = t1;
        at(() => {
          setP1(k1);
          setMs(time1 - 500);
          if (k1 === 26) {
            setMs(3312);
            setFinished(true);
          }
        }, t1);

        if (i === 17) {
          const s = t2 + 65;
          at(() => setP2Stunned(true), s);
          at(() => setP2Stunned(false), s + 260);
          t2 += 265;
        }
        t2 += 115 + ((i * 13) % 22);
        const k2 = i;
        at(() => setP2(k2), t2);
      }
      at(run, Math.max(t1, t2) + 2700);
    };

    run();
    return clear;
  }, [isVisible]);

  const lead = p1 - p2;
  const tugPct = Math.max(15, Math.min(85, 50 + lead * 7));

  const getTrail = (idx: number) => {
    const start = Math.max(0, idx - 2);
    return ALPHABET.slice(start, Math.min(26, idx + 1));
  };

  return (
    <div ref={rootRef} className="glass-bezel">
      <div className="glass-chamber dot-matrix p-4 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2 sm:mb-5">
          <div className="subtile inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-bold text-ink shadow-2xs sm:text-xs">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-70" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accent" />
            </span>
            LIVE 1v1 · DECIDER ROUND
          </div>
          <div className="subtile rounded-xl px-3 py-1 font-mono text-sm font-extrabold tabular-nums text-ink shadow-2xs sm:text-base">
            {(ms / 1000).toFixed(3)}s
          </div>
        </div>

        {/* Player 1 Card */}
        <div className="subtile rounded-2xl p-3.5 shadow-sm sm:p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/15 font-mono text-xs font-extrabold text-accent">
                A
              </span>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-extrabold text-ink">Aarav</span>
                  <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-accent dark:bg-[#EBA87B]/18 dark:text-[#F5DFC9]">
                    1876
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1">
                  <span className="h-1.5 w-4 rounded-full bg-accent" />
                  <span className="h-1.5 w-4 rounded-full bg-slate-200 dark:bg-white/12" />
                </div>
              </div>
            </div>

            <div className="flex min-w-[92px] shrink-0 items-center justify-end gap-1 sm:min-w-[104px]">
              {getTrail(p1).map((ch, idx, arr) => {
                const isCur = idx === arr.length - 1 && p1 < 26;
                return (
                  <span
                    key={`p1-${ch}`}
                    className={`flex h-7 w-7 items-center justify-center font-mono text-xs font-extrabold transition-transform duration-100 sm:h-8 sm:w-8 ${
                      p1 >= 26 && idx === arr.length - 1
                        ? 'mech-cap-done'
                        : isCur
                          ? 'mech-cap-active'
                          : 'mech-cap-done opacity-70'
                    }`}
                  >
                    {ch}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="h-2.5 overflow-hidden rounded-full bg-indigo-100/80 p-0.5 dark:bg-white/8">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-100"
              style={{ width: `${(p1 / 26) * 100}%` }}
            />
          </div>
        </div>

        {/* Center VS Clash Meter */}
        <div className="my-3 flex items-center gap-2.5 px-1">
          <span className="subtile flex h-7 w-7 shrink-0 items-center justify-center rounded-xl font-mono text-[11px] font-extrabold text-accent shadow-2xs">
            VS
          </span>
          <div className="relative h-3 flex-1 overflow-hidden rounded-full border border-white bg-rose-200/80 p-0.5 shadow-inner dark:border-white/8 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-accent transition-all duration-150"
              style={{ width: `${tugPct}%` }}
            />
          </div>
          <span className="w-20 text-right font-mono text-[11px] font-bold text-ink-2">
            {lead > 0 ? `+${lead} ahead` : lead < 0 ? `${lead} behind` : 'Tied!'}
          </span>
        </div>

        {/* Player 2 Card */}
        <div
          className={`rounded-2xl border p-3.5 shadow-sm transition-colors sm:p-4 ${
            p2Stunned
              ? 'animate-key-shake border-rose-300 bg-rose-50/95 dark:border-danger/50 dark:bg-danger/10'
              : 'subtile'
          }`}
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-500/15 font-mono text-xs font-extrabold text-danger">
                V
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-extrabold text-ink">Viper</span>
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink-2 dark:bg-white/8">
                    2045
                  </span>
                  {p2Stunned && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 font-mono text-[10px] font-extrabold text-danger dark:bg-rose-500/20">
                      <Zap className="h-3 w-3" />
                      0.25s
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-1">
                  <span className="h-1.5 w-4 rounded-full bg-danger" />
                  <span className="h-1.5 w-4 rounded-full bg-slate-200 dark:bg-white/12" />
                </div>
              </div>
            </div>

            <div className="flex min-w-[92px] shrink-0 items-center justify-end gap-1 sm:min-w-[104px]">
              {getTrail(p2).map((ch, idx, arr) => {
                const isCur = idx === arr.length - 1;
                return (
                  <span
                    key={`p2-${ch}`}
                    className={`flex h-7 w-7 items-center justify-center font-mono text-xs font-extrabold sm:h-8 sm:w-8 ${
                      p2Stunned && isCur
                        ? 'mech-cap-stun'
                        : isCur
                          ? 'mech-cap'
                          : 'mech-cap-done opacity-65'
                    }`}
                  >
                    {ch}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="h-2.5 overflow-hidden rounded-full bg-rose-100/75 p-0.5 dark:bg-white/8">
            <div
              className="h-full rounded-full bg-danger transition-[width] duration-100"
              style={{ width: `${(p2 / 26) * 100}%` }}
            />
          </div>
        </div>

        {/* Footer Victory Strip */}
        <div className="mt-3.5 flex items-center justify-between px-1 text-xs font-semibold text-ink-2">
          <span>{finished ? 'Aarav clutches Round 3 in 3.312s!' : 'Clean accuracy beats mashing keys.'}</span>
          {finished && (
            <span className="inline-flex items-center gap-1 font-mono text-xs font-extrabold text-win">
              <Trophy className="h-3.5 w-3.5 text-amber-500" />
              2 – 1 WIN
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
