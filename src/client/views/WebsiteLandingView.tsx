import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useMotionValueEvent, useScroll, useSpring, useTransform } from 'framer-motion';
import {
  ArrowRight,
  Bot,
  CalendarDays,
  ChevronDown,
  Flame,
  Globe2,
  Link2,
  Moon,
  Palette,
  Sparkles,
  Sun,
  Swords,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { TIERS } from '../../shared/elo';
import type { AudioProfile, ThemeMode } from '../../shared/types';
import type { ActiveVoiceCaption } from '../engine/soundEngine';
import type { ShellNavTab } from './HomeView';
import { LiveDuelPreview } from '../components/LiveDuelPreview';
import { Logo } from '../components/Logo';
import { TierBadge } from '../components/TierBadge';
import { TiltGlassCard } from '../components/TiltGlassCard';
import { WebsiteHeroWarmup } from '../components/WebsiteHeroWarmup';

export type WebsiteLaunchTarget = {
  tab?: ShellNavTab | undefined;
  action?: 'friend' | 'sprint' | 'ranked' | 'dojo' | undefined;
};

type WebsiteLandingViewProps = {
  theme: ThemeMode;
  audioProfile: AudioProfile;
  hapticsEnabled: boolean;
  soundMuted: boolean;
  captionsEnabled: boolean;
  voiceCaption: ActiveVoiceCaption | null;
  onToggleSound: () => void;
  onToggleTheme: () => void;
  onEnterApp: (target?: WebsiteLaunchTarget) => void;
};

const REVEAL = {
  initial: { opacity: 0, y: 20 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, amount: 0.15 },
  transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] as const },
};

const WEBSITE_FAQS: Array<{ q: string; a: string }> = [
  {
    q: 'How do you play AtoZ 1v1?',
    a: 'Type or tap the alphabet from A to Z as fast as possible. Every wrong letter triggers a brief 0.25s freeze, so clean rhythm beats frantic mashing. Play solo sprints, daily modifiers, Boss Twists, Gremlin Troll pranks, or live 1v1 duels.',
  },
  {
    q: 'Does AtoZ 1v1 work on phones as well as desktop keyboards?',
    a: 'Yes! On desktop you race on a tactile 3D mechanical keyboard layout using your physical keys; on phones and tablets you get a custom zero-lag on-screen QWERTY keyboard tuned for thumb speed and zero zoom.',
  },
  {
    q: 'How do I challenge a friend directly?',
    a: 'After any run, tap "Challenge Friend to Beat My Time" to copy a live split-for-split ghost link, or open Friend Duel to generate a 5-letter room code for an instant live Best-of-3 match.',
  },
  {
    q: 'How does the Daily Cup and Weekly Speed League work?',
    a: 'Every day at 00:00 UTC (5:30 AM IST), a fresh Async Ghost Daily Cup opens for 24 hours. Join anytime, seed into a GSL group bracket alongside real human contenders’ recorded keystroke Ghosts and calibrated Cup Bots, and advance round-by-round straight into the Bo5 Grand Final with zero waiting locks. Your fastest daily runs also earn Weekly Speed League points (Mon–Sun UTC).',
  },
  {
    q: 'Can I keep my streak, Elo, and unlocked keyboard skins across devices?',
    a: 'Yes — no email or password needed. Open Settings and generate an 8-character Cross-Device Sync Code to restore your profile, Elo rating, Streak Freezes, and keyboard skins on any phone or computer.',
  },
];

