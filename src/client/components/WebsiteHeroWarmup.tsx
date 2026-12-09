import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, Flame, RotateCcw, Trophy } from 'lucide-react';
import { BOT_PRESETS, generatePresetBotSchedule } from '../../shared/bots';
import { ALPHABET } from '../../shared/sequences';
import type { AudioProfile, BotPreset } from '../../shared/types';
import { soundEngine } from '../engine/soundEngine';
import { extractLetter, formatMs, MISTAKE_STUN_MS } from '../engine/typingEngine';
import { triggerHaptic } from '../utils/haptics';
import { KeyRibbon } from './KeyRibbon';

interface WebsiteHeroWarmupProps {
  disabled: boolean;
  audioProfile: AudioProfile;
  hapticsEnabled: boolean;
  onEnterGame: () => void;
  onActiveChange?: (isTyping: boolean) => void;
  onRaceStart?: () => void;
}

const HERO_ROBOTS: Array<{ id: string; label: string; badge: string; preset: BotPreset }> = [
  { id: 'rookie', label: 'Rookie Bot', badge: '6.3s', preset: BOT_PRESETS[1]! },
  { id: 'pro', label: 'Pro Bot', badge: '4.5s', preset: BOT_PRESETS[3]! },
  { id: 'titan', label: 'Titan Bot', badge: '3.3s', preset: BOT_PRESETS[6]! },
];

