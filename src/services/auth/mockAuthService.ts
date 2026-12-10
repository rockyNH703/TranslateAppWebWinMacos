import { createId } from "@/lib/id";
import { isNonEmptyString, isRecord } from "@/lib/persist";
import { type AuthDevice, type AuthService, type AuthUser, PASSWORD_MAX, PASSWORD_MIN } from "@/services/auth/types";
import { AppError } from "@/services/errors";

type TabStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

interface DemoAccount {
  user: AuthUser;
  password: string;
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
}

const SESSION_KEY = "verba.demo-session";
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const SESSION_LIFETIME_MS = 7 * DAY_MS;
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

function fail(status: number, code: string, message: string, retryAfterSeconds?: number): never {
  const kind = status === 429 ? "rate-limited" : status === 401 || status === 403 ? "permission-denied" : "invalid-request";
  throw new AppError(kind, message, { status, code, retryAfterSeconds });
}

function readSession(storage: TabStorage | null): AuthUser | null {
  try {
    const value: unknown = JSON.parse(storage?.getItem(SESSION_KEY) ?? "null");
    if (!isRecord(value) || !isNonEmptyString(value.id) || typeof value.name !== "string" || !isNonEmptyString(value.email)) return null;
    return { id: value.id, name: value.name, email: value.email, emailVerified: true };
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
export function createMockAuthService({ latencyMs = 250, storage = defaultStorage(), account, now = Date.now }: MockAuthOptions = {}): AuthService {
  const accounts = new Map<string, DemoAccount>();
  const failedSignIns = new Map<string, number[]>();
  let session: AuthUser | null = readSession(storage);
  // The signed-in user's devices; created on first use for each session.
  let devices: AuthDevice[] = [];

  const key = (email: string) => email.trim().toLowerCase();
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, latencyMs));
  const iso = (time: number) => new Date(time).toISOString();

  function setSession(user: AuthUser | null): void {
    session = user;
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

  if (account) {
    const user = { id: createId(), name: account.name, email: account.email, emailVerified: true };
    accounts.set(key(account.email), { user, password: account.password });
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
      accounts.set(key(email), { user: { id: createId(), name: name.trim(), email: email.trim(), emailVerified: false }, password });
    },
    async signIn({ email, password }) {
      await wait();
      const recent = checkLockout(email);
      const found = accounts.get(key(email));
      if (!found || found.password !== password) {
        failedSignIns.set(key(email), [...recent, now()]);
        fail(401, "INVALID_EMAIL_OR_PASSWORD", "Invalid email or password");
      }
      if (!found.user.emailVerified) fail(403, "EMAIL_NOT_VERIFIED", "Email not verified");
      failedSignIns.delete(key(email));
      setSession(found.user);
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
      if (!found || found.password !== password) fail(400, "INVALID_PASSWORD", "Invalid password");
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
    async demoVerifyEmail(email) {
      await wait();
      const found = accounts.get(key(email));
      if (!found) fail(400, "INVALID_TOKEN", "Invalid token");
      found.user = { ...found.user, emailVerified: true };
      setSession(found.user);
    },
  };
}
