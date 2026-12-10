export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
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
  signIn(input: SignInInput): Promise<void>;
  sendVerificationEmail(email: string): Promise<void>;
  /** Always succeeds for a well-formed request, so it never reveals whether an account exists. */
  requestPasswordReset(email: string): Promise<void>;
  resetPassword(newPassword: string, token: string): Promise<void>;
  signOut(): Promise<void>;
  deleteUser(password: string): Promise<void>;
  /** The server always signs out every other device and emails a "password changed" notice; this one stays signed in. */
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  listDevices(): Promise<AuthDevice[]>;
  /** Signs that device out (this browser too, if it is the current one). 404 DEVICE_NOT_FOUND when already gone. */
  revokeDevice(id: string): Promise<void>;
  /** Signs out every device except this one. */
  revokeOtherSessions(): Promise<void>;
  /** Signs out every device, this one included. */
  revokeSessions(): Promise<void>;
  /** Demo mode only: stands in for the link in the confirmation email (confirms the address and signs in). */
  demoVerifyEmail?(email: string): Promise<void>;
}
