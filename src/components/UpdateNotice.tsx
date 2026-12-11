import { useQuery } from "@tanstack/react-query";
import { DownloadIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useShellStatus } from "@/hooks/useShellStatus";
import { cn } from "@/lib/utils";
import { DESKTOP_APP_NAME, os } from "@/platform/platform";
import { canUpdateShell, installShellUpdate, onShellUpdateReady, readyShellUpdate } from "@/platform/shell";

type Install = "idle" | "installing" | "failed" | "latest";

const NOTES: Partial<Record<Install, string>> = {
  failed: "Couldn't update. Check your connection and try again.",
  latest: "No newer version is available yet.",
};

/**
 * Desktop only. A shell update downloaded and verified in the background (src-tauri/src/updater.rs): it installs when
 * the app closes, or now with "Restart now". A shell older than this web build needs (src/platform/shell.ts): "Update
 * now" when the shell can update itself, otherwise how to get the new version.
 */
export function UpdateNotice({ className }: { className?: string }) {
  const status = useShellStatus();
  const updatable = useQuery({ queryKey: ["shell-updatable"], queryFn: canUpdateShell, staleTime: Infinity, gcTime: Infinity, retry: false }).data;
  const [ready, setReady] = useState<string | null>(null);
  const [install, setInstall] = useState<Install>("idle");

  useEffect(() => {
    if (!updatable) return;
    let current = true;
    let unlisten: (() => void) | undefined;
    void readyShellUpdate().then((version) => {
      if (current && version) setReady(version);
    });
    void onShellUpdateReady((version) => {
      if (current) setReady(version);
    }).then((stop) => {
      if (current) unlisten = stop;
      else stop();
    });
    return () => {
      current = false;
      unlisten?.();
    };
  }, [updatable]);

  if (!ready && status !== "outdated") return null;

  const installNow = async () => {
    setInstall("installing");
    try {
      // On success the app closes and reopens on the new version; false: nothing newer was published.
      setInstall((await installShellUpdate()) ? "idle" : "latest");
    } catch (failure) {
      console.error("Couldn't install the app update", failure);
      setInstall("failed");
    }
  };

  const note = NOTES[install];
  return (
    <div role="status" className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-muted px-4 py-2 text-sm", className)}>
      <p className="flex min-w-0 flex-1 basis-64 items-start gap-2">
        <DownloadIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} />
        <span>
          {ready ? (
            <>
              <strong className="font-bold">
                {DESKTOP_APP_NAME} {ready} is ready.
              </strong>{" "}
              {/* On a Mac, closing the window keeps the app running (src-tauri/src/lib.rs). */}
              {os === "macos" ? "It installs when you quit Verba." : "It installs when you close the app."}
            </>
          ) : (
            <>
              <strong className="font-bold">Update {DESKTOP_APP_NAME}.</strong> This version of the app is out of date, so
              some features may not work.{updatable ? "" : " Install the latest version."}
            </>
          )}
          {note && <span className="mt-1 block font-bold">{note}</span>}
        </span>
      </p>
      {updatable && (
        <Button type="button" size="sm" variant="outline" disabled={install === "installing"} onClick={() => void installNow()}>
          {install === "installing" ? "Updating…" : ready ? "Restart now" : "Update now"}
        </Button>
      )}
    </div>
  );
}
