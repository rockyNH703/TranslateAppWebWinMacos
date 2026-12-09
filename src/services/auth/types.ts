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

export interface AuthClientConfig {
  /** Cloudflare Turnstile site key; empty when no security check is needed (demo mode). */
  turnstileSiteKey: string;
}

/** Password rules of the auth service (Better Auth: minPasswordLength 10, maxPasswordLength 128). */
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/**
 * Accounts (Better Auth at /v1/auth on the same origin). The session lives in an HttpOnly cookie the app never sees;
 * failures are AppErrors carrying the server's `code` (e.g. "EMAIL_NOT_VERIFIED") and `status`.
 * `captcha` is the Turnstile token, sent as `x-captcha-response` when not empty (sign-up, sign-in, resend of the
 * confirmation email, password reset request).
 */
export interface AuthService {
  readonly kind: "live" | "demo";
  clientConfig(): Promise<AuthClientConfig>;
  /** The signed-in user, or null. */
  getSession(): Promise<AuthUser | null>;
  /** Creates the account; no session until the email is confirmed (a confirmation email is sent). */
  signUp(input: SignUpInput, captcha: string): Promise<void>;
  signIn(input: SignInInput, captcha: string): Promise<void>;
  sendVerificationEmail(email: string, captcha: string): Promise<void>;
  /** Always succeeds for a well-formed request, so it never reveals whether an account exists. */
  requestPasswordReset(email: string, captcha: string): Promise<void>;
  resetPassword(newPassword: string, token: string): Promise<void>;
  signOut(): Promise<void>;
  deleteUser(password: string): Promise<void>;
  /** Demo mode only: stands in for the link in the confirmation email (confirms the address and signs in). */
  demoVerifyEmail?(email: string): Promise<void>;
}
