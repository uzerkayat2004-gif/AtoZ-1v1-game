export function Logo({ compact = false }: { compact?: boolean | undefined }) {
  return (
    <span className="group inline-flex items-center gap-2 select-none">
      <span
        className={`relative flex items-center rounded-xl border border-[#8E82FF] border-b-[3px] border-b-[#3A2CD4] bg-gradient-to-b from-[#7E70FF] to-[#5B4CFF] font-mono font-extrabold tracking-tight text-white shadow-[0_6px_16px_-3px_rgba(91,76,255,0.45),inset_0_1.5px_0_rgba(255,255,255,0.42)] dark:border-[#F7CBA9] dark:border-b-[#9A5C34] dark:from-[#F2B78E] dark:to-[#E49D70] dark:text-[#1B130C] dark:shadow-[0_6px_16px_-4px_rgba(235,168,123,0.3)] ${
          compact ? 'h-8 px-2 text-xs' : 'h-9 px-2.5 text-[13px]'
        }`}
      >
        A→Z
      </span>
      <span className="flex items-baseline gap-1">
        <span
          className={`font-extrabold tracking-tight text-ink ${
            compact ? 'text-[15px]' : 'text-[17px]'
          }`}
        >
          AtoZ
        </span>
        <span className="rounded-md bg-indigo-500/12 px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-accent dark:bg-[#EBA87B]/18 dark:text-[#F5DFC9]">
          1v1
        </span>
      </span>
    </span>
  );
}
