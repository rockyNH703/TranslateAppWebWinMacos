/** Random id for local records. crypto.randomUUID exists in every supported webview and browser. */
export function createId(): string {
  return crypto.randomUUID();
}
