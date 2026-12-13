import { resolveFriendlyTimeZoneName } from '../../shared/calendar';
import { formatPlacementLabel, getTierInfo, isPlaced } from '../../shared/elo';
import { ALPHABET } from '../../shared/sequences';
import { getFlagRawSvg } from '../components/flagUtils';
import { copyTextToClipboard } from '../utils/clipboard';
import { formatMs } from './typingEngine';

export { copyTextToClipboard };

export type ShareCardOpponent = {
  username: string;
  avatarUrl?: string | null | undefined;
  countryCode?: string | undefined;
  isBot?: boolean | undefined;
};

export type ShareCardParams = {
  variant?: 'solo' | 'match' | 'cup' | 'twist' | undefined;
  username: string;
  avatarUrl?: string | null | undefined;
  countryCode?: string | undefined;
  challengeName: string;
  timeMs: number | null;
  scoreUnit?: 'ms' | 'letters' | undefined;
  lettersCount?: number | undefined;
  accuracyPct?: number | undefined;
  rankToday?: number | null | undefined;
  totalPlayers?: number | undefined;
  streak: number;
  cupWinsCount?: number | undefined;
  bossName?: string | undefined;
  beatBoss?: boolean | undefined;
  ghostsBeaten?: number | undefined;
  ghostsTotal?: number | undefined;
  letterAvgMs?: Record<string, number> | undefined;
  slowestKey?: { letter: string; ms: number } | undefined;
  postNumber: number;
  postUrl?: string | null | undefined;
  timestampMs?: number | undefined;
  theme: 'light' | 'dark';
  // 1v1 specific fields
  won?: boolean | undefined;
  selfScore?: number | undefined;
  oppScore?: number | undefined;
  opponent?: ShareCardOpponent | undefined;
  isRanked?: boolean | undefined;
  eloAfter?: number | undefined;
  eloDelta?: number | undefined;
  rankedMatchesPlayed?: number | undefined;
  customLine?: string | undefined;
};

async function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 1800);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

