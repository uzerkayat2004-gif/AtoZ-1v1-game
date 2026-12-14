import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bot,
  Crown,
  FastForward,
  Home,
  Pause,
  Play,
  SkipForward,
  Trophy,
  X,
} from 'lucide-react';
import { computeGhostCursorAtElapsed } from '../../shared/ghosts';
import type { CupMatch, CupMatchRoundReplay, CupParticipant } from '../../shared/types';
import { formatMs } from '../engine/typingEngine';
import { soundEngine } from '../engine/soundEngine';
import { AvatarCircle } from './AvatarBadge';

type CupWatchModalProps = {
  open: boolean;
  match: CupMatch | null;
  champion?: CupParticipant | null | undefined;
  onClose: () => void;
};

function ParticipantAvatarTag({
  player,
  winner,
}: {
  player: CupParticipant;
  winner?: boolean | undefined;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="relative">
        <AvatarCircle
          username={player.username}
          avatarUrl={player.avatarUrl}
          size="sm"
        />
        {winner && (
          <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-amber-950 shadow-xs">
            <Crown className="h-2.5 w-2.5" />
          </span>
        )}
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <span className="truncate text-xs font-extrabold text-ink sm:text-sm">
            {player.username}
          </span>
          {player.isBot && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-slate-500/15 px-1.5 py-0.5 font-mono text-[9px] font-extrabold uppercase text-ink-2">
              <Bot className="h-2.5 w-2.5" />
              Bot
            </span>
          )}
        </div>
        <div className="font-mono text-[10px] font-semibold text-ink-3">
          Seed #{player.seed}
        </div>
      </div>
    </div>
  );
}

