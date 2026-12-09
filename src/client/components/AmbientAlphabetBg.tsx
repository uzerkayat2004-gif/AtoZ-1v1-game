import { useEffect, useRef } from 'react';
import type { ThemeMode } from '../../shared/types';

type AmbientAlphabetBgProps = {
  dimmed?: boolean | undefined;
  hidden?: boolean | undefined;
  theme?: ThemeMode | undefined;
};

type PaletteSwatch = {
  tileFill: string;
  tileBorder: string;
  tileLip: string;
  text: string;
};

const LIGHT_SWATCHES: PaletteSwatch[] = [
  {
    tileFill: 'rgba(238, 242, 255, 0.78)',
    tileBorder: 'rgba(129, 140, 248, 0.42)',
    tileLip: 'rgba(99, 102, 241, 0.35)',
    text: 'rgba(79, 70, 229, 0.55)',
  },
  {
    tileFill: 'rgba(224, 242, 254, 0.78)',
    tileBorder: 'rgba(56, 189, 248, 0.42)',
    tileLip: 'rgba(14, 165, 233, 0.32)',
    text: 'rgba(2, 132, 199, 0.52)',
  },
  {
    tileFill: 'rgba(209, 250, 229, 0.74)',
    tileBorder: 'rgba(52, 211, 153, 0.42)',
    tileLip: 'rgba(16, 185, 129, 0.32)',
    text: 'rgba(5, 150, 105, 0.52)',
  },
  {
    tileFill: 'rgba(255, 228, 234, 0.74)',
    tileBorder: 'rgba(251, 113, 133, 0.42)',
    tileLip: 'rgba(244, 63, 94, 0.32)',
    text: 'rgba(225, 29, 72, 0.5)',
  },
  {
    tileFill: 'rgba(254, 243, 199, 0.78)',
    tileBorder: 'rgba(251, 191, 36, 0.48)',
    tileLip: 'rgba(245, 158, 11, 0.34)',
    text: 'rgba(217, 119, 6, 0.55)',
  },
];

const DARK_SWATCHES: PaletteSwatch[] = [
  {
    tileFill: 'rgba(34, 32, 29, 0.78)',
    tileBorder: 'rgba(235, 168, 123, 0.28)',
    tileLip: 'rgba(15, 14, 13, 0.92)',
    text: 'rgba(235, 168, 123, 0.55)',
  },
  {
    tileFill: 'rgba(33, 31, 28, 0.76)',
    tileBorder: 'rgba(245, 230, 211, 0.2)',
    tileLip: 'rgba(15, 14, 13, 0.92)',
    text: 'rgba(245, 230, 211, 0.48)',
  },
  {
    tileFill: 'rgba(29, 33, 30, 0.74)',
    tileBorder: 'rgba(52, 211, 153, 0.22)',
    tileLip: 'rgba(14, 16, 14, 0.92)',
    text: 'rgba(110, 231, 183, 0.45)',
  },
  {
    tileFill: 'rgba(35, 31, 27, 0.75)',
    tileBorder: 'rgba(217, 155, 102, 0.24)',
    tileLip: 'rgba(15, 14, 12, 0.92)',
    text: 'rgba(228, 182, 140, 0.5)',
  },
  {
    tileFill: 'rgba(32, 30, 28, 0.75)',
    tileBorder: 'rgba(166, 160, 150, 0.18)',
    tileLip: 'rgba(14, 13, 12, 0.92)',
    text: 'rgba(166, 160, 150, 0.45)',
  },
];

type GlyphParticle = {
  char: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  angle: number;
  vAngle: number;
  colorIndex: number;
  flash: number;
};

type Shockwave = {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  rgb: string;
};

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LIGHT_WAVES = ['91, 76, 255', '14, 165, 233', '16, 185, 129', '255, 77, 109'];
const DARK_WAVES = ['235, 168, 123', '245, 230, 211', '52, 211, 153', '217, 155, 102'];

