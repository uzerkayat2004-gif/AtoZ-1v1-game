import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Flame,
  MessageSquareQuote,
  Play,
  RotateCcw,
  SkipForward,
  Trophy,
} from 'lucide-react';
import {
  resolveCountdownFrameState,
  type CountdownSchedule,
} from '../../shared/audioScheduler';
import { ALPHABET } from '../../shared/sequences';
import type { AudioProfile } from '../../shared/types';
import { apiClient } from '../engine/apiClient';
import { soundEngine, type ActiveVoiceCaption } from '../engine/soundEngine';
import {
  extractKeyboardEventLetter,
  formatMs,
  MISTAKE_STUN_MS,
} from '../engine/typingEngine';
import { triggerHaptic } from '../utils/haptics';
import { KeyRibbon } from './KeyRibbon';

interface WebsiteHeroWarmupProps {
  disabled: boolean;
  audioProfile: AudioProfile;
  hapticsEnabled: boolean;
  voiceCaption?: ActiveVoiceCaption | null | undefined;
  captionsEnabled?: boolean | undefined;
  onEnterGame: () => void;
  onActiveChange?: (isTyping: boolean) => void;
  onRaceStart?: () => void;
}

interface WarmupRobot {
  id: string;
  label: string;
  badge: string;
  targetMs: number;
}

const HERO_ROBOTS: WarmupRobot[] = [
  { id: 'rookie', label: 'Rookie Bot', badge: '9.0s', targetMs: 9000 },
  { id: 'pro', label: 'Pro Bot', badge: '6.5s', targetMs: 6500 },
  { id: 'titan', label: 'Titan Bot', badge: '4.2s', targetMs: 4200 },
];

const FALSE_START_STUN_MS = 300;
const TRIGGER_GRACE_MS = 350;
const DONE_REMATCH_GUARD_MS = 850;
const FALLBACK_COUNTDOWN_STEP_MS = 1000;

type WarmupStatus = 'idle' | 'preparing' | 'countdown' | 'running' | 'done';