async function loadSvgFlagImage(code?: string): Promise<HTMLImageElement | null> {
  const raw = getFlagRawSvg(code);
  if (!raw || typeof URL === 'undefined' || typeof Blob === 'undefined') return null;
  const blobUrl = URL.createObjectURL(new Blob([raw], { type: 'image/svg+xml' }));
  try {
    return await loadImageSafe(blobUrl);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawCrown(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  const s = size / 24;
  ctx.beginPath();
  ctx.moveTo(2 * s, 19 * s);
  ctx.lineTo(22 * s, 19 * s);
  ctx.lineTo(20 * s, 7 * s);
  ctx.lineTo(15.5 * s, 12.5 * s);
  ctx.lineTo(12 * s, 5 * s);
  ctx.lineTo(8.5 * s, 12.5 * s);
  ctx.lineTo(4 * s, 7 * s);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2 * s;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.restore();
}

function drawAvatarCircle(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  cx: number,
  cy: number,
  diameter: number,
  ringColor: string,
  isBot = false
) {
  const r = diameter / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
  ctx.fillStyle = ringColor;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();

  if (img) {
    ctx.drawImage(img, cx - r, cy - r, diameter, diameter);
  } else {
    ctx.fillStyle = isBot ? '#475569' : '#FF4500';
    ctx.fillRect(cx - r, cy - r, diameter, diameter);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(cx, cy + diameter * 0.08, diameter * 0.27, diameter * 0.21, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isBot ? '#475569' : '#FF4500';
    ctx.beginPath();
    ctx.arc(cx - diameter * 0.11, cy + diameter * 0.05, diameter * 0.048, 0, Math.PI * 2);
    ctx.arc(cx + diameter * 0.11, cy + diameter * 0.05, diameter * 0.048, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawMiniLogoBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  accent: string,
  accentInk: string,
  small = false
) {
  const w = small ? 68 : 88;
  const h = small ? 38 : 48;
  drawRoundedRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = accent;
  ctx.fill();

  ctx.fillStyle = accentInk;
  ctx.font = `800 ${small ? 20 : 26}px "Geist Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('A→Z', x + w / 2, y + h / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawWrappedCenterText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  startY: number,
  maxWidth: number,
  lineHeight: number
) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);

  ctx.textAlign = 'center';
  lines.slice(0, 3).forEach((line, idx) => {
    ctx.fillText(line, cx, startY + idx * lineHeight);
  });
  ctx.textAlign = 'left';
}

function pickCardTagline(params: ShareCardParams): string {
  if (params.customLine) return params.customLine;
  if (params.variant === 'cup') {
    return 'Daily Cup Champion. Built different.';
  }
  if (params.variant === 'twist') {
    if (params.beatBoss && params.bossName) {
      return `Defeated ${params.bossName} on today’s Twist.`;
    }
    return `Raced ${params.challengeName} on AtoZ.`;
  }
  if (params.variant === 'match') {
    if (params.won) return 'Too fast. Rematch if you dare.';
    return 'Run it back — nobody keeps my crown.';
  }
  if (params.rankToday === 1) return '#1 on today’s board. Come dethrone me.';
  if (params.streak >= 3) return `${params.streak}-day streak active. Don’t blink.`;
  return "Bet you can't beat this.";
}

export function formatLocalCardDate(timestampMs: number = Date.now()): string {
  try {
    const datePart = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(timestampMs));
    const tz = resolveFriendlyTimeZoneName(timestampMs);
    return `${datePart} · ${tz}`;
  } catch {
    return new Date(timestampMs).toISOString().slice(0, 10);
  }
}

export async function renderShareCardBlob(params: ShareCardParams): Promise<Blob> {
  const width = 1080;
  const height = 1350;
  const safe = 44;
  const innerW = width - safe * 2; // 992px
  const cx = width / 2;

  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {
    // Font wait fallback
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D unavailable');
  }

  const dark = params.theme === 'dark';
  const bg = dark ? '#141312' : '#F5F7FF';
  const cardBg = dark ? '#1E1D1B' : '#FFFFFF';
  const subBg = dark ? '#262522' : '#EFF3FC';
  const borderCol = dark ? 'rgba(255,246,235,0.12)' : 'rgba(91,76,255,0.18)';
  const ink = dark ? '#F5F2EB' : '#0F172A';
  const inkMuted = dark ? '#A6A096' : '#475569';
  const accent = dark ? '#EBA87B' : '#5B4CFF';
  const accentInk = dark ? '#1C130C' : '#FFFFFF';
  const winCol = dark ? '#34D399' : '#22C55E';
  const dangerCol = dark ? '#F87171' : '#FF4D6D';
  const goldCol = '#F59E0B';

  // Background fill + subtle dot matrix
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = dark ? 'rgba(245,230,211,0.05)' : 'rgba(91,76,255,0.06)';
  for (let gx = 28; gx < width; gx += 32) {
    for (let gy = 28; gy < height; gy += 32) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle floating alphabet tiles in the backdrop
  const bgTiles = [
    { ch: 'A', x: 118, y: 240, s: 72, rot: -0.22 },
    { ch: 'Q', x: 960, y: 210, s: 68, rot: 0.18 },
    { ch: 'K', x: 112, y: 740, s: 64, rot: 0.14 },
    { ch: 'Z', x: 966, y: 840, s: 78, rot: -0.16 },
    { ch: 'M', x: 130, y: 1160, s: 68, rot: -0.12 },
    { ch: 'X', x: 944, y: 1190, s: 64, rot: 0.21 },
  ];
  for (const t of bgTiles) {
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.rotate(t.rot);
    ctx.globalAlpha = dark ? 0.08 : 0.11;
    drawRoundedRect(ctx, -t.s / 2, -t.s / 2, t.s, t.s, 16);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.font = `800 ${Math.round(t.s * 0.52)}px "Geist Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.ch, 0, 2);
    ctx.restore();
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Main Safe-Area Card Container
  drawRoundedRect(ctx, safe, safe, innerW, height - safe * 2, 36);
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 3;
  ctx.stroke();

  const innerPad = 46;
  const contentX = safe + innerPad;
  const contentW = innerW - innerPad * 2; // 900px

  // 1. Header: AtoZ Logo + Local Timezone Date Pill
  drawMiniLogoBadge(ctx, contentX, safe + 34, accent, accentInk, false);
  ctx.fillStyle = ink;
  ctx.font = '800 32px "Outfit", system-ui, sans-serif';
  ctx.fillText('AtoZ 1v1', contentX + 102, safe + 68);

  const dayText = `Day ${params.postNumber} · ${formatLocalCardDate(params.timestampMs)}`;
  ctx.font = '800 20px "Geist Mono", monospace';
  const dayW = ctx.measureText(dayText).width + 36;
  drawRoundedRect(ctx, contentX + contentW - dayW, safe + 36, dayW, 42, 21);
  ctx.fillStyle = subBg;
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.fillText(dayText, contentX + contentW - dayW + 18, safe + 64);

  // Load images cleanly in parallel
  const [selfAvatarImg, selfFlagImg, oppAvatarImg, oppFlagImg] = await Promise.all([
    params.avatarUrl ? loadImageSafe(params.avatarUrl) : Promise.resolve(null),
    loadSvgFlagImage(params.countryCode),
    params.opponent?.avatarUrl
      ? loadImageSafe(params.opponent.avatarUrl)
      : Promise.resolve(null),
    params.opponent ? loadSvgFlagImage(params.opponent.countryCode) : Promise.resolve(null),
  ]);

  const isMatchVariant = params.variant === 'match' && Boolean(params.opponent);
  let yCursor = safe + 114;

  // 2. Identity Hero (Solo vs 1v1 VS)
  if (isMatchVariant && params.opponent) {
    const leftCx = contentX + 175;
    const rightCx = contentX + contentW - 175;
    const avatarY = yCursor + 72;

    if (params.won) {
      drawCrown(ctx, leftCx, yCursor + 6, 40, goldCol);
    } else if (params.won === false) {
      drawCrown(ctx, rightCx, yCursor + 6, 40, goldCol);
    }

    drawAvatarCircle(
      ctx,
      selfAvatarImg,
      leftCx,
      avatarY,
      116,
      params.won ? goldCol : accent,
      false
    );
    drawAvatarCircle(
      ctx,
      oppAvatarImg,
      rightCx,
      avatarY,
      116,
      params.won === false ? goldCol : borderCol,
      Boolean(params.opponent.isBot)
    );

    ctx.fillStyle = accent;
    ctx.font = '800 30px "Geist Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('VS', cx, avatarY - 10);

    if (params.selfScore !== undefined && params.oppScore !== undefined) {
      const scoreLabel = `${params.selfScore} - ${params.oppScore}`;
      ctx.font = '800 38px "Geist Mono", monospace';
      const sw = ctx.measureText(scoreLabel).width + 40;
      drawRoundedRect(ctx, cx - sw / 2, avatarY + 8, sw, 56, 18);
      ctx.fillStyle = subBg;
      ctx.fill();
      ctx.fillStyle = params.won ? winCol : dangerCol;
      ctx.fillText(scoreLabel, cx, avatarY + 48);
    }

    const labelY = avatarY + 92;
    const drawNameWithFlag = (name: string, centerX: number, flagImg: HTMLImageElement | null) => {
      const handle = name;
      ctx.font = '800 25px "Outfit", system-ui, sans-serif';
      const tw = ctx.measureText(handle).width;
      const fw = flagImg ? 28 : 0;
      const gap = flagImg ? 8 : 0;
      const startX = centerX - (fw + gap + tw) / 2;
      if (flagImg) {
        ctx.drawImage(flagImg, startX, labelY - 19, 28, 21);
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = ink;
      ctx.fillText(handle, startX + fw + gap, labelY);
    };

    drawNameWithFlag(params.username, leftCx, selfFlagImg);
    drawNameWithFlag(params.opponent.username, rightCx, oppFlagImg);
    yCursor = labelY + 48;
  } else {
    const avatarY = yCursor + 66;
    if (params.variant === 'cup') {
      drawCrown(ctx, cx, yCursor - 4, 46, goldCol);
    }
    drawAvatarCircle(
      ctx,
      selfAvatarImg,
      cx,
      avatarY,
      128,
      params.variant === 'cup' ? goldCol : accent,
      false
    );

    const handle = params.username;
    ctx.font = '800 34px "Outfit", system-ui, sans-serif';
    const tw = ctx.measureText(handle).width;
    const fw = selfFlagImg ? 38 : 0;
    const gap = selfFlagImg ? 12 : 0;
    const nameY = avatarY + 102;
    const startX = cx - (fw + gap + tw) / 2;
    if (selfFlagImg) {
      ctx.drawImage(selfFlagImg, startX, nameY - 25, 38, 28);
    }
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    ctx.fillText(handle, startX + fw + gap, nameY);
    yCursor = nameY + 48;
  }

  // 3. Challenge Name
  ctx.textAlign = 'center';
  ctx.fillStyle = accent;
  ctx.font = '800 26px "Geist Mono", monospace';
  ctx.fillText(params.challengeName.toUpperCase(), cx, yCursor);
  yCursor += 30;

  // 4. HUGE Time Hero
  drawRoundedRect(ctx, contentX, yCursor, contentW, 198, 28);
  ctx.fillStyle = subBg;
  ctx.fill();

  const heroValue =
    params.scoreUnit === 'letters' && typeof params.lettersCount === 'number'
      ? `${Math.max(0, Math.round(params.lettersCount))} LETTERS`
      : params.timeMs !== null
        ? formatMs(params.timeMs)
        : isMatchVariant
          ? params.won
            ? 'VICTORY'
            : 'DEFEAT'
          : 'COMPLETE';

  ctx.fillStyle = ink;
  ctx.font = `800 ${heroValue.length > 8 ? 78 : 102}px "Geist Mono", monospace`;
  ctx.fillText(heroValue, cx, yCursor + 122);

  if (params.variant === 'cup') {
    const cupLabel = 'DAILY CUP CHAMPION';
    ctx.font = '800 24px "Geist Mono", monospace';
    const rw = ctx.measureText(cupLabel).width + 44;
    drawRoundedRect(ctx, cx - rw / 2, yCursor + 140, rw, 42, 21);
    ctx.fillStyle = goldCol;
    ctx.fill();
    ctx.fillStyle = '#1C130C';
    ctx.fillText(cupLabel, cx, yCursor + 168);
  } else if (
    isMatchVariant &&
    params.isRanked &&
    params.eloDelta !== undefined &&
    params.eloAfter !== undefined
  ) {
    const matchesPlayed = params.rankedMatchesPlayed ?? 5;
    const tierStr = isPlaced(matchesPlayed)
      ? getTierInfo(params.eloAfter).label
      : formatPlacementLabel(matchesPlayed - 1);
    const signStr = params.eloDelta >= 0 ? `+${params.eloDelta}` : String(params.eloDelta);
    const eloLine = `${signStr} Elo · ${tierStr} (${params.eloAfter})`;
    ctx.fillStyle = params.eloDelta >= 0 ? winCol : dangerCol;
    ctx.font = '800 26px "Geist Mono", monospace';
    ctx.fillText(eloLine, cx, yCursor + 168);
  } else if (params.rankToday !== null && params.rankToday !== undefined) {
    const rankStr = `#${params.rankToday} TODAY`;
    ctx.font = '800 24px "Geist Mono", monospace';
    const rw = ctx.measureText(rankStr).width + 44;
    drawRoundedRect(ctx, cx - rw / 2, yCursor + 140, rw, 42, 21);
    ctx.fillStyle = params.rankToday === 1 ? goldCol : accent;
    ctx.fill();
    ctx.fillStyle = params.rankToday === 1 ? '#1C130C' : accentInk;
    ctx.fillText(rankStr, cx, yCursor + 168);
  }
  yCursor += 224;

  // 5. Row of up to 3 dynamic stat chips
  const chips: Array<{ label: string; value: string }> = [];
  if (params.cupWinsCount !== undefined && params.cupWinsCount > 0) {
    chips.push({ label: 'CUP WINS', value: `🏆 ${params.cupWinsCount}` });
  }
  if (params.bossName) {
    chips.push({ label: 'BOSS', value: params.beatBoss ? 'DEFEATED' : params.bossName });
  }
  if (params.streak > 0) {
    chips.push({ label: 'STREAK', value: `${params.streak}d` });
  }
  if (params.ghostsTotal !== undefined && params.ghostsTotal > 0) {
    chips.push({
      label: 'GHOSTS BEATEN',
      value: `${params.ghostsBeaten ?? 0}/${params.ghostsTotal}`,
    });
  }
  if (params.accuracyPct !== undefined && params.accuracyPct > 0) {
    chips.push({ label: 'ACCURACY', value: `${params.accuracyPct}%` });
  }

  if (chips.length > 0) {
    const gap = 16;
    const chipW = (contentW - gap * (chips.length - 1)) / chips.length;
    chips.forEach((chip, i) => {
      const bx = contentX + i * (chipW + gap);
      drawRoundedRect(ctx, bx, yCursor, chipW, 96, 20);
      ctx.fillStyle = subBg;
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = inkMuted;
      ctx.font = '700 16px "Geist Mono", monospace';
      ctx.fillText(chip.label, bx + chipW / 2, yCursor + 34);

      ctx.fillStyle = ink;
      ctx.font = '800 32px "Geist Mono", monospace';
      ctx.fillText(chip.value, bx + chipW / 2, yCursor + 74);
    });
    yCursor += 118;
  }

  // 6. Mini A-Z Heatmap Strip (when available)
  const letterValues = ALPHABET.map((l) => params.letterAvgMs?.[l] ?? null);
  const validAvgs = letterValues.filter((v): v is number => v !== null && v > 0);
  let resolvedSlowest = params.slowestKey;
  if (!resolvedSlowest && validAvgs.length > 0) {
    let maxVal = -1;
    let maxL = '';
    ALPHABET.forEach((l, i) => {
      const v = letterValues[i];
      if (v !== null && v !== undefined && v > maxVal) {
        maxVal = v;
        maxL = l;
      }
    });
    if (maxL) resolvedSlowest = { letter: maxL, ms: maxVal };
  }

  if (validAvgs.length > 0 || resolvedSlowest) {
    drawRoundedRect(ctx, contentX, yCursor, contentW, 206, 24);
    ctx.fillStyle = subBg;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = inkMuted;
    ctx.font = '700 16px "Geist Mono", monospace';
    ctx.fillText('A–Z KEY HEATMAP', contentX + 24, yCursor + 34);

    if (resolvedSlowest) {
      ctx.textAlign = 'right';
      ctx.fillStyle = dangerCol;
      ctx.font = '800 18px "Geist Mono", monospace';
      ctx.fillText(
        `Slowest: ${resolvedSlowest.letter} (${(resolvedSlowest.ms / 1000).toFixed(2)}s)`,
        contentX + contentW - 24,
        yCursor + 34
      );
    }

    const cols = 13;
    const tileGap = 7;
    const tileSize = Math.floor((contentW - 48 - tileGap * (cols - 1)) / cols);
    const maxAvg = Math.max(300, ...(validAvgs.length > 0 ? validAvgs : [500]));

    ALPHABET.forEach((letter, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const tx = contentX + 24 + col * (tileSize + tileGap);
      const ty = yCursor + 52 + row * (tileSize + 10);
      const msVal = letterValues[idx];
      const isSlowest = resolvedSlowest?.letter === letter;
      const ratio = msVal ? msVal / maxAvg : 0;

      drawRoundedRect(ctx, tx, ty, tileSize, tileSize, 10);
      ctx.fillStyle = isSlowest
        ? dangerCol
        : msVal === null || msVal === undefined
          ? dark
            ? 'rgba(255,255,255,0.06)'
            : 'rgba(15,23,42,0.06)'
          : ratio > 0.72
            ? dark
              ? 'rgba(245,158,11,0.28)'
              : 'rgba(245,158,11,0.25)'
            : dark
              ? 'rgba(52,211,153,0.24)'
              : 'rgba(34,197,94,0.22)';
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isSlowest ? '#FFFFFF' : ink;
      ctx.font = '800 20px "Geist Mono", monospace';
      ctx.fillText(letter, tx + tileSize / 2, ty + tileSize / 2 + 1);
    });

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    yCursor += 226;
  }

  // 7. Tagline cleanly above footer
  const taglineY = Math.max(yCursor + 24, height - safe - 165);
  ctx.fillStyle = ink;
  ctx.font = '700 28px "Outfit", system-ui, sans-serif';
  drawWrappedCenterText(ctx, `“${pickCardTagline(params)}”`, cx, taglineY, contentW - 36, 38);

  // 8. Footer: link + small A->Z mark
  const footerY = height - safe - 58;
  ctx.strokeStyle = borderCol;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(contentX, footerY - 38);
  ctx.lineTo(contentX + contentW, footerY - 38);
  ctx.stroke();

  const footerLink = params.postUrl
    ? params.postUrl.replace(/^https?:\/\/(www\.)?/, '').slice(0, 58)
    : typeof window !== 'undefined' && window.location.host
      ? window.location.host
      : 'atoz-1v1.streamlaughs.workers.dev';
  ctx.textAlign = 'left';
  ctx.fillStyle = inkMuted;
  ctx.font = '800 22px "Outfit", system-ui, sans-serif';
  ctx.fillText(`Beat me on ${footerLink}`, contentX, footerY + 10);

  drawMiniLogoBadge(ctx, contentX + contentW - 68, footerY - 18, accent, accentInk, true);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to generate PNG'));
    }, 'image/png');
  });
}

export function formatShareTextFallback(params: ShareCardParams): string {
  const timePart = params.timeMs !== null ? ` ${formatMs(params.timeMs)}` : '';
  const rankPart =
    params.rankToday !== null && params.rankToday !== undefined ? ` | #${params.rankToday} today` : '';
  const eloPart =
    params.variant === 'match' && params.isRanked && params.eloDelta !== undefined
      ? ` | ${params.eloDelta >= 0 ? `+${params.eloDelta}` : params.eloDelta} Elo`
      : '';
  const streakPart = params.streak > 0 ? ` | 🔥${params.streak}d` : '';
  return `AtoZ Day ${params.postNumber} · ${params.challengeName}${timePart}${rankPart}${eloPart}${streakPart} — Play AtoZ 1v1`;
}

export async function copyShareCardOrText(
  params: ShareCardParams
): Promise<{ mode: 'image' | 'text'; message: string; blob: Blob | null }> {
  let blob: Blob | null = null;
  try {
    blob = await renderShareCardBlob(params);
    if (
      typeof ClipboardItem !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function'
    ) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return { mode: 'image', message: 'Image copied, paste it anywhere', blob };
    }
  } catch {
    // Restricted webviews fall back to text copy cleanly while returning blob for preview
  }

  const text = formatShareTextFallback(params);
  try {
    await navigator.clipboard.writeText(text);
    return { mode: 'text', message: `Copied text: ${text}`, blob };
  } catch {
    return { mode: 'text', message: text, blob };
  }
}
