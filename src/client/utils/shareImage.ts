import { resolveFriendlyTimeZoneName } from '../../shared/calendar';
import { isForbiddenShareUrl, sanitizePublicUrl } from '../../shared/shareLinks';
import { renderShareCardBlob, type ShareCardParams } from '../engine/shareCard';

export type ShareImageActionId = 'share' | 'download' | 'copy-image';

export type ShareImageCapabilities = {
  isMobile: boolean;
  canWebShareFile: boolean;
  canCopyImage: boolean;
  canDownload: boolean;
};

export type ShareImageCardSpec = {
  resultKey: string;
  badge: string;
  headline: string;
  subheadline: string;
  accentHex?: string | undefined;
  stats: Array<{ label: string; value: string }>;
  footerNote?: string | undefined;
  shareText: string;
  postUrl?: string | null | undefined;
  timestampMs?: number | undefined;
  richCardParams?: ShareCardParams | undefined;
};

export type CachedShareImage = {
  blob: Blob;
  objectUrl: string;
  dataUrl: string;
  filename: string;
};

export type ShareActionOutcome = {
  ok: boolean;
  toast: string;
  markCopyUnsupported?: boolean | undefined;
  openPreviewFallback?: boolean | undefined;
  previewDataUrl?: string | undefined;
  hostedUrl?: string | undefined;
};

const MAX_IMAGE_CACHE_ENTRIES = 24;
const imageCache = new Map<string, CachedShareImage>();

function setCachedShareImage(key: string, value: CachedShareImage): void {
  if (imageCache.size >= MAX_IMAGE_CACHE_ENTRIES) {
    const oldestKey = imageCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = imageCache.get(oldestKey);
      if (oldest?.objectUrl) {
        try {
          URL.revokeObjectURL(oldest.objectUrl);
        } catch {
          // ignore
        }
      }
      imageCache.delete(oldestKey);
    }
  }
  imageCache.set(key, value);
}

export type CapabilityProbeEnv = {
  innerWidth?: number | undefined;
  userAgent?: string | undefined;
  hasCoarsePointer?: boolean | undefined;
  navigatorShare?: ((data: ShareData) => Promise<void>) | undefined;
  navigatorCanShare?: ((data?: ShareData) => boolean) | undefined;
  clipboardWrite?: ((items: ClipboardItems) => Promise<void>) | undefined;
  hasClipboardItem?: boolean | undefined;
  hasAnchorDownload?: boolean | undefined;
  hasFileCtor?: boolean | undefined;
};

export function detectShareImageCapabilities(
  override?: CapabilityProbeEnv
): ShareImageCapabilities {
  const width =
    override?.innerWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1280);
  const ua =
    override?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const coarse =
    override?.hasCoarsePointer ??
    (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false);

  const isMobile =
    width < 640 ||
    coarse ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(ua);

  const navShare =
    override !== undefined
      ? override.navigatorShare
      : typeof navigator !== 'undefined'
        ? navigator.share?.bind(navigator)
        : undefined;
  const navCanShare =
    override !== undefined
      ? override.navigatorCanShare
      : typeof navigator !== 'undefined'
        ? navigator.canShare?.bind(navigator)
        : undefined;
  const hasFileCtor =
    override?.hasFileCtor ?? typeof File === 'function';

  let canWebShareFile = false;
  if (typeof navShare === 'function' && typeof navCanShare === 'function' && hasFileCtor) {
    try {
      const dummy = new File([new Uint8Array([137, 80, 78, 71])], 'test.png', {
        type: 'image/png',
      });
      canWebShareFile = Boolean(navCanShare({ files: [dummy] }));
    } catch {
      canWebShareFile = false;
    }
  }

  const clipWrite =
    override !== undefined
      ? override.clipboardWrite
      : typeof navigator !== 'undefined'
        ? navigator.clipboard?.write?.bind(navigator.clipboard)
        : undefined;
  const hasClipboardItem =
    override?.hasClipboardItem ?? typeof ClipboardItem === 'function';
  const canCopyImage = Boolean(typeof clipWrite === 'function' && hasClipboardItem);

  const canDownload =
    override?.hasAnchorDownload ??
    (typeof document !== 'undefined' && 'download' in document.createElement('a'));

  return {
    isMobile,
    canWebShareFile,
    canCopyImage,
    canDownload,
  };
}

/**
 * Returns the exact ordered list of visible image action buttons in one row:
 * Copy image (when supported), Download, Share (when supported). No Copy text.
 */
