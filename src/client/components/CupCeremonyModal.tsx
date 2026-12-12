import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, Award, Check, Crown, Home, Medal, MessageSquare, SkipForward, Trophy } from 'lucide-react';
import { showToast } from '../utils/toast';
import { formatLocalTimeWithZone, getNextUtcResetMs } from '../../shared/calendar';
import type { CupCeremonyOutcome } from '../../shared/cup';
import type { AudioProfile, PlayerProfile } from '../../shared/types';
import { apiClient } from '../engine/apiClient';
import { copyTextToClipboard } from '../engine/shareCard';
import { soundEngine } from '../engine/soundEngine';
import { formatMs } from '../engine/typingEngine';
import { AvatarCircle } from './AvatarBadge';
import { ResultImageActions } from './ResultImageActions';

type CupCeremonyModalProps = {
  open: boolean;
  dayKey: string;
  outcome: CupCeremonyOutcome | null;
  profile: PlayerProfile | null;
  audioProfile: AudioProfile;
  theme?: 'light' | 'dark' | undefined;
  postNumber?: number | undefined;
  todayPostUrl?: string | null | undefined;
  onClose: () => void;
  onHome?: (() => void) | undefined;
};

const CONFETTI_COLORS = ['#F59E0B', '#6366F1', '#10B981', '#EC4899', '#38BDF8', '#F97316'];

