export function Logo({ compact = false }: { compact?: boolean | undefined }) {
  return (
    <span className="group inline-flex items-center gap-2.5 select-none">
      <span
        className={`relative inline-flex shrink-0 overflow-hidden rounded-xl border border-indigo-400/35 bg-[#0F1021] shadow-[0_6px_18px_-4px_rgba(91,76,255,0.5),0_0_0_1px_rgba(56,189,248,0.22)] transition-all duration-300 ease-out group-hover:-translate-y-0.5 group-hover:scale-105 group-hover:shadow-[0_10px_24px_-4px_rgba(56,189,248,0.55),0_0_0_1.5px_rgba(251,191,36,0.45)] ${
          compact ? 'h-8 w-8' : 'h-9 w-9'
        }`}
      >
        <img
          src="/logo-mark.png?v=3"
          alt="AtoZ 1v1"
          width={compact ? 32 : 36}
          height={compact ? 32 : 36}
          className="h-full w-full object-cover"
          decoding="async"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/30 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full"
        />
      </span>
      <span className="flex items-baseline gap-1.5">
        <span
          className={`font-extrabold tracking-tight text-ink transition-colors duration-200 group-hover:text-accent ${
            compact ? 'text-[15px]' : 'text-[18px]'
          }`}
        >
          AtoZ
        </span>
        <span className="rounded-md border border-indigo-400/30 bg-gradient-to-r from-[#5B4CFF]/15 to-[#0EA5E9]/15 px-1.5 py-0.5 font-mono text-[10px] font-extrabold tracking-wider text-accent dark:border-[#F2B78E]/35 dark:from-[#EBA87B]/20 dark:to-[#F59E0B]/15 dark:text-[#F5DFC9]">
          1v1
        </span>
      </span>
    </span>
  );
}
