import type { SocialProvider } from "@/services/auth/types";

/** Which provider the tab left for, so a failed return to /sign-in?error=oauth can name it. Tab only, no account data. */
const PROVIDER_KEY = "verba.social-provider";

export const PROVIDER_NAMES: Record<SocialProvider, string> = { google: "Google", apple: "Apple" };

/** Leaves the app for the provider's sign-in page (or, in demo mode, straight back into the app). */
export function startSocialRedirect(provider: SocialProvider, url: string): void {
  try {
    sessionStorage.setItem(PROVIDER_KEY, provider);
  } catch {
    // storage blocked: the error message then names both providers
  }
  window.location.assign(url);
}

/** "Google", "Apple", or "Google or Apple" when the tab doesn't remember which one it left for. */
export function rememberedProviderName(): string {
  try {
    const provider = sessionStorage.getItem(PROVIDER_KEY);
    if (provider === "google" || provider === "apple") return PROVIDER_NAMES[provider];
  } catch {
    // storage blocked
  }
  return "Google or Apple";
}
