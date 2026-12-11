import { isNonEmptyString, isRecord } from "@/lib/persist";
import type { AuthDevice, AuthProviders, AuthService, AuthUser, LinkedAccount, SignInResult, TwoFactorSetup } from "@/services/auth/types";
import { AppError } from "@/services/errors";
import { createHttpClient, type HttpRequest } from "@/services/http/httpClient";

const AUTH_TIMEOUT_MS = 15_000;

const ignoreBody = (): void => undefined;
/** Where a failed Google / Apple sign-in comes back to (the sign-in screen explains it). */
export const SOCIAL_ERROR_PATH = "/sign-in?error=oauth";

/** `{password}` only when there is one: accounts without a password send `{}`. */
const withPassword = (password?: string) => (password === undefined ? {} : { password });

function parseSignIn(data: unknown): SignInResult {
  if (!isRecord(data) || data.twoFactorRedirect !== true) return { twoFactorRedirect: false };
  const methods = Array.isArray(data.twoFactorMethods) ? data.twoFactorMethods.filter(isNonEmptyString) : [];
  return { twoFactorRedirect: true, methods: methods.length ? methods : ["totp"] };
}

function parseCodes(data: unknown): string[] {
  if (!isRecord(data) || !Array.isArray(data.backupCodes) || !data.backupCodes.every(isNonEmptyString)) throw new Error("not backup codes");
  return data.backupCodes;
}

function parseSetup(data: unknown): TwoFactorSetup {
  if (!isRecord(data) || typeof data.totpURI !== "string" || !data.totpURI.startsWith("otpauth://totp/")) throw new Error("not a setup");
  return { totpURI: data.totpURI, backupCodes: parseCodes(data) };
}

const parseProviders = (data: unknown): AuthProviders => ({
  google: isRecord(data) && data.google === true,
  apple: isRecord(data) && data.apple === true,
});

/** The provider's authorize address: absolute https (or http for a local auth service), never another scheme. */
function parseSocial(data: unknown): string {
  if (!isRecord(data) || typeof data.url !== "string" || !/^https?:\/\//i.test(data.url)) throw new Error("not a sign-in address");
  return data.url;
}

function parseAccounts(data: unknown): LinkedAccount[] {
  if (!Array.isArray(data)) throw new Error("not an account list");
  return data.map((item: unknown) => {
    if (!isRecord(item) || !isNonEmptyString(item.providerId)) throw new Error("not an account");
    return { providerId: item.providerId };
  });
}

/** The app's callback address (loopback, Android App Link or iOS callback); the /desktop-sign-in page checks it before following it. */
function parseRedirect(data: unknown): string {
  if (!isRecord(data) || typeof data.redirect !== "string") throw new Error("not a redirect");
  return data.redirect;
}

function parseUser(data: unknown): AuthUser | null {
  if (data === null) return null;
  if (!isRecord(data) || !isRecord(data.user)) throw new Error("not a session");
  const { id, name, email, emailVerified } = data.user;
  if (!isNonEmptyString(id) || typeof name !== "string" || !isNonEmptyString(email)) throw new Error("not a user");
  return { id, name, email, emailVerified: emailVerified === true, twoFactorEnabled: data.user.twoFactorEnabled === true };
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
    signIn: ({ email, password }) => send({ path: "/sign-in/email", method: "POST", body: { email, password } }, parseSignIn),
    sendVerificationEmail: (email) => post("/send-verification-email", { email, callbackURL: "/" }),
    requestPasswordReset: (email) => post("/request-password-reset", { email, redirectTo: "/reset-password" }),
    resetPassword: (newPassword, token) => post("/reset-password", { newPassword, token }),
    signOut: () => post("/sign-out", {}),
    deleteUser: (password) => post("/delete-user", withPassword(password)),
    changePassword: (currentPassword, newPassword) => post("/change-password", { currentPassword, newPassword }),
    listDevices: () => send({ path: "/devices" }, parseDevices),
    revokeDevice: (id) => post("/devices/revoke", { id }),
    revokeOtherSessions: () => post("/revoke-other-sessions", {}),
    revokeSessions: () => post("/revoke-sessions", {}),
    verifyTotp: (code, trustDevice) => post("/two-factor/verify-totp", trustDevice === undefined ? { code } : { code, trustDevice }),
    verifyBackupCode: (code, trustDevice) => post("/two-factor/verify-backup-code", { code, trustDevice }),
    enableTwoFactor: (password) => send({ path: "/two-factor/enable", method: "POST", body: withPassword(password) }, parseSetup),
    generateBackupCodes: (password) => send({ path: "/two-factor/generate-backup-codes", method: "POST", body: withPassword(password) }, parseCodes),
    disableTwoFactor: (password) => post("/two-factor/disable", withPassword(password)),
    getProviders: () => send({ path: "/providers" }, parseProviders),
    signInSocial: (provider, next) =>
      send(
        {
          path: "/sign-in/social",
          method: "POST",
          body: { provider, callbackURL: next, errorCallbackURL: SOCIAL_ERROR_PATH, newUserCallbackURL: next },
        },
        parseSocial,
      ),
    listAccounts: () => send({ path: "/list-accounts" }, parseAccounts),
    desktopHandoff: (request) => send({ path: "/desktop/handoff", method: "POST", body: request }, parseRedirect),
    exchangeDesktopCode: (code, verifier) => post("/desktop/exchange", { code, verifier }),
  };
}
