/**
 * Copies text with the async Clipboard API (the desktop app shows the hosted https page, a secure context, so the same
 * call works there). Throws when copying is impossible so the caller can tell the user.
 */
export async function copyText(text: string): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error("Clipboard is not available in this browser.");
  await navigator.clipboard.writeText(text);
}
