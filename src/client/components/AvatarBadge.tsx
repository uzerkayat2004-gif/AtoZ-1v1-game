import { useState } from 'react';
import { Bot } from 'lucide-react';

type AvatarBadgeProps = {
  username: string;
  avatarUrl?: string | null | undefined;
  isBot?: boolean | undefined;
  size?: 'xs' | 'sm' | 'md' | 'lg' | undefined;
  showPrefix?: boolean | undefined;
};

function DefaultPlayerAvatar({
  username,
  dim,
}: {
  username: string;
  dim: string;
}) {
  const initial = (username.trim()[0] ?? 'P').toUpperCase();
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-orange-500/40 bg-gradient-to-br from-[#FF6B2B] to-[#E04300] font-extrabold text-white shadow-xs ${dim}`}
      aria-label={username}
    >
      {initial}
    </span>
  );
}

export function AvatarCircle({
  username,
  avatarUrl,
  isBot = false,
  size = 'sm',
}: {
  username: string;
  avatarUrl?: string | null | undefined;
  isBot?: boolean | undefined;
  size?: 'xs' | 'sm' | 'md' | 'lg' | undefined;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const dim =
    size === 'xs'
      ? 'h-5 w-5 text-[10px]'
      : size === 'sm'
        ? 'h-7 w-7 text-xs'
        : size === 'md'
          ? 'h-9 w-9 text-sm'
          : 'h-12 w-12 text-base';

  if (isBot) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full border border-amber-300/60 bg-amber-500/15 text-amber-700 dark:border-[#EBA87B]/40 dark:bg-[#EBA87B]/20 dark:text-[#F5DFC9] ${dim}`}
        aria-label="Bot player"
      >
        <Bot className={size === 'xs' ? 'h-3 w-3' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
      </span>
    );
  }

  const trimmed = avatarUrl?.trim() ? avatarUrl.trim() : null;

  if (trimmed && failedUrl !== trimmed) {
    return (
      <img
        src={trimmed}
        alt={username}
        onError={() => setFailedUrl(trimmed)}
        className={`shrink-0 rounded-full border border-slate-200 bg-white object-cover dark:border-white/15 dark:bg-[#262522] ${dim}`}
      />
    );
  }

  return <DefaultPlayerAvatar username={username} dim={dim} />;
}

export function AvatarBadge({
  username,
  avatarUrl,
  isBot = false,
  size = 'sm',
}: AvatarBadgeProps) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <AvatarCircle username={username} avatarUrl={avatarUrl} isBot={isBot} size={size} />
      <span className="break-words text-xs font-semibold leading-tight text-ink sm:text-sm">
        {username}
      </span>
      {isBot && (
        <span className="shrink-0 rounded-md border border-amber-400/50 bg-amber-400/15 px-1.5 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wide text-amber-700 dark:border-[#EBA87B]/45 dark:bg-[#EBA87B]/18 dark:text-[#F5DFC9]">
          BOT
        </span>
      )}
    </span>
  );
}
