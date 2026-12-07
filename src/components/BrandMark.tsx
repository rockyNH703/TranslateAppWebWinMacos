import { cn } from "@/lib/utils";

interface BrandMarkProps {
  className?: string;
  withName?: boolean;
}

/** Verba's mark: an ink tile with the vermilion corner bracket that introduces every translation. */
export function BrandMark({ className, withName = true }: BrandMarkProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill="#15171a" />
        <path d="M8 14V8h6" fill="none" stroke="#ef4a23" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M11 12.5l5 10 5-10" fill="none" stroke="#f7f4ee" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {withName && <span className="font-heading text-[1.375rem] leading-none font-medium tracking-tight">Verba</span>}
    </span>
  );
}
