import { createId } from "@/lib/id";
import { isNonEmptyString, isRecord } from "@/lib/persist";
import {
  type AuthDevice,
  type AuthProviders,
  type AuthService,
  type AuthUser,
  PASSWORD_MAX,
  PASSWORD_MIN,
  type SocialProvider,
} from "@/services/auth/types";
import { AppError } from "@/services/errors";

type TabStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

interface DemoAccount {
  user: AuthUser;
  /** Null for an account created by a Google / Apple sign-in. */
  password: string | null;
  providers: SocialProvider[];
  /** Set by enableTwoFactor; on only once a code confirmed it (user.twoFactorEnabled). */
  twoFactor?: { backupCodes: string[] };
}

/** The open sign-in second step (stands in for the server's signed 2FA cookie). */
interface PendingSecondStep {
  email: string;
  expiresAt: number;
  failures: number;
}

export interface MockAuthOptions {
  latencyMs?: number;
  /**
   * Where the signed-in demo user (never a password) survives a reload of the tab; null keeps it in memory only.
   * Defaults to sessionStorage.
   */
  storage?: TabStorage | null;
  /** A verified account to start with, signed in when `signedIn` is true. */
  account?: { name: string; email: string; password: string; signedIn?: boolean };
  /** The clock (tests move it to check the sign-in lockout). */
  now?: () => number;
  /** Social providers to offer; by default read from `storage` (DEMO_PROVIDERS_KEY), else none. */
  providers?: AuthProviders;
}

/**
 * shortcut: demo mode accepts this one authenticator code instead of computing RFC 6238 from the secret; the live
 * auth service checks real codes. Demo screens say so. Upgrade only if the demo must work with a real authenticator app.
 */
export const DEMO_TOTP_CODE = "123456";
/** e2e turns providers on with sessionStorage "verba.demo-providers" = "google,apple" before the page loads. */
export const DEMO_PROVIDERS_KEY = "verba.demo-providers";

const SESSION_KEY = "verba.demo-session";
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const SESSION_LIFETIME_MS = 7 * DAY_MS;
/** Like the auth service: the second step stays open 10 minutes and allows 5 wrong codes. */
const SECOND_STEP_MS = 10 * MINUTE_MS;
const SECOND_STEP_FAILURES = 5;
/** A passwordless account may delete itself only this soon after signing in. */
const FRESH_SESSION_MS = DAY_MS;
const BACKUP_CODE_COUNT = 10;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PROVIDER_NAMES: Record<SocialProvider, string> = { google: "Google", apple: "Apple" };
/** Like the auth service: 5 failed sign-ins for one email within 15 minutes lock that email until the window passes. */
const LOCKOUT_FAILURES = 5;
const LOCKOUT_WINDOW_MS = 15 * MINUTE_MS;
/** A name part shorter than this is not treated as "contained" (e.g. "al" in many words). */
const MIN_IDENTITY_LENGTH = 3;
// shortcut: a handful of entries stand in for the server's common-password list; demo mode only.
const COMMON_PASSWORDS = new Set([
  "password123",
  "password1234",
  "passw0rd123",
  "1234567890",
  "12345678910",
  "0123456789",
  "qwertyuiop",
  "qwerty12345",
  "1q2w3e4r5t",
  "iloveyou123",
  "letmein123",
  "welcome123",
  "football123",
  "administrator",
]);
/** Other signed-in devices the demo account starts with, so the Devices list has something to sign out. */
const SAMPLE_DEVICES = [
  {
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
    idleMs: 2 * 60 * MINUTE_MS,
  },
  { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:135.0) Gecko/20100101 Firefox/135.0", idleMs: 3 * DAY_MS },
];

function defaultStorage(): TabStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function randomText(length: number, alphabet: string): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), (byte) => alphabet[byte % alphabet.length]).join("");
}

const newBackupCodes = () =>
  Array.from({ length: BACKUP_CODE_COUNT }, () => `${randomText(5, "abcdefghjkmnpqrstuvwxyz23456789")}-${randomText(5, "abcdefghjkmnpqrstuvwxyz23456789")}`);

function readProviders(storage: TabStorage | null): AuthProviders {
  let names: string[] = [];
  try {
    names = (storage?.getItem(DEMO_PROVIDERS_KEY) ?? "").split(",");
  } catch {
    // storage blocked: no providers
  }
  return { google: names.includes("google"), apple: names.includes("apple") };
}

function fail(status: number, code: string, message: string, retryAfterSeconds?: number): never {
  const kind = status === 429 ? "rate-limited" : status === 401 || status === 403 ? "permission-denied" : "invalid-request";
  throw new AppError(kind, message, { status, code, retryAfterSeconds });
}

