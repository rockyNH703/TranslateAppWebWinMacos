import { createId } from "@/lib/id";
import { isNonEmptyString, isRecord } from "@/lib/persist";
import { type AuthService, type AuthUser, PASSWORD_MAX, PASSWORD_MIN } from "@/services/auth/types";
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
}

const SESSION_KEY = "verba.demo-session";

function defaultStorage(): TabStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function fail(status: number, code: string, message: string): never {
  const kind = status === 401 || status === 403 ? "permission-denied" : "invalid-request";
  throw new AppError(kind, message, { status, code });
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

/**
 * Demo-mode accounts for offline development and e2e tests: the same rules and error codes as the auth service, no
 * network, no email and no security check. Accounts live in memory; only the signed-in user is kept in the tab.
 */
export function createMockAuthService({ latencyMs = 250, storage = defaultStorage(), account }: MockAuthOptions = {}): AuthService {
  const accounts = new Map<string, DemoAccount>();
  let session: AuthUser | null = readSession(storage);

  const key = (email: string) => email.trim().toLowerCase();
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, latencyMs));

  function setSession(user: AuthUser | null): void {
    session = user;
    try {
      if (user) storage?.setItem(SESSION_KEY, JSON.stringify(user));
      else storage?.removeItem(SESSION_KEY);
    } catch {
      // storage blocked: the in-memory session still works
    }
  }

  function checkPassword(password: string): void {
    if (password.length < PASSWORD_MIN) fail(400, "PASSWORD_TOO_SHORT", "Password too short");
    if (password.length > PASSWORD_MAX) fail(400, "PASSWORD_TOO_LONG", "Password too long");
  }

  if (account) {
    const user = { id: createId(), name: account.name, email: account.email, emailVerified: true };
    accounts.set(key(account.email), { user, password: account.password });
    if (account.signedIn) setSession(user);
  }

  return {
    kind: "demo",
    async clientConfig() {
      await wait();
      return { turnstileSiteKey: "" };
    },
    async getSession() {
      await wait();
      return session;
    },
    async signUp({ name, email, password }) {
      await wait();
      checkPassword(password);
      if (accounts.has(key(email))) fail(422, "USER_ALREADY_EXISTS", "User already exists");
      accounts.set(key(email), { user: { id: createId(), name: name.trim(), email: email.trim(), emailVerified: false }, password });
    },
    async signIn({ email, password }) {
      await wait();
      const found = accounts.get(key(email));
      if (!found || found.password !== password) fail(401, "INVALID_EMAIL_OR_PASSWORD", "Invalid email or password");
      if (!found.user.emailVerified) fail(403, "EMAIL_NOT_VERIFIED", "Email not verified");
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
    async demoVerifyEmail(email) {
      await wait();
      const found = accounts.get(key(email));
      if (!found) fail(400, "INVALID_TOKEN", "Invalid token");
      found.user = { ...found.user, emailVerified: true };
      setSession(found.user);
    },
  };
}