export function WebsiteHeroWarmup({
  disabled,
  audioProfile,
  hapticsEnabled,
  voiceCaption,
  captionsEnabled = true,
  onEnterGame,
  onActiveChange,
  onRaceStart,
}: WebsiteHeroWarmupProps) {
  const [botIdx, setBotIdx] = useState(0);
  const selectedBot = HERO_ROBOTS[botIdx] ?? HERO_ROBOTS[0]!;

  const [cursor, setCursor] = useState(0);
  const [botCursor, setBotCursor] = useState(0);
  const [combo, setCombo] = useState(0);
  const [status, setStatus] = useState<WarmupStatus>('idle');
  const [countdownLabel, setCountdownLabel] = useState<string>('3');
  const [goFlashActive, setGoFlashActive] = useState(false);
  const [winner, setWinner] = useState<'player' | 'bot' | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [finishMs, setFinishMs] = useState<number | null>(null);
  const [bestWarmupMs, setBestWarmupMs] = useState<number | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);
  const [stunned, setStunned] = useState(false);
  const [falseStarted, setFalseStarted] = useState(false);
  const [wrongLetter, setWrongLetter] = useState<string | null>(null);
  const [recentHitLetter, setRecentHitLetter] = useState<string | null>(null);
  const [hitKey, setHitKey] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);

  const startRef = useRef(0);
  const stunnedUntilRef = useRef(0);
  const doneAtRef = useRef(0);
  const triggerAtRef = useRef(0);
  const statusRef = useRef<WarmupStatus>('idle');
  const cursorRef = useRef(0);
  const comboRef = useRef(0);
  const bestWarmupMsRef = useRef<number | null>(null);
  const countdownTokenRef = useRef(0);
  const countdownScheduleRef = useRef<CountdownSchedule | null>(null);
  const fallbackGoAtPerfRef = useRef<number | null>(null);
  const lastCountdownLabelRef = useRef<string>('');
  const rafRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);
  const hitFlashSeqRef = useRef(0);

  useEffect(() => {
    onActiveChange?.(status === 'running' || status === 'countdown' || status === 'preparing');
  }, [status, onActiveChange]);

  const clearAllTimers = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      countdownTokenRef.current += 1;
      clearAllTimers();
      soundEngine.cancelScheduledCountdown({ preserveGo: false });
      soundEngine.cancelResultSequence();
      soundEngine.stopActiveVoice();
    };
  }, [clearAllTimers]);

  const reset = useCallback(() => {
    countdownTokenRef.current += 1;
    clearAllTimers();
    soundEngine.cancelScheduledCountdown({ preserveGo: false });
    soundEngine.cancelResultSequence();
    soundEngine.stopActiveVoice();
    countdownScheduleRef.current = null;
    fallbackGoAtPerfRef.current = null;
    lastCountdownLabelRef.current = '';
    setCursor(0);
    cursorRef.current = 0;
    setBotCursor(0);
    setCombo(0);
    comboRef.current = 0;
    setStatus('idle');
    statusRef.current = 'idle';
    setCountdownLabel('3');
    setGoFlashActive(false);
    setWinner(null);
    setElapsedMs(0);
    setFinishMs(null);
    setIsNewBest(false);
    setStunned(false);
    setFalseStarted(false);
    setWrongLetter(null);
    setRecentHitLetter(null);
    stunnedUntilRef.current = 0;
  }, [clearAllTimers]);

  const startBotRace = useCallback(
    (targetMs: number) => {
      const perLetterMs = targetMs / ALPHABET.length;
      let elapsed = 110;
      const steps: Array<{ index: number; atMs: number }> = [];
      for (let i = 1; i <= ALPHABET.length; i++) {
        const jitter = 0.88 + Math.random() * 0.24;
        elapsed += perLetterMs * jitter;
        steps.push({ index: i, atMs: elapsed });
      }
      const scale = targetMs / elapsed;
      steps.forEach((step) => {
        const atMs = Math.max(80, Math.round(step.atMs * scale));
        const id = window.setTimeout(() => {
          if (statusRef.current !== 'running') return;
          setBotCursor(step.index);
          if (step.index >= ALPHABET.length && statusRef.current === 'running') {
            const total = performance.now() - startRef.current;
            clearAllTimers();
            statusRef.current = 'done';
            doneAtRef.current = performance.now();
            setStatus('done');
            setWinner('bot');
            setElapsedMs(total);
            setFinishMs(total);
            setIsNewBest(false);
            setGoFlashActive(false);
            soundEngine.playFinish(audioProfile);
            apiClient.trackFunnelEvent('warmup_finish');
            triggerHaptic('mistake', hapticsEnabled);
            const closeLoss = cursorRef.current >= 22;
            void soundEngine.playResultAudioSequence({
              sting: 'lose',
              voice: {
                closeLoss,
                lostToBot: true,
                lossDeckKey: 'website_warmup',
              },
              gapMs: 220,
              resumeLobbyAfter: false,
            });
          }
        }, atMs);
        timersRef.current.push(id);
      });
    },
    [audioProfile, clearAllTimers, hapticsEnabled]
  );

  // Sample-accurate 3 -> 2 -> 1 -> GO! countdown synced to Web Audio hardware clock
  const startCountdownRace = useCallback(() => {
    const token = ++countdownTokenRef.current;
    soundEngine.unlockFromGesture();
    soundEngine.preloadAfterFirstRace();
    clearAllTimers();
    soundEngine.cancelScheduledCountdown({ preserveGo: false });
    soundEngine.cancelResultSequence();
    soundEngine.stopActiveVoice();

    countdownScheduleRef.current = null;
    fallbackGoAtPerfRef.current = null;
    lastCountdownLabelRef.current = '';
    triggerAtRef.current = performance.now();

    setCursor(0);
    cursorRef.current = 0;
    setBotCursor(0);
    setCombo(0);
    comboRef.current = 0;
    setWinner(null);
    setFinishMs(null);
    setIsNewBest(false);
    setElapsedMs(0);
    setGoFlashActive(false);
    setStunned(false);
    setFalseStarted(false);
    setWrongLetter(null);
    setRecentHitLetter(null);
    stunnedUntilRef.current = 0;

    statusRef.current = 'preparing';
    setStatus('preparing');
    setCountdownLabel('3');
    apiClient.trackFunnelEvent('warmup_start');
    onRaceStart?.();

    void soundEngine.ensureCountdownVoiceReady(1500).then(() => {
      if (countdownTokenRef.current !== token) return;

      const scheduled = soundEngine.scheduleCountdownAudio({
        stepCount: 3,
        profile: audioProfile,
        leadInSec: 0.12,
      });

      if (scheduled) {
        countdownScheduleRef.current = scheduled.schedule;
        fallbackGoAtPerfRef.current = null;
      } else {
        countdownScheduleRef.current = null;
        fallbackGoAtPerfRef.current = performance.now() + FALLBACK_COUNTDOWN_STEP_MS * 3;
      }

      lastCountdownLabelRef.current = '3';
      setCountdownLabel('3');
      statusRef.current = 'countdown';
      setStatus('countdown');
    });
  }, [audioProfile, clearAllTimers, onRaceStart]);

  useEffect(() => {
    if (status !== 'running' && status !== 'countdown') return;

    const beginRunningOnGo = (nowPerf: number) => {
      if (statusRef.current !== 'countdown') return;
      startRef.current = nowPerf;
      setElapsedMs(0);
      setCountdownLabel('GO!');
      setGoFlashActive(true);
      statusRef.current = 'running';
      setStatus('running');
      triggerHaptic('finish', hapticsEnabled);
      startBotRace(selectedBot.targetMs);
      const clearGoId = window.setTimeout(() => setGoFlashActive(false), 550);
      timersRef.current.push(clearGoId);
    };

    const tick = () => {
      const now = performance.now();

      if (statusRef.current === 'countdown') {
        const sched = countdownScheduleRef.current;
        const audioSec = soundEngine.getAudioClockSec();
        if (sched && audioSec !== null) {
          const frame = resolveCountdownFrameState(sched, audioSec);
          if (frame.isGo) {
            beginRunningOnGo(now);
          } else {
            const nextLabel = frame.started ? frame.label : '3';
            if (nextLabel !== lastCountdownLabelRef.current) {
              lastCountdownLabelRef.current = nextLabel;
              setCountdownLabel(nextLabel);
              triggerHaptic('hit', hapticsEnabled);
            }
          }
        } else if (fallbackGoAtPerfRef.current !== null) {
          const remainMs = fallbackGoAtPerfRef.current - now;
          if (remainMs <= 0) {
            beginRunningOnGo(now);
          } else {
            const step = Math.min(3, Math.max(1, Math.ceil(remainMs / FALLBACK_COUNTDOWN_STEP_MS)));
            const nextLabel = String(step);
            if (nextLabel !== lastCountdownLabelRef.current) {
              lastCountdownLabelRef.current = nextLabel;
              setCountdownLabel(nextLabel);
              triggerHaptic('hit', hapticsEnabled);
            }
          }
        }
      } else if (statusRef.current === 'running') {
        setElapsedMs(now - startRef.current);
      }

      if (stunnedUntilRef.current > 0 && now >= stunnedUntilRef.current) {
        stunnedUntilRef.current = 0;
        setStunned(false);
        setFalseStarted(false);
        setWrongLetter(null);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [hapticsEnabled, selectedBot.targetMs, startBotRace, status]);

  const handleLetterInput = useCallback(
    (letter: string, fromPointer = false) => {
      const now = performance.now();
      soundEngine.unlockFromGesture();

      // Any letter click/tap/press while idle or done automatically launches the 3-2-1-GO countdown!
      if (statusRef.current === 'idle') {
        startCountdownRace();
        return;
      }

      if (statusRef.current === 'done') {
        if (now - doneAtRef.current < DONE_REMATCH_GUARD_MS) return;
        startCountdownRace();
        return;
      }

      if (statusRef.current === 'preparing') {
        return;
      }

      const sched = countdownScheduleRef.current;
      const audioSec = soundEngine.getAudioClockSec();
      const goFrameElapsedMs = (() => {
        if (statusRef.current !== 'countdown') return null;
        if (sched && audioSec !== null) {
          const frame = resolveCountdownFrameState(sched, audioSec);
          return frame.isGo ? Math.max(0, frame.elapsedSinceGoMs) : null;
        }
        if (fallbackGoAtPerfRef.current !== null && now >= fallbackGoAtPerfRef.current) {
          return Math.max(0, now - fallbackGoAtPerfRef.current);
        }
        return null;
      })();

      // Jumping early during 3-2-1 countdown triggers real 0.30s false-start freeze (after brief trigger grace),
      // unless GO! has already arrived between animation frames.
      if (statusRef.current === 'countdown' && goFrameElapsedMs === null) {
        if (now - triggerAtRef.current < TRIGGER_GRACE_MS) return;
        stunnedUntilRef.current = now + FALSE_START_STUN_MS;
        setStunned(true);
        setFalseStarted(true);
        setWrongLetter(letter);
        setShakeKey((k) => k + 1);
        soundEngine.playStun(audioProfile);
        triggerHaptic('mistake', hapticsEnabled);
        return;
      }

      if (statusRef.current === 'countdown' && goFrameElapsedMs !== null) {
        startRef.current = Math.max(0, now - goFrameElapsedMs);
        setElapsedMs(goFrameElapsedMs);
        setCountdownLabel('GO!');
        setGoFlashActive(true);
        statusRef.current = 'running';
        setStatus('running');
        startBotRace(selectedBot.targetMs);
        const clearGoId = window.setTimeout(() => setGoFlashActive(false), 550);
        timersRef.current.push(clearGoId);
      }

      if (now < stunnedUntilRef.current) return;

      const curIdx = cursorRef.current;
      if (letter === ALPHABET[curIdx]) {
        const nextCombo = comboRef.current + 1;
        comboRef.current = nextCombo;
        setCombo(nextCombo);
        soundEngine.playKeyHit(curIdx, audioProfile, now, nextCombo);
        if (nextCombo > 0 && nextCombo % 5 === 0) {
          soundEngine.playComboTick(nextCombo, audioProfile);
        }
        if (fromPointer) triggerHaptic('hit', hapticsEnabled);
        const flashSeq = ++hitFlashSeqRef.current;
        setRecentHitLetter(letter);
        setHitKey((k) => k + 1);
        window.setTimeout(() => {
          if (hitFlashSeqRef.current === flashSeq) {
            setRecentHitLetter(null);
          }
        }, 220);
        const next = curIdx + 1;
        cursorRef.current = next;
        setCursor(next);
        if (next >= ALPHABET.length) {
          const total = now - startRef.current;
          clearAllTimers();
          statusRef.current = 'done';
          doneAtRef.current = now;
          setElapsedMs(total);
          setFinishMs(total);
          setWinner('player');
          setStatus('done');
          setGoFlashActive(false);
          const prevBest = bestWarmupMsRef.current;
          const achievedNewBest = prevBest === null || total < prevBest;
          if (achievedNewBest) {
            bestWarmupMsRef.current = total;
            setBestWarmupMs(total);
          }
          const playPbVoice = prevBest !== null && total < prevBest;
          setIsNewBest(playPbVoice);
          soundEngine.playFinish(audioProfile);
          apiClient.trackFunnelEvent('warmup_finish');
          triggerHaptic('finish', hapticsEnabled);
          void soundEngine.playResultAudioSequence({
            sting: playPbVoice ? 'pb' : 'win',
            voice: {
              isNewPb: playPbVoice,
              wonDuel: true,
              lossDeckKey: 'website_warmup',
            },
            gapMs: 220,
            resumeLobbyAfter: false,
          });
        }
      } else {
        stunnedUntilRef.current = now + MISTAKE_STUN_MS;
        comboRef.current = 0;
        setCombo(0);
        setStunned(true);
        setFalseStarted(false);
        setWrongLetter(letter);
        setShakeKey((k) => k + 1);
        soundEngine.playStun(audioProfile);
        triggerHaptic('mistake', hapticsEnabled);
      }
    },
    [audioProfile, clearAllTimers, hapticsEnabled, selectedBot.targetMs, startBotRace, startCountdownRace]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabled || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const letter = extractKeyboardEventLetter(e);
      if (!letter) return;
      e.preventDefault();
      handleLetterInput(letter, false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, handleLetterInput]);

  const currentTarget = ALPHABET[Math.min(cursor, ALPHABET.length - 1)] ?? 'A';

  return (
    <div className="glass-bezel w-full" data-testid="website-hero-warmup">
      <div className="glass-chamber dot-matrix space-y-3 p-3.5 sm:space-y-3.5 sm:p-5">
        {/* Top Warmup Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {HERO_ROBOTS.map((r, idx) => {
              const active = idx === botIdx;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setBotIdx(idx);
                    reset();
                  }}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold transition ${
                    active
                      ? 'border-accent bg-accent/15 text-accent'
                      : 'border-line bg-white/70 text-ink-2 hover:text-ink dark:bg-white/5'
                  }`}
                >
                  <Bot className="h-3 w-3" />
                  <span>{r.label}</span>
                  <span className="font-mono opacity-75">{r.badge}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={startCountdownRace}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700 transition hover:bg-emerald-500/20 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300"
              data-testid="website-warmup-countdown-btn"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>Start Race</span>
            </button>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs font-extrabold">
            {bestWarmupMs !== null && (
              <span className="hidden rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] text-amber-700 sm:inline dark:text-amber-300">
                PB {formatMs(bestWarmupMs)}
              </span>
            )}
            {combo >= 5 && status === 'running' && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-600 dark:text-amber-300">
                <Flame className="h-3 w-3" />
                {combo}x
              </span>
            )}
            <span className="subtile rounded-xl px-2.5 py-1 tabular-nums text-ink">
              {formatMs(finishMs ?? elapsedMs)}
            </span>
            {status !== 'idle' && (
              <button
                type="button"
                onClick={reset}
                className="btn btn-ghost btn-sm px-2"
                aria-label="Reset warmup"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Live Voiceover Caption Bar (Announcer / Hype / Roaster / Coach) */}
        {voiceCaption && captionsEnabled && (
          <div
            className="flex items-center gap-2 rounded-2xl border border-accent/35 bg-[var(--color-surface)]/95 px-3 py-1.5 text-xs font-bold text-ink shadow-xs"
            data-testid="website-voice-caption"
          >
            <MessageSquareQuote className="h-3.5 w-3.5 shrink-0 text-accent" />
            <div className="min-w-0 flex-1 truncate sm:whitespace-normal">
              {voiceCaption.characterName && (
                <span className="mr-1.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-accent">
                  {voiceCaption.characterName}:
                </span>
              )}
              <span>{voiceCaption.caption}</span>
            </div>
            <button
              type="button"
              onClick={() => soundEngine.stopActiveVoice()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-black/8 px-2 py-0.5 font-mono text-[10px] font-extrabold text-ink-2 transition hover:bg-danger/15 hover:text-danger dark:bg-white/10"
              aria-label="Skip voice line"
            >
              <SkipForward className="h-3 w-3" />
              Skip
            </button>
          </div>
        )}

        {/* Race Bars: You vs Bot */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="subtile flex items-center gap-2.5 rounded-xl px-3 py-2">
            <span className="font-mono text-xs font-extrabold text-accent">YOU</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-accent transition-all duration-75"
                style={{ width: `${(cursor / ALPHABET.length) * 100}%` }}
              />
            </div>
            <span className="font-mono text-xs font-extrabold text-ink">
              {cursor}/{ALPHABET.length}
            </span>
          </div>

          <div className="subtile flex items-center gap-2.5 rounded-xl px-3 py-2">
            <span className="font-mono text-xs font-extrabold text-danger">{selectedBot.label}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-danger transition-all duration-75"
                style={{ width: `${(botCursor / ALPHABET.length) * 100}%` }}
              />
            </div>
            <span className="font-mono text-xs font-extrabold text-ink">
              {botCursor}/{ALPHABET.length}
            </span>
          </div>
        </div>

        {/* Countdown, Prompt, or Result Strip */}
        {status === 'preparing' || status === 'countdown' ? (
          <div
            className="flex items-center justify-between rounded-2xl border border-amber-400/45 bg-amber-500/12 px-3.5 py-2"
            data-testid="website-warmup-countdown-banner"
          >
            <span className="text-xs font-extrabold text-amber-800 sm:text-sm dark:text-amber-200">
              {status === 'preparing'
                ? 'Get ready — syncing voice countdown...'
                : falseStarted
                  ? 'False start! Wait for GO! (0.30s freeze)'
                  : 'Wait for GO! Then type A → Z'}
            </span>
            <span
              className="inline-flex h-8 min-w-[2.75rem] items-center justify-center rounded-xl bg-amber-500 px-2.5 font-mono text-base font-extrabold text-white shadow-xs"
              data-testid="website-warmup-countdown-num"
            >
              {status === 'preparing' ? '…' : countdownLabel}
            </span>
          </div>
        ) : status === 'done' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent/30 bg-accent/10 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-ink sm:text-sm">
              <Trophy className={`h-4 w-4 ${winner === 'player' ? 'text-amber-500' : 'text-ink-3'}`} />
              {winner === 'player'
                ? `${isNewBest ? 'NEW PB! ' : ''}You beat ${selectedBot.label} in ${formatMs(finishMs ?? elapsedMs)}!`
                : `${selectedBot.label} edged you out — tap any key for a rematch!`}
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={startCountdownRace} className="btn btn-secondary btn-sm">
                Rematch
              </button>
              <button type="button" onClick={onEnterGame} className="btn btn-primary btn-sm">
                {winner === 'player' ? "Lock Time on Today's Board" : 'Play Full Game'}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between px-1 text-xs font-bold text-ink-2">
            <span>
              {status === 'idle'
                ? 'Tap or press any letter to start the 3-2-1 countdown!'
                : goFlashActive
                  ? 'GO! Type A → Z as fast as you can!'
                  : `Next key: ${currentTarget}`}
            </span>
            <span
              className={`font-mono text-lg font-extrabold ${
                goFlashActive ? 'text-win' : 'text-accent'
              }`}
            >
              {goFlashActive ? 'GO!' : currentTarget}
            </span>
          </div>
        )}

        {/* Responsive Interactive Keyboard (PhoneQwertyKeyboard on mobile, MechanicalKeyboard3D on desktop) */}
        <KeyRibbon
          sequence={ALPHABET}
          cursor={status === 'done' ? 0 : cursor}
          rivalCursor={status === 'running' ? botCursor : undefined}
          stunned={stunned}
          falseStarted={falseStarted}
          wrongLetter={wrongLetter}
          recentHitLetter={recentHitLetter}
          hitKey={hitKey}
          shakeKey={shakeKey}
          phase="racing"
          showKeyGuide
          hideRunProgress
          onLetterPress={(ch) => handleLetterInput(ch, true)}
        />
      </div>
    </div>
  );
}
