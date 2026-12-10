import { PASSWORD_MAX, PASSWORD_MIN } from "@/services/auth/types";
import { toAppError } from "@/services/errors";

const NAME_MAX = 100;
// One @, something on both sides, a dot in the domain: the server does the real check.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Server codes (Better Auth) in plain words. Own keys only, so "constructor" from a server is not a code. */
const BY_CODE: Record<string, string> = {
  USER_ALREADY_EXISTS: "An account with this email already exists. Sign in, or reset the password if you forgot it.",
  PASSWORD_TOO_SHORT: `Use at least ${PASSWORD_MIN} characters.`,
  PASSWORD_TOO_LONG: `Use at most ${PASSWORD_MAX} characters.`,
  PASSWORD_TOO_COMMON: "This password is too common and easy to guess. Choose a different one.",
  PASSWORD_CONTAINS_EMAIL: "Don't use your name or email address in your password.",
  DEVICE_NOT_FOUND: "That device is already signed out.",
  INVALID_EMAIL: "Enter a valid email address, like name@example.com.",
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match. Check them and try again.",
  INVALID_PASSWORD: "That password isn't right.",
  INVALID_TOKEN: "This reset link has expired or was already used. Request a new one.",
  EMAIL_NOT_VERIFIED: "Confirm your email first: open the link we sent you.",
  SESSION_EXPIRED: "For your security, sign in again, then delete your account.",
  INVALID_CODE: "That code isn't right. Enter the current 6-digit code from your authenticator app.",
  INVALID_BACKUP_CODE: "That backup code isn't right, or it was already used.",
  INVALID_TWO_FACTOR_COOKIE: "Sign-in timed out. Enter your email and password again.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: "Too many wrong codes. Go back to Sign in and start again.",
  PROVIDER_NOT_FOUND: "That sign-in option isn't available right now. Use your email and password.",
  SESSION_NOT_STORED: "This browser blocked the sign-in cookie. Allow cookies for this site and try again.",
};

function waitText(seconds: number): string {
  if (seconds >= 90) return `${Math.ceil(seconds / 60)} minutes`;
  return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}

/** A specific, plain message for a failed account request. */
export function authErrorMessage(error: unknown): string {
  const appError = toAppError(error);
  if (appError.code === "TOO_MANY_ATTEMPTS") {
    // The per-email sign-in lockout (5 failures in 15 minutes), unlike the per-address rate limit below.
    return appError.retryAfterSeconds
      ? `Too many sign-in attempts for this email. Try again in ${waitText(appError.retryAfterSeconds)}.`
      : "Too many sign-in attempts for this email. Wait a few minutes, then try again.";
  }
  if (appError.code === "ACCOUNT_TEMPORARILY_LOCKED") {
    const wait = appError.retryAfterSeconds ? `in ${waitText(appError.retryAfterSeconds)}` : "later";
    return `Too many wrong codes. Sign-in to this account is paused. Try again ${wait}.`;
  }
  if (appError.code && Object.hasOwn(BY_CODE, appError.code)) return BY_CODE[appError.code];
  switch (appError.kind) {
    case "rate-limited":
      return appError.retryAfterSeconds
        ? `Too many attempts. Try again in ${waitText(appError.retryAfterSeconds)}.`
        : "Too many attempts. Wait a minute, then try again.";
    case "network":
    case "timeout":
    case "unavailable":
      return "Can't reach Verba. Check your connection and try again.";
    case "server":
      return "Something went wrong on our side. Try again in a moment.";
  }
  return "Something went wrong. Try again.";
}

export function validateName(value: string): string | null {
  const name = value.trim();
  if (!name) return "Enter your name.";
  if (name.length > NAME_MAX) return `Use at most ${NAME_MAX} characters.`;
  return null;
}

export function validateEmail(value: string): string | null {
  const email = value.trim();
  if (!email) return "Enter your email address.";
  if (!EMAIL_PATTERN.test(email)) return "Enter a valid email address, like name@example.com.";
  return null;
}

export function validateNewPassword(value: string): string | null {
  if (value.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (value.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  return null;
}

export function validatePassword(value: string, missing = "Enter your password."): string | null {
  return value ? null : missing;
}
