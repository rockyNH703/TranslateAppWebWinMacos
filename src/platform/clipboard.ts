import { isDesktop } from "@/platform/platform";

/**
 * Copies text with the native clipboard on desktop (works regardless of webview focus rules) and the async
 * Clipboard API on the web. Throws when copying is impossible so the caller can tell the user.
 */
export async function copyText(text: string): Promise<void> {
  if (isDesktop()) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeText(text);
    return;
  }
  if (!navigator.clipboard?.writeText) throw new Error("Clipboard is not available in this browser.");
  await navigator.clipboard.writeText(text);
}
