import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';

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
  const [spot, setSpot] = useState({ x: 0, y: 0, active: false });

  const normX = useMotionValue(0);
  const normY = useMotionValue(0);

  const springConfig = { stiffness: 260, damping: 22, mass: 0.6 };
  const rotateX = useSpring(useTransform(normY, [-0.5, 0.5], [tiltMax, -tiltMax]), springConfig);
  const rotateY = useSpring(useTransform(normX, [-0.5, 0.5], [-tiltMax, tiltMax]), springConfig);

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (
      typeof window !== 'undefined' &&
      !window.matchMedia('(hover: hover) and (pointer: fine)').matches
    ) {
      return;
    }
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setSpot({ x, y, active: true });
    normX.set(x / rect.width - 0.5);
    normY.set(y / rect.height - 0.5);
  };

  const handleMouseLeave = () => {
    setSpot((s) => ({ ...s, active: false }));
    normX.set(0);
    normY.set(0);
  };

  return (
    <motion.div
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
      style={{
        rotateX,
        rotateY,
        transformPerspective: 1000,
      }}
      {...(onClick ? { whileTap: { scale: 0.985 } } : {})}
      className={`card relative overflow-hidden rounded-3xl ${
        onClick ? 'cursor-pointer' : ''
      } ${
        featured
          ? 'border-[#5B4CFF]/35 shadow-[0_24px_60px_-14px_rgba(91,76,255,0.22)]'
          : ''
      } ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
        style={{
          opacity: spot.active ? 1 : 0,
          padding: '1.5px',
          background: `radial-gradient(260px circle at ${spot.x}px ${spot.y}px, rgba(${accentRgb}, 0.7), rgba(${accentRgb}, 0.15) 50%, transparent 75%)`,
          WebkitMask:
            'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
        style={{
          opacity: spot.active ? 1 : 0,
          background: `radial-gradient(320px circle at ${spot.x}px ${spot.y}px, rgba(${accentRgb}, 0.08), transparent 68%)`,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
}