function readSession(storage: TabStorage | null): AuthUser | null {
  try {
    const value: unknown = JSON.parse(storage?.getItem(SESSION_KEY) ?? "null");
    if (!isRecord(value) || !isNonEmptyString(value.id) || typeof value.name !== "string" || !isNonEmptyString(value.email)) return null;
    return { id: value.id, name: value.name, email: value.email, emailVerified: true, twoFactorEnabled: value.twoFactorEnabled === true };
  } catch {
    return null;
  }
}

/** The server's password policy: length, then the common-password list, then the account's own name or email. */
function checkPassword(password: string, owner?: { name: string; email: string }): void {
  if (password.length < PASSWORD_MIN) fail(400, "PASSWORD_TOO_SHORT", "Password too short");
  if (password.length > PASSWORD_MAX) fail(400, "PASSWORD_TOO_LONG", "Password too long");
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) fail(400, "PASSWORD_TOO_COMMON", "Password is too common");
  const identities = owner ? [owner.email.trim().split("@")[0], owner.name.trim()] : [];
  if (identities.some((part) => part.length >= MIN_IDENTITY_LENGTH && lower.includes(part.toLowerCase()))) {
    fail(400, "PASSWORD_CONTAINS_EMAIL", "Password contains the email or name");
  }
}

/**
 * Demo-mode accounts for offline development and e2e tests: the same rules and error codes as the auth service, no
 * network and no email. Accounts live in memory; only the signed-in user is kept in the tab.
 */
