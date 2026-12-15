import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronUp,
  Headphones,
  Keyboard,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import type { DailyMetadata, TwistSpec } from '../../shared/types';
import { soundEngine } from '../engine/soundEngine';

const OVERVIEW_AUDIO_SRC = '/audio/voice/how-to-play-overview.mp3';
let cachedOverviewBlobUrl: string | null = null;
let overviewBlobPromise: Promise<string> | null = null;

async function getOverviewAudioUrl(): Promise<string> {
  if (cachedOverviewBlobUrl) return cachedOverviewBlobUrl;
  if (!overviewBlobPromise) {
    overviewBlobPromise = fetch(OVERVIEW_AUDIO_SRC)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then((blob) => {
        cachedOverviewBlobUrl = URL.createObjectURL(blob);
        return cachedOverviewBlobUrl;
      })
      .catch(() => {
        overviewBlobPromise = null;
        return OVERVIEW_AUDIO_SRC;
      });
  }
  return overviewBlobPromise;
}
const OVERVIEW_TRANSCRIPT =
  "Welcome to AtoZ 1v1! Here is how to play in twenty seconds. When the countdown hits GO, race through the alphabet from A to Z as fast as you can — using your physical keyboard on desktop, or tapping the on-screen keys on your phone or tablet. Watch out for wrong keys: every mistake freezes you for a quarter second, and Mirror or Blackout rounds use on-screen keys only. Play Today's Daily Solo and 1v1, battle Boss Twists and Gremlin Troll pranks, enter the 24-hour Daily Cup, or challenge friends live with a room link. Ready? Jump in and set your fastest time!";

function formatAudioSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

type HowToPlayModalProps = {
  open: boolean;
  onClose: () => void;
  daily?: DailyMetadata | undefined;
  twist?: TwistSpec | undefined;
};