export function CupCeremonyModal({
  open,
  dayKey,
  outcome,
  profile,
  audioProfile,
  theme = 'dark',
  postNumber = 1,
  todayPostUrl,
  onClose,
  onHome,
}: CupCeremonyModalProps) {
  const [sharing, setSharing] = useState(false);
  const [sharedDone, setSharedDone] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);
  const [fallbackText, setFallbackText] = useState<string | null>(null);
  const playedRef = useRef(false);

  useEffect(() => {
    if (!open || !outcome || !profile || playedRef.current) return;
    playedRef.current = true;
    soundEngine.setLobbyMusicWanted(false, 150);

    if (outcome.kind === 'winner') {
      soundEngine.playCrowdCheer(audioProfile);
      void soundEngine.playVoiceLine('cup_ceremony_winner', {
        captionOverride: `${profile.username}, you won today's Daily Cup! The trophy is yours!`,
        skippable: true,
      });
    } else {
      const medalLine =
        outcome.kind === 'runner-up'
          ? `So close, ${profile.username}! Silver medal in the Grand Final — run it back tomorrow!`
          : outcome.kind === 'third'
            ? `Podium finish! Bronze medal in the Semifinals — tomorrow's Cup is yours to take.`
            : `Tough break in ${outcome.stageLabel}, ${profile.username}! Come back tomorrow for a fresh Cup.`;
      void soundEngine.playVoiceLine('cup_ceremony_close', {
        captionOverride: medalLine,
        skippable: true,
        lossDeckContextKey: `cup-ceremony:${dayKey}`,
      });
    }

    return () => {
      soundEngine.stopActiveVoice();
      soundEngine.setLobbyMusicWanted(true, 400);
    };
  }, [audioProfile, dayKey, open, outcome, profile]);

  if (!open || !outcome || !profile) return null;

  const isWinner = outcome.kind === 'winner';
  const nextCupLocal = formatLocalTimeWithZone(getNextUtcResetMs());

  const handleShareWin = async (_e: MouseEvent<HTMLButtonElement>) => {
    setSharing(true);
    try {
      const res = await apiClient.shareResult({
        challengeKind: 'cup-daily',
        dayKey,
        challengeName: 'Daily Cup Champion',
        rank: 1,
        timeMs: outcome.finalTimeMs ?? null,
      });
      setFallbackText(res.commentText);
      await copyTextToClipboard(res.commentText).catch(() => undefined);
      setSharedDone(true);
      showToast('Copied Cup result summary to clipboard!');
    } catch {
      const fallback = `🏆 Won today's AtoZ Daily Cup (${dayKey})!`;
      setFallbackText(fallback);
      await copyTextToClipboard(fallback).catch(() => undefined);
      showToast('Copied Cup result summary to clipboard!');
    } finally {
      setSharing(false);
    }
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/75 p-3 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={isWinner ? 'Daily Cup Champion Ceremony' : 'Daily Cup Ceremony'}
      data-testid="cup-ceremony-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Winner Confetti */}
      {isWinner && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {Array.from({ length: 24 }).map((_, idx) => (
            <motion.span
              key={idx}
              initial={{ y: -40, x: `${(idx * 4.3) % 100}vw`, rotate: 0, opacity: 1 }}
              animate={{
                y: '105vh',
                rotate: idx % 2 === 0 ? 360 : -360,
                opacity: [1, 1, 0.2],
              }}
              transition={{
                duration: 2.8 + (idx % 5) * 0.45,
                repeat: Infinity,
                delay: (idx % 6) * 0.2,
                ease: 'linear',
              }}
              style={{ backgroundColor: CONFETTI_COLORS[idx % CONFETTI_COLORS.length] }}
              className="absolute top-0 h-2.5 w-2 rounded-xs"
            />
          ))}
        </div>
      )}

      <div className="glass-bezel relative z-10 max-h-[92dvh] w-full max-w-md overflow-y-auto overflow-x-hidden">
        <div className="glass-chamber dot-matrix space-y-4 p-5 text-center sm:p-6">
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
                onClick={onHome ?? onClose}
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
              className="btn btn-ghost btn-sm px-2 text-xs text-ink-3"
              data-testid="cup-ceremony-skip"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Skip
            </button>
          </div>
          <div className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-amber-500">
            {isWinner ? '🏆 Daily Cup Champion' : 'Daily Cup Ceremony'}
          </div>

          {/* Animated Trophy / Medal Drop */}
          <motion.div
            initial={{ y: -70, scale: 0.7, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 220, damping: 16 }}
            className="mx-auto flex h-24 w-24 items-center justify-center rounded-3xl border border-amber-400/45 bg-amber-500/15 shadow-lg"
          >
            {isWinner ? (
              <Trophy className="h-12 w-12 text-amber-400 drop-shadow" />
            ) : outcome.kind === 'runner-up' ? (
              <Medal className="h-12 w-12 text-slate-300 drop-shadow" />
            ) : outcome.kind === 'third' ? (
              <Award className="h-12 w-12 text-amber-600 drop-shadow" />
            ) : (
              <Crown className="h-10 w-10 text-accent" />
            )}
          </motion.div>

          {/* Podium Avatar & Headline */}
          <div className="space-y-2">
            <div className="flex items-center justify-center gap-2">
              <AvatarCircle
                username={profile.username}
                avatarUrl={profile.avatarUrl}
                size="md"
              />
              <span className="text-lg font-extrabold text-ink">{profile.username}</span>
            </div>

            <h2 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
              {isWinner
                ? "You won today's Daily Cup!"
                : outcome.kind === 'runner-up'
                  ? 'Silver Medal · #2 Finish!'
                  : outcome.kind === 'third'
                    ? 'Bronze Medal · Top 3 Podium!'
                    : `Knocked out in ${outcome.stageLabel}`}
            </h2>

            {isWinner && outcome.finalTimeMs && (
              <p className="font-mono text-xs font-bold text-amber-500">
                Final best split: {formatMs(outcome.finalTimeMs)} · Added to your Trophy Cabinet
              </p>
            )}

            {!isWinner && (
              <p className="text-xs font-semibold text-ink-2">
                {outcome.kind === 'eliminated'
                  ? outcome.opponentName
                    ? `Knocked out by ${outcome.opponentName}. `
                    : 'Eliminated today. '
                  : outcome.opponentName
                    ? `So close against ${outcome.opponentName}. `
                    : 'So close today. '}
                Come back tomorrow — next Cup starts at <strong>{nextCupLocal}</strong>.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2 pt-1">
            {isWinner && (
              <button
                type="button"
                disabled={sharing || sharedDone}
                onClick={(e) => void handleShareWin(e)}
                className="btn btn-primary w-full"
                data-testid="cup-ceremony-share-btn"
              >
                {sharedDone ? (
                  <>
                    <Check className="h-4 w-4" />
                    Trophy Shared ✓
                  </>
                ) : (
                  <>
                    <MessageSquare className="h-4 w-4" />
                    {sharing ? 'Sharing...' : 'Share Trophy Result'}
                  </>
                )}
              </button>
            )}

            <button type="button" onClick={onClose} className="btn btn-secondary w-full">
              {isWinner ? (
                <Trophy className="h-4 w-4 text-amber-500" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {isWinner ? 'Claim Trophy & Continue' : 'Continue'}
            </button>
          </div>

          <div className="border-t border-line pt-3 text-left">
            <ResultImageActions
              compact
              spec={{
                resultKey: `cup-ceremony:${dayKey}:${profile.userId}:${outcome.kind}`,
                badge: isWinner ? '🏆 Daily Cup Champion' : outcome.stageLabel,
                headline: isWinner
                  ? outcome.finalTimeMs
                    ? formatMs(outcome.finalTimeMs)
                    : 'CHAMPION'
                  : outcome.kind === 'runner-up'
                    ? '#2 · Silver'
                    : outcome.kind === 'third'
                      ? '#3 · Bronze'
                      : outcome.stageLabel,
                subheadline: isWinner
                  ? `${profile.username} won the Daily Cup!`
                  : `${profile.username} · Daily Cup`,
                stats: [
                  { label: 'Placement', value: outcome.kind.toUpperCase() },
                  ...(outcome.finalTimeMs
                    ? [{ label: 'Best Split', value: formatMs(outcome.finalTimeMs) }]
                    : []),
                ],
                footerNote: `Day Cup · ${dayKey}`,
                shareText: isWinner
                  ? `🏆 Won today's AtoZ Daily Cup (${dayKey})!`
                  : `Finished ${outcome.stageLabel} in today's AtoZ Daily Cup (${dayKey})!`,
                postUrl: todayPostUrl,
                richCardParams: {
                  variant: 'cup',
                  username: profile.username,
                  avatarUrl: profile.avatarUrl,
                  countryCode: profile.countryCode,
                  challengeName: isWinner ? 'Daily Cup Champion' : outcome.stageLabel,
                  timeMs: outcome.finalTimeMs ?? null,
                  streak: profile.streak,
                  cupWinsCount: isWinner ? (profile.cupWins ?? 0) + 1 : profile.cupWins,
                  postNumber,
                  theme,
                },
              }}
            />
          </div>

          {fallbackText && (
            <div className="subtile rounded-xl p-2.5 text-left text-xs">
              <div className="font-bold text-accent">
                Copied result summary — ready to paste &amp; share anywhere!
              </div>
              <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[11px] text-ink">
                {fallbackText}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
