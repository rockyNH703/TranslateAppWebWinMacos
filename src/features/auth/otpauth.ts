const BASE32_SECRET = /^[A-Z2-7]+$/;

/** The base32 secret of an `otpauth://totp/...` address, for typing it into an authenticator app; null if it has none. */
export function secretFromOtpauth(uri: string): string | null {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return null;
  }
  if (url.protocol !== "otpauth:" || url.host.toLowerCase() !== "totp") return null;
  const secret = (url.searchParams.get("secret") ?? "").toUpperCase().replace(/=+$/, "");
  return BASE32_SECRET.test(secret) ? secret : null;
}

/** "123 456" or "123-456" as typed or pasted, down to the digits. */
export const digitsOnly = (value: string): string => value.replace(/[\s-]/g, "");

/** "JBSWY3DPEHPK3PXP" -> "JBSW Y3DP EHPK 3PXP", easier to read and type. */
export function groupSecret(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(" ") ?? "";
}