export function WebsiteHeroWarmup({
  disabled,
  audioProfile,
  hapticsEnabled,
  onEnterGame,
  onActiveChange,
  onRaceStart,
}: WebsiteHeroWarmupProps) {
  const [botIdx, setBotIdx] = useState(0);
  const selectedBot = HERO_ROBOTS[botIdx] ?? HERO_ROBOTS[0]!;

  const [cursor, setCursor] = useState(0);
  const [botCursor, setBotCursor] = useState(0);
  const [combo, setCombo] = useState(0);
  const [status, setStatus] = useState<'idle' | 'running' | 'done'>('idle');
  const [winner, setWinner] = useState<'player' | 'bot' | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [finishMs, setFinishMs] = useState<number | null>(null);
  const [stunned, setStunned] = useState(false);
  const [wrongLetter, setWrongLetter] = useState<string | null>(null);
  const [recentHitLetter, setRecentHitLetter] = useState<string | null>(null);
  const [hitKey, setHitKey] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);

  const startRef = useRef(0);
  const stunnedUntilRef = useRef(0);
  const doneAtRef = useRef(0);
  const statusRef = useRef<'idle' | 'running' | 'done'>('idle');
  const cursorRef = useRef(0);
  const comboRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const botTimersRef = useRef<number[]>([]);

  useEffect(() => {
    onActiveChange?.(status === 'running');
  }, [status, onActiveChange]);

  const clearAllTimers = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    botTimersRef.current.forEach((id) => window.clearTimeout(id));
    botTimersRef.current = [];
  }, []);

  useEffect(() => clearAllTimers, [clearAllTimers]);

  const reset = useCallback(() => {
    clearAllTimers();
    setCursor(0);
    cursorRef.current = 0;
    setBotCursor(0);
    setCombo(0);
    comboRef.current = 0;
    setStatus('idle');
    statusRef.current = 'idle';
    setWinner(null);
    setElapsedMs(0);
    setFinishMs(null);
    setStunned(false);
    setWrongLetter(null);
    setRecentHitLetter(null);
    stunnedUntilRef.current = 0;
  }, [clearAllTimers]);

  const startBotRace = useCallback(
    (botPreset: BotPreset) => {
      const schedule = generatePresetBotSchedule(botPreset, 'classic', ALPHABET.length, `hero:${Date.now()}`);
      schedule.events.forEach((ev) => {
        const id = window.setTimeout(() => {
          if (statusRef.current !== 'running') return;
          if (ev.type === 'stun') return;
          setBotCursor(ev.index);
          if (ev.index >= ALPHABET.length && statusRef.current === 'running') {
            const total = performance.now() - startRef.current;
            clearAllTimers();
            statusRef.current = 'done';
            doneAtRef.current = performance.now();
            setStatus('done');
            setWinner('bot');
            setElapsedMs(total);
            setFinishMs(total);
            soundEngine.playFinish(audioProfile);
          }
        }, ev.atMs);
        botTimersRef.current.push(id);
      });
    },
    [audioProfile, clearAllTimers]
  );

  useEffect(() => {
    if (status !== 'running') return;
    const tick = () => {
      const now = performance.now();
      setElapsedMs(now - startRef.current);
      if (stunnedUntilRef.current > 0 && now >= stunnedUntilRef.current) {
        stunnedUntilRef.current = 0;
        setStunned(false);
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
  }, [status]);

  const handleLetterInput = useCallback(
    (letter: string, fromPointer = false) => {
      const now = performance.now();
      soundEngine.unlockFromGesture();

      if (statusRef.current !== 'running') {
        if (letter === 'A') {
          if (statusRef.current === 'done' && now - doneAtRef.current < 360) return;
          clearAllTimers();
          startRef.current = now;
          stunnedUntilRef.current = 0;
          setStunned(false);
          setWrongLetter(null);
          setWinner(null);
          setFinishMs(null);
          setBotCursor(0);
          setCursor(1);
          cursorRef.current = 1;
          setCombo(1);
          comboRef.current = 1;
          setRecentHitLetter('A');
          setHitKey((k) => k + 1);
          setElapsedMs(0);
          statusRef.current = 'running';
          setStatus('running');
          soundEngine.playKeyHit(0, audioProfile, now, 1);
          if (fromPointer) triggerHaptic('hit', hapticsEnabled);
          onRaceStart?.();
          startBotRace(selectedBot.preset);
        } else if (fromPointer) {
          soundEngine.playStun(audioProfile);
          setWrongLetter(letter);
          setShakeKey((k) => k + 1);
          triggerHaptic('mistake', hapticsEnabled);
          const clearId = window.setTimeout(() => {
            if (statusRef.current !== 'running') setWrongLetter(null);
          }, 260);
          botTimersRef.current.push(clearId);
        }
        return;
      }

      if (now < stunnedUntilRef.current) return;

      const curIdx = cursorRef.current;
      if (letter === ALPHABET[curIdx]) {
        const nextCombo = comboRef.current + 1;
        comboRef.current = nextCombo;
        setCombo(nextCombo);
        soundEngine.playKeyHit(curIdx, audioProfile, now, nextCombo);
        if (fromPointer) triggerHaptic('hit', hapticsEnabled);
        setRecentHitLetter(letter);
        setHitKey((k) => k + 1);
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
          soundEngine.playFinish(audioProfile);
          triggerHaptic('finish', hapticsEnabled);
        }
      } else {
        stunnedUntilRef.current = now + MISTAKE_STUN_MS;
        comboRef.current = 0;
        setCombo(0);
        setStunned(true);
        setWrongLetter(letter);
        setShakeKey((k) => k + 1);
        soundEngine.playStun(audioProfile);
        triggerHaptic('mistake', hapticsEnabled);
      }
    },
    [audioProfile, clearAllTimers, hapticsEnabled, onRaceStart, selectedBot.preset, startBotRace]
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
      const letter = extractLetter(e.key);
      if (!letter) return;
      if (statusRef.current === 'running' || letter === 'A') {
        e.preventDefault();
        handleLetterInput(letter, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, handleLetterInput]);

  const currentTarget = ALPHABET[Math.min(cursor, ALPHABET.length - 1)] ?? 'A';

  return (
    <div className="glass-bezel w-full" data-testid="website-hero-warmup">
      <div className="glass-chamber dot-matrix space-y-3.5 p-3.5 sm:space-y-4 sm:p-5">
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
          </div>

          <div className="flex items-center gap-2 font-mono text-xs font-extrabold">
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

        {/* Prompt or Result Strip */}
        {status === 'done' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent/30 bg-accent/10 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-ink sm:text-sm">
              <Trophy className={`h-4 w-4 ${winner === 'player' ? 'text-amber-500' : 'text-ink-3'}`} />
              {winner === 'player'
                ? `You beat ${selectedBot.label} in ${formatMs(finishMs ?? elapsedMs)}!`
                : `${selectedBot.label} edged you out — press A to rematch!`}
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={reset} className="btn btn-secondary btn-sm">
                Rematch
              </button>
              <button type="button" onClick={onEnterGame} className="btn btn-primary btn-sm">
                Play Real Match
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between px-1 text-xs font-bold text-ink-2">
            <span>
              {status === 'idle'
                ? 'Try it right now: tap or type A to race the bot!'
                : `Next key: ${currentTarget}`}
            </span>
            <span className="font-mono text-lg font-extrabold text-accent">{currentTarget}</span>
          </div>
        )}

        {/* Responsive Interactive Keyboard (PhoneQwertyKeyboard on mobile, MechanicalKeyboard3D on desktop) */}
        <KeyRibbon
          sequence={ALPHABET}
          cursor={status === 'done' ? 0 : cursor}
          rivalCursor={status === 'running' ? botCursor : undefined}
          stunned={stunned}
          falseStarted={false}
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
