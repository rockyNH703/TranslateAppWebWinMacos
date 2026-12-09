import { isNonEmptyString, isRecord } from "@/lib/persist";
import type { AuthClientConfig, AuthService, AuthUser } from "@/services/auth/types";
import { AppError } from "@/services/errors";
import { createHttpClient, type HttpRequest } from "@/services/http/httpClient";

const AUTH_TIMEOUT_MS = 15_000;

const ignoreBody = (): void => undefined;

function parseUser(data: unknown): AuthUser | null {
  if (data === null) return null;
  if (!isRecord(data) || !isRecord(data.user)) throw new Error("not a session");
  const { id, name, email, emailVerified } = data.user;
  if (!isNonEmptyString(id) || typeof name !== "string" || !isNonEmptyString(email)) throw new Error("not a user");
  return { id, name, email, emailVerified: emailVerified === true };
}

function parseConfig(data: unknown): AuthClientConfig {
  if (!isRecord(data) || typeof data.turnstileSiteKey !== "string") throw new Error("not a client config");
  return { turnstileSiteKey: data.turnstileSiteKey };
}

const captchaHeader = (captcha: string): Record<string, string> | undefined =>
  captcha ? { "x-captcha-response": captcha } : undefined;

/**
 * The auth service (Better Auth) at `<baseUrl>/v1/auth`. Every request carries the session cookie (`credentials:
 * "include"`); the app never reads it. A null `baseUrl` (live mode without a valid address) fails closed.
 */
export function createLiveAuthService(baseUrl: string | null, fetchImpl?: typeof fetch): AuthService {
  const http = baseUrl
    ? createHttpClient({ baseUrl: `${baseUrl.replace(/\/+$/, "")}/v1/auth`, fetchImpl, credentials: "include", defaultTimeoutMs: AUTH_TIMEOUT_MS })
    : null;

  function send<T>(request: HttpRequest, parse: (data: unknown) => T): Promise<T> {
    if (!http) return Promise.reject(new AppError("unavailable", "No auth service address is configured."));
    return http.request(request, parse);
  }

  const post = (path: string, body: unknown, captcha = "") =>
    send({ path, method: "POST", body, headers: captchaHeader(captcha) }, ignoreBody);

  return {
    kind: "live",
    clientConfig: () => send({ path: "/client-config" }, parseConfig),
    getSession: () => send({ path: "/get-session" }, parseUser),
    signUp: ({ name, email, password }, captcha) => post("/sign-up/email", { name, email, password, callbackURL: "/" }, captcha),
    signIn: ({ email, password }, captcha) => post("/sign-in/email", { email, password }, captcha),
    sendVerificationEmail: (email, captcha) => post("/send-verification-email", { email, callbackURL: "/" }, captcha),
    requestPasswordReset: (email, captcha) => post("/request-password-reset", { email, redirectTo: "/reset-password" }, captcha),
    resetPassword: (newPassword, token) => post("/reset-password", { newPassword, token }),
    signOut: () => post("/sign-out", {}),
    deleteUser: (password) => post("/delete-user", { password }),
  };
}