export function AmbientAlphabetBg({
  dimmed = false,
  hidden = false,
  theme = 'light',
}: AmbientAlphabetBgProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeRef = useRef<ThemeMode>(theme);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    if (hidden) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count = Math.min(34, Math.max(18, Math.floor((width * height) / 44000)));
    const glyphs: GlyphParticle[] = Array.from({ length: count }, (_, i) => {
      const z = 0.3 + ((i * 37) % 70) / 100;
      const char = LETTERS[i % 26] ?? 'A';
      return {
        char,
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.32 * z + 0.08 * z,
        vy: -0.18 * z - Math.random() * 0.18 * z,
        z,
        angle: (Math.random() - 0.5) * 0.4,
        vAngle: (Math.random() - 0.5) * 0.0022,
        colorIndex: i % 5,
        flash: 0,
      };
    });

    const shockwaves: Shockwave[] = [];
    const pointer = { x: -9999, y: -9999 };
    let waveIdx = 0;

    const onMove = (e: MouseEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    };
    const onLeave = () => {
      pointer.x = -9999;
      pointer.y = -9999;
    };

    const onKeyPulse = (e: Event) => {
      if (reducedMotion) return;
      const detail = (e as CustomEvent<{ char?: string }>).detail;
      const cx = width * 0.5 + (Math.random() - 0.5) * 240;
      const cy = height * 0.46 + (Math.random() - 0.5) * 120;
      const waves = themeRef.current === 'dark' ? DARK_WAVES : LIGHT_WAVES;
      const rgb = waves[waveIdx++ % waves.length] ?? '91, 76, 255';
      shockwaves.push({
        x: cx,
        y: cy,
        radius: 24,
        maxRadius: Math.min(width, height) * 0.54,
        alpha: 0.42,
        rgb,
      });
      if (shockwaves.length > 5) shockwaves.shift();

      const pressed = detail?.char?.toUpperCase();
      for (const g of glyphs) {
        if (!pressed || g.char === pressed) {
          g.flash = 1;
          g.vy -= 0.6 * g.z;
        }
      }
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('mouseleave', onLeave);
    window.addEventListener('atoz:keypulse', onKeyPulse);

    let rafId = 0;

    const render = () => {
      ctx.clearRect(0, 0, width, height);
      const palette = themeRef.current === 'dark' ? DARK_SWATCHES : LIGHT_SWATCHES;

      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        if (!sw) continue;
        sw.radius += (sw.maxRadius - sw.radius) * 0.065 + 4;
        sw.alpha *= 0.94;

        ctx.save();
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${sw.rgb}, ${sw.alpha.toFixed(3)})`;
        ctx.lineWidth = 1.75;
        ctx.stroke();
        ctx.restore();

        if (sw.alpha < 0.012 || sw.radius >= sw.maxRadius) {
          shockwaves.splice(i, 1);
        }
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (const g of glyphs) {
        if (!reducedMotion) {
          const dx = g.x - pointer.x;
          const dy = g.y - pointer.y;
          const distSq = dx * dx + dy * dy;
          const radius = 160;
          if (distSq > 1 && distSq < radius * radius) {
            const dist = Math.sqrt(distSq);
            const force = ((radius - dist) / radius) * 0.6 * g.z;
            g.x += (dx / dist) * force * 4.2;
            g.y += (dy / dist) * force * 4.2;
          }

          g.x += g.vx;
          g.y += g.vy;
          g.angle += g.vAngle;

          const baseVy = -0.22 * g.z;
          g.vy += (baseVy - g.vy) * 0.03;

          if (g.flash > 0.01) g.flash *= 0.92;
          else g.flash = 0;

          const pad = 80;
          if (g.y < -pad) {
            g.y = height + pad;
            g.x = Math.random() * width;
          }
          if (g.x > width + pad) g.x = -pad;
          if (g.x < -pad) g.x = width + pad;
        }

        const swatch = palette[g.colorIndex] ?? palette[0]!;
        const scale = 1 + g.flash * 0.25;
        const size = Math.round((18 + g.z * 26) * scale);
        const boxSize = size * 1.65;
        const half = boxSize / 2;
        const r = Math.max(8, 12 * g.z);

        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.rotate(g.angle);
        ctx.globalAlpha = Math.min(0.92, 0.3 + g.z * 0.42 + g.flash * 0.32);

        ctx.beginPath();
        ctx.roundRect(-half, -half + 3, boxSize, boxSize, r);
        ctx.fillStyle = swatch.tileLip;
        ctx.fill();

        ctx.beginPath();
        ctx.roundRect(-half, -half, boxSize, boxSize, r);
        ctx.fillStyle = swatch.tileFill;
        ctx.fill();
        ctx.strokeStyle = swatch.tileBorder;
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.font = `700 ${size}px "Geist Mono", monospace`;
        ctx.fillStyle = swatch.text;
        ctx.fillText(g.char, 0, 1);

        ctx.restore();
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(render);
      }
    };

    render();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('atoz:keypulse', onKeyPulse);
    };
  }, [hidden]);

  if (hidden) return null;

  const isDark = theme === 'dark';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden select-none transition-opacity duration-500 ${
        dimmed ? 'opacity-45' : 'opacity-100'
      }`}
    >
      <div
        className="absolute left-1/2 -top-[24%] h-[600px] w-[920px] -translate-x-1/2 rounded-full blur-[150px]"
        style={{
          background: isDark
            ? 'radial-gradient(ellipse, rgba(235, 168, 123, 0.08) 0%, rgba(245, 230, 211, 0.03) 48%, transparent 72%)'
            : 'radial-gradient(ellipse, rgba(99, 102, 241, 0.18) 0%, rgba(56, 189, 248, 0.14) 45%, transparent 72%)',
        }}
      />
      {!isDark && (
        <>
          <div
            className="absolute -left-[10%] top-[12%] h-[540px] w-[540px] rounded-full blur-[140px]"
            style={{
              background: 'radial-gradient(circle, rgba(99, 102, 241, 0.16) 0%, transparent 70%)',
            }}
          />
          <div
            className="absolute -right-[8%] top-[8%] h-[520px] w-[520px] rounded-full blur-[140px]"
            style={{
              background: 'radial-gradient(circle, rgba(56, 189, 248, 0.18) 0%, transparent 70%)',
            }}
          />
          <div
            className="absolute bottom-[-18%] left-[20%] h-[580px] w-[620px] rounded-full blur-[150px]"
            style={{
              background: 'radial-gradient(circle, rgba(52, 211, 153, 0.15) 0%, transparent 72%)',
            }}
          />
        </>
      )}

      <canvas
        ref={canvasRef}
        className="absolute inset-0"
        style={{
          maskImage:
            'radial-gradient(ellipse 95% 88% at 50% 48%, rgba(0,0,0,0.95) 35%, rgba(0,0,0,0.4) 85%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 95% 88% at 50% 48%, rgba(0,0,0,0.95) 35%, rgba(0,0,0,0.4) 85%, transparent 100%)',
        }}
      />
    </div>
  );
}
