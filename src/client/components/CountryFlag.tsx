import { useEffect, useState } from 'react';
import { getCountryByCode } from '../../shared/countries';

type FlagEntry = { inner: string; svg: string };
type FlagMap = Record<string, FlagEntry>;

let cachedFlags: FlagMap | null = null;
let inflightLoad: Promise<FlagMap> | null = null;

function loadFlagMap(): Promise<FlagMap> {
  if (cachedFlags) return Promise.resolve(cachedFlags);
  if (!inflightLoad) {
    inflightLoad = import('./flagSvgMap').then((mod) => {
      cachedFlags = mod.BUNDLED_FLAGS;
      return cachedFlags;
    });
  }
  return inflightLoad;
}

type CountryFlagProps = {
  code?: string | null | undefined;
  size?: 'inline' | 'podium' | undefined;
  className?: string | undefined;
};

export function CountryFlag({
  code,
  size = 'inline',
  className = '',
}: CountryFlagProps) {
  const [flags, setFlags] = useState<FlagMap | null>(() => cachedFlags);

  useEffect(() => {
    if (flags) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        void loadFlagMap().then((loaded) => {
          if (!cancelled) setFlags(loaded);
        });
      }, 0);
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [flags]);

  const country = getCountryByCode(code);
  const entry = flags ? flags[country.code] ?? flags['US'] : undefined;
  const width = size === 'podium' ? 20 : 16;
  const height = size === 'podium' ? 15 : 12;

  if (!entry) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-[2px] bg-well font-mono text-[9px] font-bold text-ink-2 ring-1 ring-black/10 dark:ring-white/15 ${className}`}
        style={{ width: `${width}px`, height: `${height}px` }}
        title={country.name}
        role="img"
        aria-label={country.name}
      >
        {country.code}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[2px] ring-1 ring-black/15 shadow-2xs dark:ring-white/20 ${className}`}
      style={{ width: `${width}px`, height: `${height}px` }}
      title={country.name}
      role="img"
      aria-label={country.name}
    >
      <svg
        viewBox="0 0 640 480"
        width={width}
        height={height}
        className="block h-full w-full"
        aria-hidden="true"
        // Safe: static build-time bundled SVGs from local flag-icons package
        dangerouslySetInnerHTML={{ __html: entry.inner }}
      />
    </span>
  );
}
