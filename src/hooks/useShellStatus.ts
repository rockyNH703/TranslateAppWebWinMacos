import { useQuery } from "@tanstack/react-query";
import { type ShellStatus, shellStatus } from "@/platform/shell";

/** Whether the desktop shell around this page is new enough ("web" in a browser); undefined while it is asked. */
export function useShellStatus(): ShellStatus | undefined {
  return useQuery({ queryKey: ["shell-status"], queryFn: shellStatus, staleTime: Infinity, gcTime: Infinity, retry: false }).data;
}
