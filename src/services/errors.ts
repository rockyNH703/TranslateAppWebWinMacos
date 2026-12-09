export type AppErrorKind =
  | "network"
  | "timeout"
  | "aborted"
  | "unavailable"
  | "invalid-request"
  | "unsupported-language"
  | "invalid-response"
  | "rate-limited"
  | "server"
  | "permission-denied"
  | "signed-out"
  | "unknown";

interface AppErrorOptions {
  status?: number;
  /** The server's machine-readable code, e.g. "USER_ALREADY_EXISTS" from the auth service. */
  code?: string;
  /** How long the server asked the client to wait (Retry-After), in seconds. */
  retryAfterSeconds?: number;
  cause?: unknown;
}

/** One error type for every service, so the UI can explain failures without knowing the adapter. */
export class AppError extends Error {
  readonly kind: AppErrorKind;
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly retryAfterSeconds: number | undefined;

  constructor(kind: AppErrorKind, message: string, options?: AppErrorOptions) {
    super(message, { cause: options?.cause });
    this.name = "AppError";
    this.kind = kind;
    this.status = options?.status;
    this.code = options?.code;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof AppError) return error.kind === "aborted";
  return error instanceof DOMException && error.name === "AbortError";
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (isAbortError(error)) return new AppError("aborted", "The request was cancelled.", { cause: error });
  if (error instanceof TypeError) return new AppError("network", "The network request failed.", { cause: error });
  if (error instanceof Error) return new AppError("unknown", error.message, { cause: error });
  return new AppError("unknown", "Something went wrong.", { cause: error });
}

const FRIENDLY: Record<AppErrorKind, string> = {
  network: "Can't reach the translation service. Check your connection and try again.",
  timeout: "The translation service took too long to answer. Try again.",
  aborted: "The request was cancelled.",
  unavailable: "The translation service isn't connected yet.",
  "invalid-request": "That request couldn't be translated. Try shorter or different text.",
  "unsupported-language": "That language isn't available for this yet. Pick another language.",
  "invalid-response": "The service sent an answer we couldn't read. Try again.",
  "rate-limited": "Too many requests in a short time. Wait a moment and try again.",
  server: "The translation service had a problem. Try again in a moment.",
  "permission-denied": "Your session couldn't be confirmed. Reload the page and try again.",
  "signed-out": "You're signed out. Sign in again to continue.",
  unknown: "Something went wrong. Try again.",
};

export function userMessageFor(error: unknown): string {
  return FRIENDLY[toAppError(error).kind];
}
