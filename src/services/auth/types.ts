export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  /** Two-step verification (authenticator app + backup codes) is on. */
  twoFactorEnabled: boolean;
}

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
}

export interface SignInInput {
  email: string;
  password: string;
}

/** A signed-in session of this account ("device"), as GET /v1/auth/devices lists it (newest activity first). */
export interface AuthDevice {
  id: string;
  /** True for the browser making the request. */
  current: boolean;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  userAgent: string | null;
}

/** POST /sign-in/email either signs in, or (two-step verification on) opens a 10-minute second step and no session. */
export type SignInResult = { twoFactorRedirect: false } | { twoFactorRedirect: true; methods: string[] };

/** POST /two-factor/enable: the authenticator secret as an otpauth:// address, and 10 single-use backup codes. */
export interface TwoFactorSetup {
  totpURI: string;
  backupCodes: string[];
}

export type SocialProvider = "google" | "apple";

/** Which social providers the auth service has credentials for (GET /providers). */
export type AuthProviders = Record<SocialProvider, boolean>;

/** One way to sign in to the account (GET /list-accounts): "credential" is the password, else "google" / "apple". */
export interface LinkedAccount {
  providerId: string;
}

/**
 * What /desktop-sign-in hands to the auth service: the app's PKCE challenge and state, and where the code goes: the
 * desktop app's loopback port, or the mobile app's return on this host (`target: "android"`: its App Link,
 * `target: "ios"`: its ASWebAuthenticationSession callback).
 */
export type DesktopHandoffRequest = { challenge: string; state: string } & ({ port: number } | { target: "android" | "ios" });

/** The link the desktop app opens: the hand-off request, and the provider the user picked in the app (if any). */
export type DesktopSignInLink = DesktopHandoffRequest & { provider?: SocialProvider };

/** Password rules of the auth service (Better Auth: minPasswordLength 10, maxPasswordLength 128). */
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/**
 * Accounts (Better Auth at /v1/auth on the same origin). The session lives in an HttpOnly cookie the app never sees;
 * failures are AppErrors carrying the server's `code` (e.g. "EMAIL_NOT_VERIFIED") and `status`.
 * No captcha: the server protects these routes with per-IP rate limits (429 with Retry-After) and verified email.
 */
export interface AuthService {
  readonly kind: "live" | "demo";
  /** The signed-in user, or null. */
  getSession(): Promise<AuthUser | null>;
  /** Creates the account; no session until the email is confirmed (a confirmation email is sent). */
  signUp(input: SignUpInput): Promise<void>;
  signIn(input: SignInInput): Promise<SignInResult>;
  sendVerificationEmail(email: string): Promise<void>;
  /** Always succeeds for a well-formed request, so it never reveals whether an account exists. */
  requestPasswordReset(email: string): Promise<void>;
  resetPassword(newPassword: string, token: string): Promise<void>;
  signOut(): Promise<void>;
  /** Without a password (social-only accounts) the server allows it only within 24 h of signing in (403 SESSION_EXPIRED). */
  deleteUser(password?: string): Promise<void>;
  /** The server always signs out every other device and emails a "password changed" notice; this one stays signed in. */
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  listDevices(): Promise<AuthDevice[]>;
  /** Signs that device out (this browser too, if it is the current one). 404 DEVICE_NOT_FOUND when already gone. */
  revokeDevice(id: string): Promise<void>;
  /** Signs out every device except this one. */
  revokeOtherSessions(): Promise<void>;
  /** Signs out every device, this one included. */
  revokeSessions(): Promise<void>;
  /**
   * Answers the sign-in second step (`trustDevice` given) and signs in, or, signed in without it, confirms the setup and
   * turns two-step verification on.
   */
  verifyTotp(code: string, trustDevice?: boolean): Promise<void>;
  /** Answers the sign-in second step with a single-use backup code and signs in. */
  verifyBackupCode(code: string, trustDevice: boolean): Promise<void>;
  /** Starts the setup (not on until `verifyTotp` confirms a code). The password is required when the account has one. */
  enableTwoFactor(password?: string): Promise<TwoFactorSetup>;
  /** Replaces every backup code; the old ones stop working. */
  generateBackupCodes(password?: string): Promise<string[]>;
  disableTwoFactor(password?: string): Promise<void>;
  getProviders(): Promise<AuthProviders>;
  /** Starts a Google / Apple sign-in that returns to `next` (an app path); resolves with the address to open. */
  signInSocial(provider: SocialProvider, next: string): Promise<string>;
  listAccounts(): Promise<LinkedAccount[]>;
  /**
   * In the browser, signed in: issues a one-time code for the desktop app bound to its challenge and resolves with the
   * app's loopback callback address (`http://127.0.0.1:<port>/callback?code=…&state=…`). 401 when signed out.
   */
  desktopHandoff(request: DesktopHandoffRequest): Promise<string>;
  /** Live only: in the desktop app, trades that code and its PKCE verifier for a session (the cookie is set). */
  exchangeDesktopCode?(code: string, verifier: string): Promise<void>;
  /** Demo mode only: stands in for the link in the confirmation email (confirms the address and signs in). */
  demoVerifyEmail?(email: string): Promise<void>;
}
