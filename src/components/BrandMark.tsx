import { cn } from "@/lib/utils";

interface BrandMarkProps {
  className?: string;
  withName?: boolean;
}

/** Verba's mark: an ink tile with the vermilion corner bracket that introduces every translation. */
export function BrandMark({ className, withName = true }: BrandMarkProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0 rounded-[9px] shadow-mark" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="#000000" />
        <path d="M8 14V8h6" fill="none" stroke="#da291c" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M11 12.5l5 10 5-10" fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {withName && <span className="font-heading text-[1.375rem] leading-none font-black tracking-[-0.02em]">Verba</span>}
    </span>
  );
}