export function WebsiteLandingView({
  theme,
  audioProfile,
  hapticsEnabled,
  soundMuted,
  captionsEnabled,
  voiceCaption,
  onToggleSound,
  onToggleTheme,
  onEnterApp,
}: WebsiteLandingViewProps) {
  const [isTyping, setIsTyping] = useState(false);
  const [heroZoomed, setHeroZoomed] = useState(false);
  const [stageOffscreen, setStageOffscreen] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );

  const heroFlowRef = useRef<HTMLDivElement>(null);
  const zoomTrackRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktopViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const { scrollYProgress } = useScroll({
    target: heroFlowRef,
    offset: ['start 80px', 'end end'],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 240,
    damping: 32,
    mass: 0.35,
  });

  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    setHeroZoomed(v > 0.28);
  });

  useEffect(() => {
    const track = zoomTrackRef.current;
    if (typeof IntersectionObserver === 'undefined' || !track) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setStageOffscreen(!entry.isIntersecting && entry.boundingClientRect.top < 120);
      },
      { rootMargin: '-120px 0px 0px 0px', threshold: 0 },
    );
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  // Hero copy softly recedes as you scroll down into the sticky keyboard theater
  const copyOpacity = useTransform(smoothProgress, [0, 0.3], [1, 0.12]);
  const copyScale = useTransform(smoothProgress, [0, 0.32], [1, 0.95]);

  // Original scroll-zoom choreography:
  // Desktop: compact 0.68x below Hero CTAs -> smoothly zooms to 1.04x center-screen as you scroll!
  // Mobile renders statically at full thumb-friendly size to keep touch scrolling instantaneous.
  const kbScaleDesktop = useTransform(smoothProgress, [0, 0.4, 0.88, 1], [0.68, 1.04, 1.04, 0.98]);
  const kbYDesktop = useTransform(smoothProgress, [0, 0.4, 0.88, 1], [0, 22, 22, 8]);
  const stageHaloOpacity = useTransform(smoothProgress, [0.15, 0.4], [0, 1]);

  const scrollToZoomedKeyboard = useCallback(() => {
    const track = zoomTrackRef.current;
    if (!track) return;
    const trackTop = window.scrollY + track.getBoundingClientRect().top;
    const targetY = Math.max(0, trackTop - 76 + (isDesktopViewport ? 140 : 40));
    if (window.scrollY < trackTop - 85) {
      window.scrollTo({ top: targetY, behavior: 'smooth' });
    }
  }, [isDesktopViewport]);

  return (
    <div
      className="relative z-10 min-h-dvh overflow-x-clip pb-12"
      data-testid="website-landing-view"
    >
      {/* Floating Glass Pill Navbar */}
      <header className="sticky top-3 z-30 px-3 sm:top-4 sm:px-6">
        <div className="glass-dock mx-auto flex h-14 max-w-[1100px] items-center justify-between gap-2 rounded-full px-3 sm:h-16 sm:px-4">
          <div className="flex items-center gap-2.5 pl-0.5">
            <Logo compact />
            <span
              aria-hidden="true"
              className="hidden h-4 w-[1px] bg-slate-200/90 dark:bg-white/10 md:block"
            />
            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/90 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/12 dark:text-emerald-300 md:inline-flex">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              LIVE
            </span>
          </div>

          <nav className="hidden items-center gap-1 rounded-full border border-slate-200/85 bg-slate-100/85 p-1 text-xs font-bold dark:border-white/8 dark:bg-[#141312] md:flex">
            <button
              type="button"
              onClick={() => onEnterApp({ tab: 'today' })}
              className="cursor-pointer rounded-full px-3 py-1.5 text-ink-2 transition hover:bg-white hover:text-ink dark:hover:bg-[#272522]"
            >
              Daily Arena
            </button>
            <button
              type="button"
              onClick={() => onEnterApp({ tab: 'cup' })}
              className="cursor-pointer rounded-full px-3 py-1.5 text-ink-2 transition hover:bg-white hover:text-ink dark:hover:bg-[#272522]"
            >
              Daily Cup
            </button>
            <button
              type="button"
              onClick={() => onEnterApp({ tab: 'skins' })}
              className="cursor-pointer rounded-full px-3 py-1.5 text-ink-2 transition hover:bg-white hover:text-ink dark:hover:bg-[#272522]"
            >
              Skins
            </button>
            <button
              type="button"
              onClick={() => onEnterApp({ tab: 'rankings' })}
              className="cursor-pointer rounded-full px-3 py-1.5 text-ink-2 transition hover:bg-white hover:text-ink dark:hover:bg-[#272522]"
            >
              Rankings
            </button>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onToggleSound}
              className="btn btn-ghost btn-sm px-2"
              aria-label={soundMuted ? 'Unmute sound & voice' : 'Mute sound & voice'}
              title={soundMuted ? 'Unmute sound & voice' : 'Mute sound & voice'}
              data-testid="website-sound-toggle"
            >
              {soundMuted ? (
                <VolumeX className="h-4 w-4 text-ink-3" />
              ) : (
                <Volume2 className="h-4 w-4 text-accent" />
              )}
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="btn btn-ghost btn-sm px-2"
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => onEnterApp({ tab: 'today' })}
              className="btn btn-primary btn-sm px-3.5 sm:px-4"
              data-testid="website-nav-play-btn"
            >
              <span>Play Now</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* 1. BALANCED HERO + STICKY SCROLL-ZOOM 3D KEYBOARD ROBOT DUEL STAGE */}
      <div ref={heroFlowRef} className="relative">
        <motion.div
          style={
            isDesktopViewport
              ? { opacity: copyOpacity, scale: copyScale }
              : { opacity: 1, scale: 1 }
          }
          className={`mx-auto max-w-3xl space-y-5 px-4 pb-6 pt-8 text-center transition-opacity duration-300 sm:space-y-6 sm:px-6 sm:pb-8 sm:pt-12 ${
            isTyping && isDesktopViewport ? 'opacity-25' : ''
          }`}
        >
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="inline-flex items-center gap-2 rounded-full border-2 border-white bg-white/96 px-3.5 py-1 text-xs font-bold text-slate-800 shadow-[0_6px_20px_-6px_rgba(91,76,255,0.22)] dark:border-white/10 dark:bg-[#1E1D1B] dark:text-[#F5F2EB] dark:shadow-xs"
          >
            <Flame className="h-3.5 w-3.5 text-[#F59E0B]" />
            Free Web &amp; Mobile Game · Live 1v1 Alphabet Racing
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.06, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="text-3xl font-extrabold tracking-tight text-ink sm:text-5xl sm:leading-[1.08] lg:text-[4rem]"
          >
            Type A to Z <span className="playful-gradient-text">faster than your rival.</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.12, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="mx-auto max-w-xl text-sm font-medium leading-relaxed text-ink-2 sm:text-base"
          >
            26 letters. Split-second battles. Play Daily Solo, live 1v1 duels, Boss Twists,
            Gremlin Troll pranks, and 24-hour Daily Cups on phone, tablet, or desktop.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.18, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-wrap items-center justify-center gap-3 pt-1"
          >
            <button
              type="button"
              onClick={() => onEnterApp({ tab: 'today' })}
              className="btn btn-primary btn-lg"
              data-testid="website-hero-play-btn"
            >
              Play Now
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onEnterApp({ tab: 'modes', action: 'friend' })}
              className="btn btn-secondary btn-lg"
              data-testid="website-hero-friend-btn"
            >
              Duel a Friend
            </button>
          </motion.div>
        </motion.div>

        {/* Sticky Scroll-Zoom Track: pins the 3D Keyboard in the viewport while zooming to cover screen */}
        <section
          ref={zoomTrackRef}
          className="relative h-[108vh] md:h-[165vh]"
          data-testid="website-zoom-track"
        >
          <div className="sticky top-20 flex min-h-[calc(100vh-5rem)] w-full flex-col items-center justify-start overflow-x-clip px-3 pb-8 pt-1 sm:px-6">
            {/* Ambient Spotlight Halo when Keyboard Zooms to Cover Screen */}
            <motion.div
              aria-hidden="true"
              style={{
                opacity: stageHaloOpacity,
                background:
                  theme === 'dark'
                    ? 'radial-gradient(ellipse 64% 56% at 50% 50%, rgba(235, 168, 123, 0.14) 0%, rgba(245, 230, 211, 0.05) 48%, transparent 74%)'
                    : 'radial-gradient(ellipse 64% 56% at 50% 50%, rgba(91, 76, 255, 0.18) 0%, rgba(14, 165, 233, 0.14) 42%, transparent 74%)',
              }}
              className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto h-[480px] max-w-4xl -translate-y-1/2 rounded-full"
            />

            {/* Scaling Interactive Keyboard Theater */}
            <motion.div
              style={
                isDesktopViewport
                  ? {
                      scale: kbScaleDesktop,
                      y: kbYDesktop,
                      transformOrigin: 'top center',
                    }
                  : { scale: 1, y: 0 }
              }
              onClick={() => {
                if (!heroZoomed && isDesktopViewport) {
                  scrollToZoomedKeyboard();
                }
              }}
              className={`relative z-10 mx-auto w-full max-w-[960px] ${
                isDesktopViewport ? 'will-change-transform' : ''
              }`}
              data-testid="website-zoom-stage"
            >
              <WebsiteHeroWarmup
                disabled={stageOffscreen}
                audioProfile={audioProfile}
                hapticsEnabled={hapticsEnabled}
                voiceCaption={voiceCaption}
                captionsEnabled={captionsEnabled}
                onEnterGame={() => onEnterApp({ tab: 'today' })}
                onActiveChange={setIsTyping}
                onRaceStart={scrollToZoomedKeyboard}
              />
            </motion.div>
          </div>
        </section>
      </div>

      {/* 2. THREE SIMPLE RULES + LIVE BROADCAST PREVIEW */}
      <section className="band-sky py-14 sm:py-20">
        <motion.div
          {...REVEAL}
          className="mx-auto grid max-w-5xl grid-cols-1 items-center gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:gap-10"
        >
          <div className="space-y-5 lg:col-span-5">
            <div className="space-y-1.5">
              <div className="eyebrow">How it works</div>
              <h2 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
                Three simple rules.
              </h2>
              <p className="text-sm font-medium leading-relaxed text-ink-2">
                Every round finishes in seconds — clean rhythm beats mashing keys.
              </p>
            </div>

            <div className="space-y-3">
              <div className="card flex items-center justify-between gap-3 rounded-2xl p-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-accent dark:bg-[#EBA87B]/18 dark:text-[#F5DFC9]">
                      01
                    </span>
                    <span className="text-sm font-extrabold text-ink">Wait for GO</span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-ink-2">
                    Jumping early freezes you for 0.30s.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1 rounded-xl border border-indigo-100 bg-indigo-50/80 px-2.5 py-1.5 dark:border-white/8 dark:bg-[#262522]">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  <span className="ml-0.5 font-mono text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                    GO!
                  </span>
                </div>
              </div>

              <div className="card flex items-center justify-between gap-3 rounded-2xl p-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-rose-100 px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-danger dark:bg-rose-500/22 dark:text-rose-300">
                      02
                    </span>
                    <span className="text-sm font-extrabold text-ink">Stay accurate</span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-ink-2">
                    One wrong key freezes you for 0.25s.
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-100 px-2.5 py-1 font-mono text-[11px] font-extrabold text-danger dark:bg-rose-500/20 dark:text-rose-300">
                  <Zap className="h-3 w-3" />
                  0.25s
                </span>
              </div>

              <div className="card flex items-center justify-between gap-3 rounded-2xl p-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-emerald-700 dark:bg-emerald-500/22 dark:text-emerald-300">
                      03
                    </span>
                    <span className="text-sm font-extrabold text-ink">Climb global boards</span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-ink-2">
                    Every run is server-verified for World &amp; Country ranks.
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-extrabold text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/12 dark:text-emerald-300">
                  <Trophy className="h-3 w-3 text-[#F59E0B]" />
                  ELO
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <LiveDuelPreview />
          </div>
        </motion.div>
      </section>

      {/* 3. GAME MODES BENTO */}
      <section className="py-14 sm:py-20">
        <motion.div {...REVEAL} className="mx-auto max-w-5xl space-y-8 px-4 sm:px-6">
          <div className="space-y-1.5">
            <div className="eyebrow">Game Modes &amp; Studio</div>
            <h2 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
              Eight ways to race, customize &amp; climb.
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <TiltGlassCard onClick={() => onEnterApp({ tab: 'today' })} className="p-5">
              <div className="flex h-full flex-col justify-between gap-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
                  <CalendarDays className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-ink">Daily Grand Slam</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    Fresh daily rules across Solo, 1v1, Boss Twists, and Gremlin Troll pranks.
                  </p>
                </div>
              </div>
            </TiltGlassCard>

            <TiltGlassCard onClick={() => onEnterApp({ tab: '1v1', action: 'ranked' })} className="p-5">
              <div className="flex h-full flex-col justify-between gap-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-accent">
                  <Swords className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-ink">Live Ranked 1v1</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    Real-time Best-of-3 duels with Elo ratings and World &amp; Country ladders.
                  </p>
                </div>
              </div>
            </TiltGlassCard>

            <TiltGlassCard onClick={() => onEnterApp({ tab: 'cup' })} className="p-5">
              <div className="flex h-full flex-col justify-between gap-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
                  <Trophy className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-ink">Async Ghost Daily Cup</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    Enter anytime today, race contenders&apos; Ghosts in 8→32 player GSL groups &amp; Bo5 Finals.
                  </p>
                </div>
              </div>
            </TiltGlassCard>

            <TiltGlassCard onClick={() => onEnterApp({ tab: 'modes', action: 'friend' })} className="p-5">
              <div className="flex h-full flex-col justify-between gap-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 text-danger">
                  <Link2 className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-ink">Friend Duel &amp; Challenges</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    Share a 5-letter room code or custom challenge link for instant head-to-head runs.
                  </p>
                </div>
              </div>
            </TiltGlassCard>

            <TiltGlassCard onClick={() => onEnterApp({ tab: 'modes', action: 'dojo' })} className="p-5">
              <div className="flex h-full flex-col justify-between gap-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-win">
                  <Bot className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-ink">Bot Dojo &amp; Solo Sprint</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    Train against 7 tiered bots from Bronze to Grandmaster or chase your PB ghost.
                  </p>
                </div>
              </div>
            </TiltGlassCard>

            <TiltGlassCard onClick={() => onEnterApp({ tab: 'skins' })} className="p-5">
              <div className="flex h-full flex-col justify-between gap-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500">
                  <Palette className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-ink">3D Skins Studio</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    12 tactile mechanical keyboard skins, custom RGB lighting &amp; sound switches.
                  </p>
                </div>
              </div>
            </TiltGlassCard>

            <TiltGlassCard onClick={() => onEnterApp({ tab: 'today' })} className="p-5">
              <div className="flex h-full flex-col justify-between gap-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/15 text-purple-500">
                  <Sparkles className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-ink">7-Actor Voice Cast</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    Live studio announcers, roasters, hype callouts, and custom soundtrack loops.
                  </p>
                </div>
              </div>
            </TiltGlassCard>

            <TiltGlassCard onClick={() => onEnterApp({ tab: 'rankings' })} className="p-5">
              <div className="flex h-full flex-col justify-between gap-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/15 text-teal-500">
                  <Globe2 className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-ink">Global &amp; Country Ranks</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    Verified Country, Continent &amp; World boards plus personal letter heatmaps.
                  </p>
                </div>
              </div>
            </TiltGlassCard>
          </div>
        </motion.div>
      </section>

      {/* 4. 7 COMPETITIVE TIERS */}
      <section className="band-lavender py-14 sm:py-20">
        <motion.div {...REVEAL} className="mx-auto max-w-5xl space-y-6 px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="eyebrow">Competitive Ladder</div>
              <h2 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
                7 Competitive Tiers.
              </h2>
              <p className="text-sm font-medium text-ink-2">
                Climb from Bronze to Grandmaster across Country, Continent, and World leaderboards.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onEnterApp({ tab: 'rankings' })}
              className="btn btn-secondary btn-sm"
            >
              View Live Rankings
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="card rounded-3xl p-4 sm:p-5">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
              {TIERS.map((tier, idx) => (
                <div
                  key={tier.name}
                  className={`flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white/85 px-2 py-3 text-center dark:border-white/8 dark:bg-[#262522] ${
                    idx === TIERS.length - 1 ? 'col-span-2 lg:col-span-1' : ''
                  }`}
                >
                  <TierBadge tier={tier.name} size="sm" showLabel={false} />
                  <div className="truncate text-xs font-extrabold text-ink">{tier.name}</div>
                  <div className="font-mono text-[11px] font-bold text-ink-3">{tier.minElo}+</div>
                </div>
              ))}
            </div>
          </div>
        </motion.div>
      </section>

      {/* 4B. FREQUENTLY ASKED QUESTIONS (SEO + Quick Answers) */}
      <section className="py-12 sm:py-16" data-testid="website-faq-section">
        <motion.div {...REVEAL} className="mx-auto max-w-3xl space-y-5 px-4 sm:px-6">
          <div className="space-y-1 text-center">
            <div className="eyebrow">Quick Answers</div>
            <h2 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="space-y-2.5">
            {WEBSITE_FAQS.map((item) => (
              <details
                key={item.q}
                className="group card rounded-2xl border border-slate-200/80 px-4 py-3.5 transition dark:border-white/8"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-left text-sm font-extrabold text-ink">
                  <span>{item.q}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-ink-3 transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <p className="mt-2.5 text-xs leading-relaxed font-medium text-ink-2 sm:text-sm">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </motion.div>
      </section>

      {/* 5. FINAL CTA + FOOTER */}
      <section className="pt-14 sm:pt-20">
        <div className="mx-auto max-w-5xl space-y-12 px-4 sm:px-6">
          <div className="relative overflow-hidden rounded-3xl border-2 border-white bg-gradient-to-r from-[#5B4CFF] via-[#4F46E5] to-[#0EA5E9] p-7 text-white shadow-[0_8px_0_#3730A3,0_28px_60px_-14px_rgba(91,76,255,0.45)] dark:border-white/10 dark:from-[#262420] dark:via-[#211F1C] dark:to-[#1C1A18] dark:shadow-[0_20px_50px_-14px_rgba(0,0,0,0.75)] sm:p-11">
            <div className="relative z-10 flex flex-col items-center justify-between gap-6 text-center sm:flex-row sm:text-left">
              <div className="space-y-2">
                <div className="font-mono text-xs font-bold uppercase tracking-widest text-indigo-100 dark:text-[#EBA87B]">
                  Enter the Arena
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight text-white dark:text-[#F5F2EB] sm:text-4xl">
                  Ready for Round 1?
                </h2>
                <p className="text-sm font-medium text-indigo-100 dark:text-[#A6A096]">
                  Jump in instantly as a guest — free on phone, tablet, and desktop.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onEnterApp({ tab: 'today' })}
                  className="btn btn-secondary btn-lg shrink-0"
                  data-testid="website-footer-play-btn"
                >
                  <Timer className="h-4 w-4" />
                  Play Now
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200/90 pb-20 pt-6 text-xs font-semibold text-ink-2 dark:border-white/10 sm:pb-6 sm:text-sm">
            <Logo compact />
            <div className="flex flex-wrap items-center gap-5">
              <button
                type="button"
                onClick={() => onEnterApp({ tab: 'today' })}
                className="cursor-pointer transition hover:text-ink"
              >
                Play
              </button>
              <button
                type="button"
                onClick={() => onEnterApp({ tab: 'rankings' })}
                className="cursor-pointer transition hover:text-ink"
              >
                Rankings
              </button>
              <a href="/privacy.html" className="transition hover:text-ink">
                Privacy
              </a>
              <a href="/terms.html" className="transition hover:text-ink">
                Terms
              </a>
              <a href="mailto:kayatuzair525@gmail.com" className="transition hover:text-ink">
                Contact
              </a>
            </div>
          </footer>
        </div>
      </section>

      {/* Mobile-only Sticky Play CTA once scrolled past the warmup stage */}
      {stageOffscreen && (
        <div
          className="fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 flex justify-center px-4 sm:hidden"
          data-testid="website-mobile-sticky-play"
        >
          <button
            type="button"
            onClick={() => onEnterApp({ tab: 'today' })}
            className="btn btn-primary btn-lg w-full max-w-xs shadow-[0_12px_32px_rgba(91,76,255,0.45)]"
            data-testid="website-mobile-sticky-play-btn"
          >
            <Timer className="h-4 w-4" />
            Play Full Game
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
