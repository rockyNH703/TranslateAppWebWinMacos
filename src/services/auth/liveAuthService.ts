import { isNonEmptyString, isRecord } from "@/lib/persist";
import type { AuthDevice, AuthService, AuthUser } from "@/services/auth/types";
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

function parseDevices(data: unknown): AuthDevice[] {
  if (!isRecord(data) || !Array.isArray(data.devices)) throw new Error("not a device list");
  return data.devices.map((item: unknown) => {
    if (!isRecord(item)) throw new Error("not a device");
    const { id, current, createdAt, lastActiveAt, expiresAt, userAgent } = item;
    if (!isNonEmptyString(id) || typeof current !== "boolean") throw new Error("not a device");
    if (typeof createdAt !== "string" || typeof lastActiveAt !== "string" || typeof expiresAt !== "string") throw new Error("not a device");
    if (userAgent !== null && typeof userAgent !== "string") throw new Error("not a device");
    return { id, current, createdAt, lastActiveAt, expiresAt, userAgent };
  });
}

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

  const post = (path: string, body: unknown) => send({ path, method: "POST", body }, ignoreBody);

  return {
    kind: "live",
    getSession: () => send({ path: "/get-session" }, parseUser),
    signUp: ({ name, email, password }) => post("/sign-up/email", { name, email, password, callbackURL: "/" }),
    signIn: ({ email, password }) => post("/sign-in/email", { email, password }),
    sendVerificationEmail: (email) => post("/send-verification-email", { email, callbackURL: "/" }),
    requestPasswordReset: (email) => post("/request-password-reset", { email, redirectTo: "/reset-password" }),
    resetPassword: (newPassword, token) => post("/reset-password", { newPassword, token }),
    signOut: () => post("/sign-out", {}),
    deleteUser: (password) => post("/delete-user", { password }),
    changePassword: (currentPassword, newPassword) => post("/change-password", { currentPassword, newPassword }),
    listDevices: () => send({ path: "/devices" }, parseDevices),
    revokeDevice: (id) => post("/devices/revoke", { id }),
    revokeOtherSessions: () => post("/revoke-other-sessions", {}),
    revokeSessions: () => post("/revoke-sessions", {}),
  };
}