function CupWatchPlayer({
  match,
  champion,
  onClose,
}: {
  match: CupMatch;
  champion?: CupParticipant | null | undefined;
  onClose: () => void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const lastTickRef = useRef<number | null>(null);
  const cueStageRef = useRef<Record<string, boolean>>({});

  const rounds: CupMatchRoundReplay[] = useMemo(() => match.rounds, [match.rounds]);
  const activeRound = rounds[roundIdx] ?? rounds[0] ?? null;

  const p1 = match.p1;
  const p2 = match.p2;

  const roundDurationMs = useMemo(() => {
    if (!activeRound) return 5000;
    const t1 =
      activeRound.p1.timeMs ??
      activeRound.p1.offsetsMs[activeRound.p1.offsetsMs.length - 1] ??
      match.limitMs;
    const t2 =
      activeRound.p2.timeMs ??
      activeRound.p2.offsetsMs[activeRound.p2.offsetsMs.length - 1] ??
      match.limitMs;
    return Math.max(2500, t1, t2) + 900;
  }, [activeRound, match.limitMs]);

  useEffect(() => {
    soundEngine.unlockFromGesture();
    void soundEngine.playVoiceLine('taunt_start');
  }, []);

  const elapsedRef = useRef(0);
  useEffect(() => {
    elapsedRef.current = elapsedMs;
  }, [elapsedMs]);

  // Animation loop for replay clock (all state transitions occur inside async rAF callback)
  useEffect(() => {
    if (!playing || !activeRound) return;

    let raf = 0;
    const step = (now: number) => {
      const prev = lastTickRef.current ?? now;
      const dt = Math.min(80, Math.max(0, now - prev));
      lastTickRef.current = now;

      const next = elapsedRef.current + dt * speed;
      if (next >= roundDurationMs) {
        if (roundIdx < rounds.length - 1) {
          lastTickRef.current = null;
          elapsedRef.current = 0;
          setRoundIdx((idx) => Math.min(rounds.length - 1, idx + 1));
          setElapsedMs(0);
        } else {
          elapsedRef.current = roundDurationMs;
          setElapsedMs(roundDurationMs);
          setPlaying(false);
        }
        return;
      }

      elapsedRef.current = next;
      setElapsedMs(next);
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, roundIdx, rounds.length, roundDurationMs, activeRound]);

  // Cumulative scores up to active round
  const liveScore = useMemo(() => {
    if (!p1 || !p2) return { p1: 0, p2: 0 };
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i <= roundIdx && i < rounds.length; i++) {
      const r = rounds[i]!;
      const rEnd = Math.max(
        r.p1.timeMs ?? r.p1.offsetsMs[r.p1.offsetsMs.length - 1] ?? 5000,
        r.p2.timeMs ?? r.p2.offsetsMs[r.p2.offsetsMs.length - 1] ?? 5000
      );
      if (i < roundIdx || elapsedMs >= rEnd) {
        if (r.winnerUserId === p1.userId) s1 += 1;
        else if (r.winnerUserId === p2.userId) s2 += 1;
      }
    }
    return { p1: s1, p2: s2 };
  }, [elapsedMs, p1, p2, roundIdx, rounds]);

  const finishTiming = useMemo(() => {
    if (!activeRound) return { firstFinish: 999999, finishMs1: 999999, finishMs2: 999999 };
    const finishMs1 = activeRound.p1.timeMs ?? match.limitMs;
    const finishMs2 = activeRound.p2.timeMs ?? match.limitMs;
    return {
      firstFinish: Math.min(finishMs1, finishMs2),
      finishMs1,
      finishMs2,
    };
  }, [activeRound, match.limitMs]);

  const commentary = useMemo(() => {
    if (!activeRound || !p1 || !p2) return 'Ready on the line...';
    if (elapsedMs < finishTiming.firstFinish) {
      return match.roundKind === 'final'
        ? 'Grand Final replay live. Two finalists on the keys.'
        : `${match.roundLabel} — lights out!`;
    }
    const isLastRound = roundIdx === rounds.length - 1;
    if (isLastRound && match.roundKind === 'final' && champion) {
      return champion.isBot
        ? 'The bots took the Cup today!'
        : `${champion.username} claims the Daily Cup!`;
    }
    const diff = Math.abs(finishTiming.finishMs1 - finishTiming.finishMs2);
    const roundWinner = activeRound.winnerUserId === p1.userId ? p1 : p2;
    return diff < 350
      ? 'Photo finish!'
      : `${roundWinner.username} takes Round ${activeRound.roundNumber}!`;
  }, [activeRound, champion, elapsedMs, finishTiming, match.roundKind, match.roundLabel, p1, p2, roundIdx, rounds.length]);

  // Trigger non-overlapping voice commentary cue once when round finishes
  useEffect(() => {
    if (!activeRound || !p1 || !p2) return;
    const rKey = `${match.matchId}:r${activeRound.roundNumber}`;
    if (elapsedMs >= finishTiming.firstFinish && !cueStageRef.current[`${rKey}:win`]) {
      cueStageRef.current[`${rKey}:win`] = true;
      const isLastRound = roundIdx === rounds.length - 1;
      if (isLastRound && match.roundKind === 'final' && champion) {
        void soundEngine.playVoiceLine(champion.isBot ? 'roast_lost_bot' : 'hype_rank1');
      } else {
        const diff = Math.abs(finishTiming.finishMs1 - finishTiming.finishMs2);
        void soundEngine.playVoiceLine(diff < 350 ? 'hype_pb' : 'hype_win');
      }
    }
  }, [activeRound, champion, elapsedMs, finishTiming, match.matchId, match.roundKind, p1, p2, roundIdx, rounds.length]);

  if (!p1 || !p2 || !activeRound) return null;

  const seqLen = activeRound.sequence.length || 26;
  const p1Cursor = Math.min(seqLen, computeGhostCursorAtElapsed(activeRound.p1.offsetsMs, elapsedMs));
  const p2Cursor = Math.min(seqLen, computeGhostCursorAtElapsed(activeRound.p2.offsetsMs, elapsedMs));
  const p1Pct = Math.round((p1Cursor / seqLen) * 100);
  const p2Pct = Math.round((p2Cursor / seqLen) * 100);
  const p1Done = p1Cursor >= seqLen && activeRound.p1.completed;
  const p2Done = p2Cursor >= seqLen && activeRound.p2.completed;

  const jumpToRound = (targetIdx: number) => {
    soundEngine.unlockFromGesture();
    lastTickRef.current = null;
    setRoundIdx(targetIdx);
    setElapsedMs(0);
    setPlaying(true);
  };

  const handleSkipNextRound = () => {
    if (roundIdx < rounds.length - 1) {
      jumpToRound(roundIdx + 1);
    } else {
      cueStageRef.current = {};
      jumpToRound(0);
    }
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Watch ${match.roundLabel}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-bezel max-h-[92dvh] w-full max-w-2xl overflow-y-auto overflow-x-hidden">
        <div className="glass-chamber dot-matrix space-y-4 p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onClose}
                className="btn btn-ghost btn-sm px-2 text-xs"
                aria-label="Back"
                data-testid="nav-back-btn"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                onClick={onClose}
                className="btn btn-ghost btn-sm px-2 text-xs"
                aria-label="Home"
                data-testid="nav-home-btn"
              >
                <Home className="h-3.5 w-3.5" />
                Home
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-ghost btn-sm px-2"
              aria-label="Close replay"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-accent">
                <Trophy className="h-3.5 w-3.5 text-amber-500" />
                {match.roundLabel} · Watch Replay
              </div>
              <h2 className="mt-0.5 text-lg font-extrabold text-ink sm:text-xl">
                {p1.username} vs {p2.username}
              </h2>
            </div>
          </div>

          <div className="subtile flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
            <ParticipantAvatarTag player={p1} winner={match.winnerUserId === p1.userId} />
            <div className="flex flex-col items-center">
              <div className="font-mono text-2xl font-extrabold text-ink sm:text-3xl">
                {liveScore.p1} - {liveScore.p2}
              </div>
              <div className="font-mono text-[10px] font-bold uppercase text-accent">
                Round {activeRound.roundNumber} of {rounds.length} · {(elapsedMs / 1000).toFixed(2)}s
              </div>
            </div>
            <ParticipantAvatarTag player={p2} winner={match.winnerUserId === p2.userId} />
          </div>

          <div className="rounded-xl border border-accent/25 bg-accent/10 px-3 py-2 text-center text-xs font-bold text-ink">
            {commentary}
          </div>

          <div className="space-y-3">
            {[
              { player: p1, log: activeRound.p1, cursor: p1Cursor, pct: p1Pct, done: p1Done, barCls: 'bg-accent' },
              { player: p2, log: activeRound.p2, cursor: p2Cursor, pct: p2Pct, done: p2Done, barCls: 'bg-[#FF4D6D]' },
            ].map((lane) => {
              const char = lane.done ? '✓' : activeRound.sequence[lane.cursor] ?? 'Z';
              return (
                <div key={lane.player.userId} className="subtile space-y-1.5 rounded-2xl p-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-extrabold text-ink">
                      {lane.player.isBot ? `${lane.player.username} (Bot)` : lane.player.username}
                    </span>
                    <div className="flex items-center gap-2 font-mono font-bold">
                      <span className="rounded-md bg-black/6 px-1.5 py-0.5 text-[11px] text-ink-2 dark:bg-white/8">
                        on {char}
                      </span>
                      <span
                        className={
                          lane.done
                            ? 'text-win'
                            : !lane.log.completed && elapsedMs >= roundDurationMs - 250
                              ? 'text-danger'
                              : 'text-ink'
                        }
                      >
                        {lane.done && lane.log.timeMs !== null
                          ? formatMs(lane.log.timeMs)
                          : !lane.log.completed && elapsedMs >= roundDurationMs - 250
                            ? `DNF · ${lane.cursor}/${seqLen}`
                            : `${lane.cursor}/${seqLen}`}
                      </span>
                    </div>
                  </div>

                  <div className="h-3 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-75 ${lane.barCls}`}
                      style={{ width: `${lane.pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  soundEngine.unlockFromGesture();
                  if (elapsedMs >= roundDurationMs && roundIdx === rounds.length - 1) {
                    cueStageRef.current = {};
                    jumpToRound(0);
                    return;
                  }
                  lastTickRef.current = null;
                  setPlaying((p) => !p);
                }}
                className="btn btn-primary btn-sm"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? 'Pause' : 'Play'}
              </button>

              <button
                type="button"
                onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}
                className="btn btn-secondary btn-sm font-mono"
              >
                <FastForward className="h-3.5 w-3.5" />
                {speed}x
              </button>

              <button
                type="button"
                onClick={handleSkipNextRound}
                className="btn btn-secondary btn-sm"
              >
                <SkipForward className="h-3.5 w-3.5" />
                {roundIdx < rounds.length - 1 ? 'Skip round' : 'Replay match'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {rounds.map((r, i) => (
                <button
                  key={r.roundNumber}
                  type="button"
                  onClick={() => jumpToRound(i)}
                  className={`cursor-pointer rounded-lg px-2 py-1 font-mono text-[11px] font-bold ${
                    i === roundIdx
                      ? 'bg-accent text-[var(--color-accent-ink)]'
                      : 'subtile text-ink-2 hover:text-ink'
                  }`}
                >
                  R{r.roundNumber}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}

export function CupWatchModal({ open, match, champion, onClose }: CupWatchModalProps) {
  if (!open || !match || !match.p1 || !match.p2 || match.rounds.length === 0) {
    return null;
  }
  return <CupWatchPlayer key={match.matchId} match={match} champion={champion} onClose={onClose} />;
}
