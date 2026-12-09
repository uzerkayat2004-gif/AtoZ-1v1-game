import { TIERS } from '../../shared/elo';
import type { TierName } from '../../shared/types';

type TierBadgeProps = {
  tier: TierName;
  size?: 'xs' | 'sm' | 'md' | 'lg' | undefined;
  showLabel?: boolean | undefined;
  labelOverride?: string | undefined;
};

export function TierBadge({
  tier,
  size = 'sm',
  showLabel = true,
  labelOverride,
}: TierBadgeProps) {
  const def = TIERS.find((t) => t.name === tier) ?? TIERS[0];
  if (!def) return null;

  const iconSize =
    size === 'xs'
      ? 'h-3.5 w-3.5'
      : size === 'sm'
        ? 'h-4 w-4'
        : size === 'md'
          ? 'h-5 w-5'
          : 'h-6 w-6';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/95 text-xs font-bold text-slate-800 shadow-2xs dark:border-white/10 dark:bg-[#262522] dark:text-[#F5F2EB] ${
        showLabel ? 'px-2.5 py-0.5' : 'p-1.5'
      }`}
    >
      <svg viewBox="0 0 24 24" fill="none" className={`${iconSize} shrink-0`} aria-hidden="true">
        <path
          d="M12 2L20 6V12.2C20 16.9 16.6 20.7 12 22C7.4 20.7 4 16.9 4 12.2V6L12 2Z"
          fill={`${def.color}24`}
          stroke={def.color}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {tier === 'Grandmaster' || tier === 'Master' ? (
          <path
            d="M12 6.4L13.9 10.1L17.9 10.7L15 13.5L15.7 17.5L12 15.6L8.3 17.5L9 13.5L6.1 10.7L10.1 10.1L12 6.4Z"
            fill={def.color}
          />
        ) : tier === 'Diamond' || tier === 'Platinum' ? (
          <path d="M12 6.8L16.4 12L12 17.2L7.6 12L12 6.8Z" fill={def.color} />
        ) : (
          <circle cx="12" cy="12" r="3.4" fill={def.color} />
        )}
      </svg>
      {showLabel && <span>{labelOverride ?? def.name}</span>}
    </span>
  );
}
