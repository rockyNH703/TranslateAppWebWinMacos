export const SIGN_IN_PATH = "/sign-in";

/** Screens for signed-out visitors; every other screen needs a session. */
export const AUTH_PATHS: readonly string[] = [SIGN_IN_PATH, "/sign-up", "/check-email", "/forgot-password", "/reset-password", "/two-factor"];

export function isAuthPath(path: string): boolean {
  return AUTH_PATHS.includes(path);
}

const LINK_ERROR = /^[A-Z_]{1,40}$/;
const PLACEHOLDER_ORIGIN = "https://verba.invalid";

/**
 * Where the guard sends a signed-out visitor: Sign in, remembering the screen they asked for (`next`) and passing on
 * the error of a confirmation link that came back to it (e.g. "/?error=INVALID_TOKEN").
 */
export function signInPathFor(path: string, search: string): string {
  const params = new URLSearchParams();
  if (path !== "/") params.set("next", path);
  const error = linkErrorFrom(search);
  if (error) params.set("error", error);
  const query = params.toString();
  return query ? `${SIGN_IN_PATH}?${query}` : SIGN_IN_PATH;
}

/**
 * The `next` screen after sign-in: a path inside this app only (never "//other.site" or an auth screen), with its
 * query (the desktop sign-in page carries its port, challenge and state there).
 */
export function safeNext(search: string): string {
  const next = new URLSearchParams(search).get("next");
  if (!next?.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  try {
    const url = new URL(next, PLACEHOLDER_ORIGIN);
    // "/.//x" normalises to the path "//x", which the router would treat as another site.
    if (url.origin !== PLACEHOLDER_ORIGIN || url.pathname.startsWith("//") || isAuthPath(url.pathname)) return "/";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/";
  }
}

/** True when a Google / Apple sign-in came back to /sign-in?error=oauth (the provider's own error text is never shown). */
export function socialErrorFrom(search: string): boolean {
  return new URLSearchParams(search).getAll("error").includes("oauth");
}

/** "?next=/settings" for the screen after sign-in, or "" for the home screen. */
export function nextQuery(search: string): string {
  const next = safeNext(search);
  return next === "/" ? "" : `?${new URLSearchParams({ next })}`;
}

/** The error a confirmation or reset link came back with, if it looks like one. */
export function linkErrorFrom(search: string): string | null {
  const error = new URLSearchParams(search).get("error");
  return error && LINK_ERROR.test(error) ? error : null;
}
