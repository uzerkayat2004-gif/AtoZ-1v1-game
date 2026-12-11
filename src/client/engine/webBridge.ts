/**
 * Pure standalone web platform helpers (URL deep-links, display-name sanitization,
 * external links, and desktop keyboard containment). Zero third-party portal SDKs.
 */

export function sanitizeDisplayName(raw: string | null | undefined, fallback = 'Player'): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/^u\x2f+/i, '')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 20);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function getWebInviteCode(): string | null {
  if (typeof window === 'undefined' || !window.location?.search) return null;
  const params = new URLSearchParams(window.location.search);
  const join = params.get('join') ?? params.get('room') ?? params.get('challenge') ?? params.get('c');
  return join && join.trim().length > 0 ? join.trim() : null;
}

export function buildWebInviteLink(code: string, kind: 'room' | 'challenge' = 'room'): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const paramName = kind === 'challenge' ? 'c' : 'join';
  if (typeof window !== 'undefined' && window.location?.href) {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set(paramName, normalized);
    return url.toString();
  }
  return `?${paramName}=${encodeURIComponent(normalized)}`;
}

export function openExternalUrl(url: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}

/**
 * Installs desktop frame containment rules:
 * - Blocks unexpected page scroll keys when focus is not inside a form input
 * - Releases held keys on window blur / tab hidden so keys never stick
 */
export function installDesktopFrameGuards(onFocusLost: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const SCROLL_KEYS = new Set([
    ' ',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'PageUp',
    'PageDown',
    'Home',
    'End',
  ]);

  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    const isInteractiveButton = Boolean(
      target?.closest('button, a, [role="button"]')
    );
    const isTextControl =
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      Boolean(target?.isContentEditable);
    if (!isTextControl && !(isInteractiveButton && e.key === ' ') && SCROLL_KEYS.has(e.key)) {
      e.preventDefault();
    }
  };

  const onBlur = () => {
    onFocusLost();
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      onFocusLost();
    }
  };

  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
