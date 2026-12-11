const WORDMARK_LETTERS: Array<{ ch: string; delay: string; accent?: boolean }> = [
  { ch: 'A', delay: 'delay-[0ms]' },
  { ch: 't', delay: 'delay-[45ms]' },
  { ch: 'o', delay: 'delay-[90ms]' },
  { ch: 'Z', delay: 'delay-[135ms]', accent: true },
];

export function Logo({ compact = false }: { compact?: boolean | undefined }) {
  return (
    <span className="group inline-flex items-center gap-2.5 select-none">
      <span
        className={`relative inline-flex shrink-0 overflow-hidden rounded-xl border border-indigo-400/45 bg-[#5B4CFF] shadow-[0_6px_18px_-4px_rgba(91,76,255,0.55),0_0_0_1px_rgba(255,255,255,0.22)] transition-all duration-300 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 group-hover:-rotate-3 group-hover:shadow-[0_12px_24px_-4px_rgba(91,76,255,0.6),0_0_0_1.5px_rgba(255,158,100,0.65)] dark:border-[#F2B78E]/40 dark:shadow-[0_6px_18px_-4px_rgba(91,76,255,0.45),0_0_0_1px_rgba(242,183,142,0.28)] ${
          compact ? 'h-8 w-8' : 'h-9 w-9'
        }`}
      >
        <img
          src="/logo-mark.png?v=5"
          alt="AtoZ 1v1"
          width={compact ? 32 : 36}
          height={compact ? 32 : 36}
          className="h-full w-full object-cover"
          decoding="async"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/35 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full"
        />
      </span>
      <span className="flex items-baseline gap-1.5">
        <span
          className={`inline-flex font-black tracking-tight text-ink ${
            compact ? 'text-[16px]' : 'text-[19px]'
          }`}
        >
          {WORDMARK_LETTERS.map((item) => (
            <span
              key={item.ch}
              className={`inline-block transition-transform duration-200 ease-out group-hover:-translate-y-0.5 ${item.delay} ${
                item.accent
                  ? 'bg-gradient-to-r from-[#5B4CFF] to-[#F97316] bg-clip-text text-transparent dark:from-[#EBA87B] dark:to-[#FFD166]'
                  : ''
              }`}
            >
              {item.ch}
            </span>
          ))}
        </span>
        <span className="rounded-md border border-indigo-400/35 bg-gradient-to-r from-[#5B4CFF]/14 to-[#FF9E64]/18 px-1.5 py-0.5 font-mono text-[10px] font-extrabold tracking-wider text-accent transition-transform duration-200 group-hover:scale-105 dark:border-[#F2B78E]/35 dark:from-[#EBA87B]/20 dark:to-[#FFD166]/15 dark:text-[#F5DFC9]">
          1v1
        </span>
      </span>
    </span>
  );
}
