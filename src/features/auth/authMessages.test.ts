import { describe, expect, it } from "vitest";
import { authErrorMessage, validateEmail, validateName, validateNewPassword } from "@/features/auth/authMessages";
import { AppError } from "@/services/errors";

const serverError = (status: number, code?: string, retryAfterSeconds?: number) =>
  new AppError(status === 429 ? "rate-limited" : status >= 500 ? "server" : "invalid-request", "x", { status, code, retryAfterSeconds });

describe("auth error messages", () => {
  it.each([
    ["sign-up", serverError(422, "USER_ALREADY_EXISTS"), /An account with this email already exists/],
    ["sign-up", serverError(400, "PASSWORD_TOO_SHORT"), "Use at least 10 characters."],
    ["sign-up", serverError(400, "PASSWORD_TOO_LONG"), "Use at most 128 characters."],
    ["sign-in", serverError(401, "INVALID_EMAIL_OR_PASSWORD"), /That email and password don't match/],
    ["sign-in", serverError(403, "MISSING_RESPONSE"), "Something went wrong. Try again."],
    ["delete", serverError(400, "INVALID_PASSWORD"), "That password isn't right."],
    ["reset", serverError(400, "INVALID_TOKEN"), /This reset link has expired/],
    ["sign-up", serverError(400, "PASSWORD_TOO_COMMON"), "This password is too common and easy to guess. Choose a different one."],
    ["reset", serverError(400, "PASSWORD_CONTAINS_EMAIL"), "Don't use your name or email address in your password."],
    ["revoke", serverError(404, "DEVICE_NOT_FOUND"), "That device is already signed out."],
    ["sign-in", serverError(429, "TOO_MANY_ATTEMPTS", 900), "Too many sign-in attempts for this email. Try again in 15 minutes."],
    ["sign-in", serverError(429, "TOO_MANY_ATTEMPTS"), "Too many sign-in attempts for this email. Wait a few minutes, then try again."],
    ["sign-in", serverError(429, undefined, 1), "Too many attempts. Try again in 1 second."],
    ["sign-in", serverError(429), "Too many attempts. Wait a minute, then try again."],
    ["sign-in", serverError(503), /Something went wrong on our side/],
    ["sign-in", new AppError("network", "offline"), /Can't reach Verba/],
    ["sign-in", new Error("boom"), "Something went wrong. Try again."],
  ] as const)("%s: %o", (_context, error, expected) => {
    expect(authErrorMessage(error)).toMatch(expected);
  });

  it("never treats a prototype name from the server as a known code", () => {
    expect(authErrorMessage(serverError(400, "constructor"))).toBe("Something went wrong. Try again.");
  });
});

describe("auth field validation", () => {
  it("checks names, emails and new passwords", () => {
    expect(validateName("  ")).toBe("Enter your name.");
    expect(validateName("x".repeat(101))).toBe("Use at most 100 characters.");
    expect(validateName(" Ada ")).toBeNull();
    expect(validateEmail("")).toMatch(/Enter your email address/);
    expect(validateEmail("ada@example")).toBe("Enter a valid email address, like name@example.com.");
    expect(validateEmail(" ada@example.com ")).toBeNull();
    expect(validateNewPassword("123456789")).toMatch(/Use at least 10 characters/);
    expect(validateNewPassword("1234567890")).toBeNull();
    expect(validateNewPassword("x".repeat(129))).toBe("Use at most 128 characters.");
  });
});
