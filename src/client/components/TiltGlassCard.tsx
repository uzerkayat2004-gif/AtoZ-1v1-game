import { useEffect, useRef, type CSSProperties, type MouseEvent, type ReactNode } from 'react';

interface TiltGlassCardProps {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  featured?: boolean;
  accentRgb?: string;
  tiltMax?: number;
}

export function TiltGlassCard({
  children,
  className = '',
  onClick,
  featured = false,
  accentRgb = '91, 76, 255',
  tiltMax = 5,
}: TiltGlassCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const finePointerRef = useRef(false);
  const rafRef = useRef<number>(0);
  const latestMouseRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    finePointerRef.current = mq.matches;
    const onChange = (ev: MediaQueryListEvent) => {
      finePointerRef.current = ev.matches;
    };
    mq.addEventListener('change', onChange);
    return () => {
      mq.removeEventListener('change', onChange);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!finePointerRef.current) return;
    latestMouseRef.current = { x: e.clientX, y: e.clientY };
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      const el = ref.current;
      const pos = latestMouseRef.current;
      if (!el || !pos) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = pos.x - rect.left;
      const y = pos.y - rect.top;
      const rx = ((0.5 - y / rect.height) * 2 * tiltMax).toFixed(2);
      const ry = (((x / rect.width) - 0.5) * 2 * tiltMax).toFixed(2);
      el.style.setProperty('--mx', `${x.toFixed(1)}px`);
      el.style.setProperty('--my', `${y.toFixed(1)}px`);
      el.style.setProperty('--spot-opacity', '1');
      el.style.transition = 'transform 70ms linear';
      el.style.transform = `perspective(1000px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    });
  };

  const handleMouseLeave = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    latestMouseRef.current = null;
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--spot-opacity', '0');
    el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
    el.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg)';
  };

  return (
    <div
      ref={ref}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{ '--spot-opacity': '0' } as CSSProperties}
      className={`card relative overflow-hidden rounded-3xl ${
        onClick ? 'cursor-pointer active:scale-[0.985]' : ''
      } ${
        featured
          ? 'border-[#5B4CFF]/35 shadow-[0_24px_60px_-14px_rgba(91,76,255,0.22)]'
          : ''
      } ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200"
        style={{
          opacity: 'var(--spot-opacity, 0)',
          padding: '1.5px',
          background: `radial-gradient(260px circle at var(--mx, 50%) var(--my, 50%), rgba(${accentRgb}, 0.7), rgba(${accentRgb}, 0.15) 50%, transparent 75%)`,
          WebkitMask:
            'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200"
        style={{
          opacity: 'var(--spot-opacity, 0)',
          background: `radial-gradient(320px circle at var(--mx, 50%) var(--my, 50%), rgba(${accentRgb}, 0.08), transparent 68%)`,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}