export function HowToPlayModal({ open, onClose, daily, twist }: HowToPlayModalProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(41);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);

  const stopOverviewAudio = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTime(0);
    soundEngine.setExternalVoiceDucking(false);
  }, []);

  // Only bind Escape and clean up when `open` changes — NEVER on parent re-renders!
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopOverviewAudio();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const el = audioRef.current;
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (el) {
        el.pause();
        el.currentTime = 0;
      }
      soundEngine.setExternalVoiceDucking(false);
    };
  }, [open, stopOverviewAudio]);

  // Warm the in-memory Blob URL as soon as the modal opens (still lazy — never loaded at app startup!)
  // so tapping Listen calls el.play() synchronously inside the iOS Safari / Android touch gesture.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void getOverviewAudioUrl().then((url) => {
      if (cancelled) return;
      const el = audioRef.current;
      if (el && !el.src && el.paused) {
        el.src = url;
        el.dataset.blobLoaded = '1';
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const ensureAudioReadySyncOrFallback = useCallback((el: HTMLAudioElement): void => {
    if (el.dataset.blobLoaded === '1' && el.src) return;
    if (cachedOverviewBlobUrl) {
      el.src = cachedOverviewBlobUrl;
      el.dataset.blobLoaded = '1';
      return;
    }
    if (!el.src) {
      el.src = OVERVIEW_AUDIO_SRC;
    }
  }, []);

  const handleTogglePlay = useCallback(async () => {
    const el = audioRef.current;
    if (!el) return;
    setAudioError(null);
    soundEngine.unlockFromGesture();

    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
      soundEngine.setExternalVoiceDucking(false);
      return;
    }

    const mix = soundEngine.getMix();
    el.volume = mix.masterMuted ? 0 : Math.max(0.15, Math.min(1, mix.voiceVolume));
    soundEngine.stopActiveVoice();
    soundEngine.setExternalVoiceDucking(true);
    ensureAudioReadySyncOrFallback(el);
    try {
      setLoadingAudio(true);
      await el.play();
      setIsPlaying(true);
    } catch {
      soundEngine.setExternalVoiceDucking(false);
      setIsPlaying(false);
      setAudioError('Audio could not start — check your device sound or read the guide below.');
    } finally {
      setLoadingAudio(false);
    }
  }, [ensureAudioReadySyncOrFallback, isPlaying]);

  const handleReplay = useCallback(async () => {
    const el = audioRef.current;
    if (!el) return;
    setAudioError(null);
    soundEngine.unlockFromGesture();
    const mix = soundEngine.getMix();
    el.volume = mix.masterMuted ? 0 : Math.max(0.15, Math.min(1, mix.voiceVolume));
    soundEngine.stopActiveVoice();
    soundEngine.setExternalVoiceDucking(true);
    ensureAudioReadySyncOrFallback(el);
    try {
      setLoadingAudio(true);
      el.currentTime = 0;
      setCurrentTime(0);
      await el.play();
      setIsPlaying(true);
    } catch {
      soundEngine.setExternalVoiceDucking(false);
      setIsPlaying(false);
      setAudioError('Audio could not start — check your device sound or read the guide below.');
    } finally {
      setLoadingAudio(false);
    }
  }, [ensureAudioReadySyncOrFallback]);

  const handleSeek = useCallback((nextSec: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(nextSec)) return;
    el.currentTime = Math.max(0, Math.min(duration || 41, nextSec));
    setCurrentTime(el.currentTime);
  }, [duration]);

  const handleClose = useCallback(() => {
    stopOverviewAudio();
    onClose();
  }, [onClose, stopOverviewAudio]);

  if (!open) return null;

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const modalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="How to Play"
      data-testid="how-to-play-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="glass-bezel max-h-[88dvh] w-full max-w-2xl overflow-y-auto overflow-x-hidden">
        <div className="glass-chamber space-y-4 p-4 sm:p-6">
          <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
            <div className="flex items-center gap-2.5">
              <span className="subtile flex h-9 w-9 items-center justify-center rounded-xl text-accent">
                <Keyboard className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-extrabold text-ink">How to Play AtoZ 1v1</h2>
                <p className="text-xs font-medium text-ink-2">
                  Play on phone, tablet, or desktop — speed, precision, and daily rules.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="btn btn-ghost btn-sm px-2"
              aria-label="Close How to Play"
              data-testid="how-to-play-close-btn"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Interactive Audio Overview Player */}
          <div
            className="rounded-2xl border border-accent/30 bg-gradient-to-br from-accent/10 via-accent/5 to-transparent p-3.5 sm:p-4"
            data-testid="how-to-play-audio-overview"
          >
            <audio
              ref={audioRef}
              preload="none"
              playsInline
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) setDuration(dur);
              }}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onEnded={() => {
                setIsPlaying(false);
                setCurrentTime(0);
                soundEngine.setExternalVoiceDucking(false);
              }}
              onPause={(e) => {
                if (!e.currentTarget.ended) {
                  setIsPlaying(false);
                  soundEngine.setExternalVoiceDucking(false);
                }
              }}
              onError={() => {
                setIsPlaying(false);
                soundEngine.setExternalVoiceDucking(false);
                setAudioError('Audio overview unavailable offline — read the quick guide below.');
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink shadow-sm">
                  <Headphones className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-ink">Audio Overview</span>
                    <span className="rounded-full bg-accent/15 px-2 py-0.5 font-mono text-[10px] font-bold text-accent">
                      🎙️ Co-Host
                    </span>
                  </div>
                  <p className="text-[11px] font-medium text-ink-2">
                    Listen to a quick voice walkthrough of all controls &amp; modes
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={loadingAudio}
                  onClick={() => void handleTogglePlay()}
                  className="btn btn-primary btn-sm gap-1.5 px-3"
                  data-testid="how-to-play-audio-toggle"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>
                    {loadingAudio ? 'Loading...' : isPlaying ? 'Pause' : currentTime > 0 ? 'Resume' : 'Listen'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleReplay()}
                  className="btn btn-ghost btn-sm px-2"
                  aria-label="Replay audio overview"
                  title="Replay"
                  data-testid="how-to-play-audio-replay"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Scrubber & Time */}
            <div className="mt-3 flex items-center gap-2.5">
              <span className="w-8 shrink-0 font-mono text-[10px] font-bold text-ink-2">
                {formatAudioSec(currentTime)}
              </span>
              <div className="relative flex flex-1 items-center">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, Math.ceil(duration))}
                  step={0.5}
                  value={currentTime}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  aria-label="Seek audio overview"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>
              <span className="w-8 shrink-0 text-right font-mono text-[10px] font-bold text-ink-3">
                {formatAudioSec(duration)}
              </span>
            </div>

            {audioError && (
              <p className="mt-2 text-[11px] font-semibold text-danger">{audioError}</p>
            )}

            <button
              type="button"
              onClick={() => setShowTranscript((v) => !v)}
              className="mt-2 inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-accent hover:underline"
              data-testid="how-to-play-transcript-toggle"
            >
              {showTranscript ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  Hide voice script
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  Read voice script
                </>
              )}
            </button>

            {showTranscript && (
              <p
                className="mt-2 rounded-xl bg-white/70 p-2.5 text-xs leading-relaxed text-ink-2 dark:bg-black/25"
                data-testid="how-to-play-transcript-text"
              >
                {OVERVIEW_TRANSCRIPT}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="subtile space-y-1.5 rounded-2xl p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-accent">
                <Keyboard className="h-3.5 w-3.5" />
                Core Race &amp; Controls
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-ink-2">
                <li>
                  Type the target letter sequence (<strong className="text-ink">A → Z</strong> or daily rule) on your physical keyboard or tap the on-screen QWERTY keyboard.
                </li>
                <li>
                  <strong className="text-ink">Mirror &amp; layout-board modes:</strong> On-screen keys only — tap or click the keys on screen (physical keyboard disabled).
                </li>
                <li>
                  Press <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">Enter</kbd> or <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">Space</kbd> (or tap Start) to begin the countdown once you enter an arena.
                </li>
                <li>
                  Navigate menus with <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">Tab</kbd>, switch boards with arrow keys, and press <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">Esc</kbd> to close dialogs.
                </li>
              </ul>
            </div>

            <div className="subtile space-y-1.5 rounded-2xl p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-amber-500">
                <ShieldCheck className="h-3.5 w-3.5" />
                Fair Play &amp; Timing
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-ink-2">
                <li>
                  Wait for <strong className="text-ink">GO!</strong> — keys pressed during 3-2-1 show &quot;Too early!&quot; and never count against your accuracy.
                </li>
                <li>
                  Wrong keys lock input for <strong className="text-ink">250ms</strong> (or add <strong className="text-ink">+0.5s</strong> on Typo Tax days).
                </li>
                <li>
                  Held-down key repeats and pasted text are ignored; next-key highlights are disabled on scored runs.
                </li>
              </ul>
            </div>

            <div className="subtile space-y-1.5 rounded-2xl p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-win">
                <Swords className="h-3.5 w-3.5" />
                Competitive &amp; Solo Modes
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-ink-2">
                <li>
                  <strong className="text-ink">Today&apos;s Daily &amp; Solo Sprint:</strong> Compete against global times and your own ghost PB.
                </li>
                <li>
                  <strong className="text-ink">1v1 &amp; Ranked:</strong> Live duels automatically pair a balanced Smart Bot after 10s if no online player joins.
                </li>
                <li>
                  <strong className="text-ink">Bot Dojo:</strong> Warm up against 7 tiered bots and optionally enable Practice Key Guide in Settings.
                </li>
              </ul>
            </div>

            <div className="subtile space-y-1.5 rounded-2xl p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-purple-500">
                <Sparkles className="h-3.5 w-3.5" />
                Specials &amp; Daily Cup
              </div>
              <ul className="space-y-1 text-xs leading-relaxed text-ink-2">
                <li>
                  <strong className="text-ink">Daily Twist &amp; Troll:</strong> Face rotating Boss modifiers (First Half Blitz, Reverse, Double Vowels, Mirror) or outrun The Gremlin&apos;s pranks.
                </li>
                <li>
                  <strong className="text-ink">Daily Cup:</strong> Daily tournament bracket with Bo3 groups and Bo5 Grand Final.
                </li>
                <li>
                  <strong className="text-ink">Player Name:</strong> Click or tap the pencil next to your name in the sidebar or Settings anytime.
                </li>
              </ul>
            </div>
          </div>

          {daily && twist && (
            <div
              className="subtile rounded-2xl border border-accent/25 px-3.5 py-2.5 text-xs"
              data-testid="how-to-play-today-picks"
            >
              <div className="font-mono text-[10px] font-extrabold uppercase tracking-wider text-accent">
                Today&apos;s Active Rules ({daily.formattedDate})
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-ink-2">
                <span>
                  <strong className="text-ink">Solo:</strong> {daily.solo.name}
                </span>
                <span>
                  <strong className="text-ink">1v1:</strong> {daily.duel.name}
                </span>
                <span>
                  <strong className="text-ink">Twist:</strong> {twist.name}
                </span>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-3">
              <Trophy className="h-3.5 w-3.5 text-amber-500" />
              Playable on phone, tablet &amp; desktop
            </span>
            <button
              type="button"
              onClick={handleClose}
              className="btn btn-primary"
              data-testid="how-to-play-got-it-btn"
            >
              Got It
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
