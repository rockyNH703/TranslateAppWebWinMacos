import { DownloadIcon } from "lucide-react";
import { useShellStatus } from "@/hooks/useShellStatus";
import { cn } from "@/lib/utils";
import { DESKTOP_APP_NAME } from "@/platform/platform";

/** Desktop only: the app around the hosted web app is older than this web build needs (src/platform/shell.ts). */
export function UpdateNotice({ className }: { className?: string }) {
  if (useShellStatus() !== "outdated") return null;
  return (
    <p role="status" className={cn("flex items-start gap-2 rounded-md bg-muted px-4 py-2 text-sm", className)}>
      <DownloadIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
      <span>
        <strong className="font-bold">Update {DESKTOP_APP_NAME}.</strong> This version of the app is out of date, so some
        features may not work. Install the latest version.
      </span>
    </p>
  );
}