export function getOrderedResultImageActions(
  caps: ShareImageCapabilities,
  opts?: { runtimeCopyImageBlocked?: boolean | undefined }
): ShareImageActionId[] {
  const allowCopyImg = caps.canCopyImage && !opts?.runtimeCopyImageBlocked;
  const out: ShareImageActionId[] = [];
  if (allowCopyImg) out.push('copy-image');
  out.push('download');
  if (caps.canWebShareFile) out.push('share');
  return out;
}

export function formatLocalResultDateFileStamp(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatLocalShareDateDisplay(nowMs: number = Date.now()): string {
  try {
    const datePart = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(nowMs));
    const tz = resolveFriendlyTimeZoneName(nowMs);
    return `${datePart} ${tz}`;
  } catch {
    return new Date(nowMs).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode PNG data URL'));
    };
    reader.onerror = () => reject(new Error('Failed to read PNG blob'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Generates a crisp 1080×1350 (4:5 portrait) PNG Blob ONCE per `resultKey`
 * and caches it so Share, Save/Download, Copy image, and Preview all reuse the same Blob.
 */
export async function getOrGenerateShareCardImage(
  spec: ShareImageCardSpec
): Promise<CachedShareImage> {
  const existing = imageCache.get(spec.resultKey);
  if (existing) return existing;

  const nowMs = spec.timestampMs ?? Date.now();
  const filename = `atoz-result-${formatLocalResultDateFileStamp(nowMs)}.png`;

  if (spec.richCardParams) {
    const blob = await renderShareCardBlob({
      ...spec.richCardParams,
      postUrl: spec.postUrl ?? spec.richCardParams.postUrl,
      timestampMs: nowMs,
    });
    const dataUrl = await blobToDataUrl(blob);
    const objectUrl = URL.createObjectURL(blob);
    const cached: CachedShareImage = { blob, objectUrl, dataUrl, filename };
    setCachedShareImage(spec.resultKey, cached);
    return cached;
  }

  const W = 1080;
  const H = 1350;
  const accent = spec.accentHex ?? '#5B4CFF';

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  // Deep crisp editorial dark gradient background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0B1020');
  bg.addColorStop(0.55, '#111827');
  bg.addColorStop(1, '#1A1128');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Accent radial glow top-right
  const glow = ctx.createRadialGradient(W * 0.82, H * 0.14, 40, W * 0.82, H * 0.14, 540);
  glow.addColorStop(0, `${accent}44`);
  glow.addColorStop(1, 'rgba(11, 16, 32, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative alphabet watermark ribbon
  ctx.save();
  ctx.font = '900 130px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  ctx.fillText('A B C D E F G', 48, 220);
  ctx.fillText('Q W E R T Y U', 110, 1280);
  ctx.restore();

  // Outer card frame
  drawRoundedRect(ctx, 52, 52, W - 104, H - 104, 40);
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.stroke();

  // Top brand row
  drawRoundedRect(ctx, 96, 98, 232, 62, 31);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 28px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText('AtoZ 1v1', 142, 139);

  // Mode badge
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  const badgeText = spec.badge.toUpperCase();
  ctx.font = '800 24px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  const badgeW = Math.min(540, Math.max(180, ctx.measureText(badgeText).width + 52));
  drawRoundedRect(ctx, W - 96 - badgeW, 98, badgeW, 62, 31);
  ctx.fill();
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(badgeText, W - 96 - badgeW + 26, 138);

  // Local timezone date
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 26px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText(formatLocalShareDateDisplay(nowMs), 100, 226);

  // Accent divider
  ctx.fillStyle = accent;
  drawRoundedRect(ctx, 100, 256, 120, 8, 4);
  ctx.fill();

  // Hero headline (e.g., "8.421s" or "🏆 CHAMPION")
  ctx.fillStyle = '#FFFFFF';
  const headlineSize = spec.headline.length > 14 ? 76 : 112;
  ctx.font = `900 ${headlineSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  const heroLines = wrapCanvasText(ctx, spec.headline, W - 200);
  let yCursor = 390;
  for (const line of heroLines) {
    ctx.fillText(line, 100, yCursor);
    yCursor += headlineSize + 14;
  }

  // Subheadline
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '700 36px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  const subLines = wrapCanvasText(ctx, spec.subheadline, W - 200);
  yCursor += 10;
  for (const line of subLines) {
    ctx.fillText(line, 100, yCursor);
    yCursor += 48;
  }

  // Stats grid (2x2 crisp tiles)
  const stats = spec.stats.slice(0, 4);
  const gridTop = Math.max(620, yCursor + 42);
  const tileW = 424;
  const tileH = 176;
  const gap = 32;
  stats.forEach((st, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const tx = 100 + col * (tileW + gap);
    const ty = gridTop + row * (tileH + gap);

    drawRoundedRect(ctx, tx, ty, tileW, tileH, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.065)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '800 22px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.fillText(st.label.toUpperCase(), tx + 32, ty + 54);

    ctx.fillStyle = '#F8FAFC';
    const valFontSize = st.value.length > 14 ? 36 : 48;
    ctx.font = `900 ${valFontSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    ctx.fillText(st.value.slice(0, 22), tx + 32, ty + 126);
  });

  // Footer note & challenge branding
  const footerY = H - 188;
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(100, footerY - 36);
  ctx.lineTo(W - 100, footerY - 36);
  ctx.stroke();

  if (spec.footerNote) {
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '700 28px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    ctx.fillText(spec.footerNote.slice(0, 56), 100, footerY + 12);
  }

  const linkLabel =
    spec.postUrl?.replace(/^https?:\/\/(www\.)?/, '') ||
    (typeof window !== 'undefined' && window.location.host
      ? window.location.host
      : 'atoz-1v1.streamlaughs.workers.dev');
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 24px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(linkLabel.slice(0, 62), 100, footerY + 60);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('PNG encoding failed'));
    }, 'image/png');
  });

  const dataUrl = canvas.toDataURL('image/png');
  const objectUrl = URL.createObjectURL(blob);
  const cached: CachedShareImage = { blob, objectUrl, dataUrl, filename };
  imageCache.set(spec.resultKey, cached);
  return cached;
}