export function createMockAuthService({
  latencyMs = 250,
  storage = defaultStorage(),
  account,
  now = Date.now,
  providers = readProviders(storage),
}: MockAuthOptions = {}): AuthService {
  const accounts = new Map<string, DemoAccount>();
  const failedSignIns = new Map<string, number[]>();
  let session: AuthUser | null = readSession(storage);
  // When this session began (a session restored after a reload counts as new).
  let sessionStartedAt = now();
  let secondStep: PendingSecondStep | null = null;
  // The signed-in user's devices; created on first use for each session.
  let devices: AuthDevice[] = [];

  const key = (email: string) => email.trim().toLowerCase();
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, latencyMs));
  const iso = (time: number) => new Date(time).toISOString();

  function setSession(user: AuthUser | null): void {
    session = user;
    sessionStartedAt = now();
    secondStep = null;
    devices = [];
    try {
      if (user) storage?.setItem(SESSION_KEY, JSON.stringify(user));
      else storage?.removeItem(SESSION_KEY);
    } catch {
      // storage blocked: the in-memory session still works
    }
  }

  function requireSession(): AuthUser {
    if (!session) fail(401, "UNAUTHORIZED", "Unauthorized");
    return session;
  }

  /** The signed-in user's demo account (none for a session restored after a reload: accounts live in memory). */
  function sessionAccount(): DemoAccount | undefined {
    return accounts.get(key(requireSession().email));
  }

  /** The password check of enable / disable / new codes: required when the account has a password. */
  function checkOwnPassword(found: DemoAccount | undefined, password?: string): DemoAccount {
    if (!found || (found.password !== null && found.password !== password)) fail(400, "INVALID_PASSWORD", "Invalid password");
    return found;
  }

  /** Updates the account's user and, when it is the signed-in one, the session too (kept without resetting it). */
  function updateUser(found: DemoAccount, changes: Partial<AuthUser>): void {
    found.user = { ...found.user, ...changes };
    if (session && key(session.email) === key(found.user.email)) {
      session = found.user;
      try {
        storage?.setItem(SESSION_KEY, JSON.stringify(session));
      } catch {
        // storage blocked: the in-memory session still works
      }
    }
  }

  /** Signs in, or opens the second step when two-step verification is on. */
  function startSession(found: DemoAccount): boolean {
    if (!found.user.twoFactorEnabled) {
      setSession(found.user);
      return false;
    }
    setSession(null);
    secondStep = { email: found.user.email, expiresAt: now() + SECOND_STEP_MS, failures: 0 };
    return true;
  }

  /** Runs one answer to the open second step: 401 when none is open, 429 after too many wrong answers. */
  function answerSecondStep(isRight: (found: DemoAccount) => boolean, wrongCode: string): void {
    const step = secondStep;
    if (!step || now() > step.expiresAt) {
      secondStep = null;
      fail(401, "INVALID_TWO_FACTOR_COOKIE", "Invalid two factor cookie");
    }
    if (step.failures >= SECOND_STEP_FAILURES) {
      secondStep = null;
      fail(429, "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", "Too many attempts");
    }
    const found = accounts.get(key(step.email));
    if (!found || !isRight(found)) {
      step.failures += 1;
      fail(401, wrongCode, "Invalid code");
    }
    setSession(found.user);
  }

  function currentDevices(): AuthDevice[] {
    const time = now();
    if (devices.length === 0) {
      const userAgent = typeof navigator === "object" ? navigator.userAgent : null;
      devices = [
        { id: createId(), current: true, createdAt: iso(time), lastActiveAt: iso(time), expiresAt: iso(time + SESSION_LIFETIME_MS), userAgent },
        ...SAMPLE_DEVICES.map((sample) => ({
          id: createId(),
          current: false,
          createdAt: iso(time - sample.idleMs - DAY_MS),
          lastActiveAt: iso(time - sample.idleMs),
          expiresAt: iso(time - sample.idleMs + SESSION_LIFETIME_MS),
          userAgent: sample.userAgent,
        })),
      ];
    }
    devices = devices.map((device) => (device.current ? { ...device, lastActiveAt: iso(time) } : device));
    return devices;
  }

  /** Answers 429 TOO_MANY_ATTEMPTS while the email is locked; returns the failures still inside the window. */
  function checkLockout(email: string): number[] {
    const time = now();
    const recent = (failedSignIns.get(key(email)) ?? []).filter((at) => time - at < LOCKOUT_WINDOW_MS);
    if (recent.length >= LOCKOUT_FAILURES) {
      fail(429, "TOO_MANY_ATTEMPTS", "Too many attempts", Math.ceil((recent[0] + LOCKOUT_WINDOW_MS - time) / 1000));
    }
    return recent;
  }

  // A Google / Apple sign-in reloads the page: bring its demo account back with the restored session.
  const socialUser = /^(google|apple)\.user@example\.com$/.exec(session?.email ?? "");
  if (session && socialUser) accounts.set(session.email, { user: session, password: null, providers: [socialUser[1] as SocialProvider] });

  if (account) {
    const user = { id: createId(), name: account.name, email: account.email, emailVerified: true, twoFactorEnabled: false };
    accounts.set(key(account.email), { user, password: account.password, providers: [] });
    if (account.signedIn) setSession(user);
  }

  return {
    kind: "demo",
    async getSession() {
      await wait();
      return session;
    },
    async signUp({ name, email, password }) {
      await wait();
      checkPassword(password, { name, email });
      if (accounts.has(key(email))) fail(422, "USER_ALREADY_EXISTS", "User already exists");
      accounts.set(key(email), {
        user: { id: createId(), name: name.trim(), email: email.trim(), emailVerified: false, twoFactorEnabled: false },
        password,
        providers: [],
      });
    },
    async signIn({ email, password }) {
      await wait();
      const recent = checkLockout(email);
      const found = accounts.get(key(email));
      if (!found || found.password === null || found.password !== password) {
        failedSignIns.set(key(email), [...recent, now()]);
        fail(401, "INVALID_EMAIL_OR_PASSWORD", "Invalid email or password");
      }
      if (!found.user.emailVerified) fail(403, "EMAIL_NOT_VERIFIED", "Email not verified");
      failedSignIns.delete(key(email));
      return startSession(found) ? { twoFactorRedirect: true, methods: ["totp"] } : { twoFactorRedirect: false };
    },
    async sendVerificationEmail() {
      await wait();
    },
    async requestPasswordReset() {
      await wait();
    },
    async resetPassword(newPassword, token) {
      await wait();
      // The demo has no reset tokens tied to an account, so only the length and common-password rules apply here.
      checkPassword(newPassword);
      // shortcut: demo mode sends no email, so a reset link only exists in tests; "invalid" stands for a bad one.
      if (!token || token === "invalid") fail(400, "INVALID_TOKEN", "Invalid token");
    },
    async signOut() {
      await wait();
      setSession(null);
    },
    async deleteUser(password) {
      await wait();
      const found = session ? accounts.get(key(session.email)) : undefined;
      if (found?.password === null && password === undefined) {
        if (now() - sessionStartedAt > FRESH_SESSION_MS) fail(403, "SESSION_EXPIRED", "Session is not fresh");
      } else if (!found || found.password !== password) fail(400, "INVALID_PASSWORD", "Invalid password");
      accounts.delete(key(found.user.email));
      setSession(null);
    },
    async changePassword(currentPassword, newPassword) {
      await wait();
      const user = requireSession();
      // A session restored after a reload has no demo account behind it (accounts live in memory), like a wrong password.
      const found = accounts.get(key(user.email));
      if (!found || found.password !== currentPassword) fail(400, "INVALID_PASSWORD", "Invalid password");
      checkPassword(newPassword, found.user);
      accounts.set(key(user.email), { ...found, password: newPassword });
      devices = currentDevices().filter((device) => device.current);
    },
    async listDevices() {
      await wait();
      requireSession();
      return [...currentDevices()].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
    },
    async revokeDevice(id) {
      await wait();
      requireSession();
      const target = currentDevices().find((device) => device.id === id);
      if (!target) fail(404, "DEVICE_NOT_FOUND", "Device not found");
      if (target.current) setSession(null);
      else devices = devices.filter((device) => device.id !== id);
    },
    async revokeOtherSessions() {
      await wait();
      requireSession();
      devices = currentDevices().filter((device) => device.current);
    },
    async revokeSessions() {
      await wait();
      requireSession();
      setSession(null);
    },
    async verifyTotp(code, trustDevice) {
      await wait();
      // Signed in without trustDevice: confirms the setup. trustDevice is not modelled (the demo remembers no device).
      if (session && trustDevice === undefined) {
        const found = sessionAccount();
        if (!found?.twoFactor) fail(400, "TWO_FACTOR_NOT_ENABLED", "Two factor isn't enabled");
        if (code !== DEMO_TOTP_CODE) fail(401, "INVALID_CODE", "Invalid code");
        updateUser(found, { twoFactorEnabled: true });
        return;
      }
      answerSecondStep(() => code === DEMO_TOTP_CODE, "INVALID_CODE");
    },
    async verifyBackupCode(code) {
      await wait();
      answerSecondStep((found) => {
        const codes = found.twoFactor?.backupCodes ?? [];
        if (!codes.includes(code.trim())) return false;
        found.twoFactor = { backupCodes: codes.filter((item) => item !== code.trim()) };
        return true;
      }, "INVALID_BACKUP_CODE");
    },
    async enableTwoFactor(password) {
      await wait();
      const found = checkOwnPassword(sessionAccount(), password);
      const backupCodes = newBackupCodes();
      found.twoFactor = { backupCodes };
      updateUser(found, { twoFactorEnabled: false });
      const label = encodeURIComponent(`Verba:${found.user.email}`).replace("%3A", ":");
      return { totpURI: `otpauth://totp/${label}?secret=${randomText(32, BASE32)}&issuer=Verba&digits=6&period=30`, backupCodes };
    },
    async generateBackupCodes(password) {
      await wait();
      const found = checkOwnPassword(sessionAccount(), password);
      if (!found.user.twoFactorEnabled) fail(400, "TWO_FACTOR_NOT_ENABLED", "Two factor isn't enabled");
      found.twoFactor = { backupCodes: newBackupCodes() };
      return found.twoFactor.backupCodes;
    },
    async disableTwoFactor(password) {
      await wait();
      const found = checkOwnPassword(sessionAccount(), password);
      found.twoFactor = undefined;
      updateUser(found, { twoFactorEnabled: false });
    },
    async getProviders() {
      await wait();
      return { ...providers };
    },
    async signInSocial(provider, next) {
      await wait();
      if (!providers[provider]) fail(404, "PROVIDER_NOT_FOUND", "Provider not found");
      // Simulates the round trip to the provider: one demo account per provider, created on first use.
      const email = `${provider}.user@example.com`;
      let found = accounts.get(email);
      if (!found) {
        const user = { id: createId(), name: `${PROVIDER_NAMES[provider]} User`, email, emailVerified: true, twoFactorEnabled: false };
        found = { user, password: null, providers: [provider] };
        accounts.set(email, found);
      }
      return startSession(found) ? `/two-factor?next=${encodeURIComponent(next)}` : next;
    },
    async listAccounts() {
      await wait();
      const found = sessionAccount();
      // A session restored after a reload has no demo account behind it: treat it as the usual password account.
      if (!found) return [{ providerId: "credential" }];
      return [...(found.password === null ? [] : ["credential"]), ...found.providers].map((providerId) => ({ providerId }));
    },
    async desktopHandoff(request) {
      await wait();
      requireSession();
      const query = new URLSearchParams({ code: randomText(32, BASE32), state: request.state });
      if ("port" in request) return `http://127.0.0.1:${request.port}/callback?${query}`;
      return `${window.location.origin}/app/${request.target}-callback?${query}`;
    },
    async demoVerifyEmail(email) {
      await wait();
      const found = accounts.get(key(email));
      if (!found) fail(400, "INVALID_TOKEN", "Invalid token");
      found.user = { ...found.user, emailVerified: true };
      setSession(found.user);
    },
  };
}
