import { useEffect } from 'react';
import { Keyboard, ShieldCheck, Sparkles, Swords, Trophy, X } from 'lucide-react';
import type { DailyMetadata, TwistSpec } from '../../shared/types';

type HowToPlayModalProps = {
  open: boolean;
  onClose: () => void;
  daily?: DailyMetadata | undefined;
  twist?: TwistSpec | undefined;
};

export function HowToPlayModal({ open, onClose, daily, twist }: HowToPlayModalProps) {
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

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="How to Play"
      data-testid="how-to-play-modal"
    >
      <div className="glass-bezel max-h-[88dvh] w-full max-w-2xl overflow-y-auto">
        <div className="glass-chamber space-y-4 p-5 sm:p-6">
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
              onClick={onClose}
              className="btn btn-ghost btn-sm px-2"
              aria-label="Close How to Play"
              data-testid="how-to-play-close-btn"
            >
              <X className="h-4 w-4" />
            </button>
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
                  <strong className="text-ink">Mirror &amp; Blackout modes:</strong> On-screen keys only — tap or click the keys on screen (physical keyboard disabled).
                </li>
                <li>
                  Press <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">Enter</kbd> or <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink">Space</kbd> to start the countdown once you enter an arena.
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
                  <strong className="text-ink">Daily Twist &amp; Troll:</strong> Face rotating modifiers (Mirror, Reverse, Sudden Death) or outrun The Gremlin&apos;s pranks.
                </li>
                <li>
                  <strong className="text-ink">Daily Cup:</strong> Daily tournament bracket with Bo3 groups and Bo5 Grand Final.
                </li>
                <li>
                  <strong className="text-ink">Player Name:</strong> Click the pencil next to your name in the sidebar or Settings anytime.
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
              onClick={onClose}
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
}