async function tryHostedUploadFallback(
  _spec: ShareImageCardSpec,
  img: CachedShareImage
): Promise<ShareActionOutcome> {
  return {
    ok: true,
    toast: 'Right-click or save the card preview below',
    openPreviewFallback: true,
    previewDataUrl: img.dataUrl,
  };
}

export function formatShareImageText(spec: ShareImageCardSpec): string {
  const safePostUrl = sanitizePublicUrl(spec.postUrl);
  const rawBase = isForbiddenShareUrl(spec.shareText) ? 'AtoZ 1v1' : spec.shareText.trim();
  if (safePostUrl && !rawBase.includes(safePostUrl)) {
    return `${rawBase}\n${safePostUrl}`;
  }
  return rawBase;
}

export async function runShareImageAction(
  action: ShareImageActionId,
  spec: ShareImageCardSpec,
  caps: ShareImageCapabilities
): Promise<ShareActionOutcome> {
  const textWithLink = formatShareImageText(spec);
  const img = await getOrGenerateShareCardImage(spec);

  if (action === 'share') {
    const file = new File([img.blob], img.filename, { type: 'image/png' });
    const safeUrl = sanitizePublicUrl(spec.postUrl);
    try {
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: `AtoZ 1v1 — ${spec.badge}`,
          text: textWithLink,
          ...(safeUrl ? { url: safeUrl } : {}),
        });
        return { ok: true, toast: 'Opened share' };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { ok: false, toast: 'Share cancelled' };
      }
      // Share blocked inside WebView -> fall back to hosted upload / long-press preview
      return tryHostedUploadFallback(spec, img);
    }
    return tryHostedUploadFallback(spec, img);
  }

  if (action === 'copy-image') {
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard?.write &&
        typeof ClipboardItem === 'function'
      ) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': img.blob })]);
        return { ok: true, toast: 'Copied' };
      }
    } catch {
      return {
        ok: false,
        markCopyUnsupported: true,
        toast: 'Copy image is blocked on this device — use Download or Share instead.',
      };
    }
    return {
      ok: false,
      markCopyUnsupported: true,
      toast: 'Copy image is unsupported here — use Download or Share instead.',
    };
  }

  // action === 'download'
  if (!caps.canDownload) {
    return tryHostedUploadFallback(spec, img);
  }

  try {
    const a = document.createElement('a');
    a.href = img.objectUrl;
    a.download = img.filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return { ok: true, toast: 'Saved' };
  } catch {
    return tryHostedUploadFallback(spec, img);
  }
}
