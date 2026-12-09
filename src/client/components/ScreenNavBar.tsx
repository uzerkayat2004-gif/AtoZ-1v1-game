import type { ReactNode } from 'react';
import { ArrowLeft, Home } from 'lucide-react';

type ScreenNavBarProps = {
  onBack: () => void;
  onHome: () => void;
  backLabel?: string | undefined;
  homeLabel?: string | undefined;
  backTestId?: string | undefined;
  homeTestId?: string | undefined;
  rightSlot?: ReactNode;
  className?: string | undefined;
};

/**
 * Consistent top-left Back arrow + Home button bar used across every non-Home
 * screen and modal so no player can ever get trapped on a dead-end screen.
 */
export function ScreenNavBar({
  onBack,
  onHome,
  backLabel = 'Back',
  homeLabel = 'Home',
  backTestId = 'nav-back-btn',
  homeTestId = 'nav-home-btn',
  rightSlot,
  className = '',
}: ScreenNavBarProps) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 ${className}`.trim()}
      data-testid="screen-nav-bar"
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onBack}
          className="btn btn-ghost btn-sm px-2 text-xs"
          aria-label={backLabel}
          data-testid={backTestId}
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{backLabel}</span>
        </button>
        <button
          type="button"
          onClick={onHome}
          className="btn btn-ghost btn-sm px-2 text-xs"
          aria-label={homeLabel}
          data-testid={homeTestId}
        >
          <Home className="h-3.5 w-3.5" />
          <span>{homeLabel}</span>
        </button>
      </div>
      {rightSlot && <div className="flex items-center gap-1.5">{rightSlot}</div>}
    </div>
  );
}
