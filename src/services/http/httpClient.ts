import { AppError, isAbortError } from "@/services/errors";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface HttpRequest {
  /** Path relative to the base URL, starting with "/". */
  path: string;
  method?: HttpMethod;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface HttpClient {
  /** Sends a JSON request and validates the JSON answer with `parse` (external data is never trusted). */
  request<T>(request: HttpRequest, parse: (data: unknown) => T): Promise<T>;
}

export interface HttpClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  defaultTimeoutMs?: number;
  /** Per-request headers such as a short-lived session token. Provider secrets never live in the client. */
  getHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
  /** "include" sends the HttpOnly session cookie, also from the desktop app's own origin. */
  credentials?: RequestCredentials;
}

const DEFAULT_TIMEOUT_MS = 15_000;

/** The error's kind from the status, plus the server's own code (`{code}` or `{error:{code}}`) and Retry-After. */
async function statusError(response: Response): Promise<AppError> {
  const { status } = response;
  let code: string | undefined;
  try {
    const body = (await response.json()) as { code?: unknown; error?: { code?: unknown } } | null;
    const raw = body?.code ?? body?.error?.code;
    if (typeof raw === "string") code = raw;
  } catch {
    // not JSON: the status alone explains it
  }
  const wait = Number(response.headers.get("retry-after") ?? response.headers.get("x-retry-after"));
  const options = { status, code, retryAfterSeconds: Number.isFinite(wait) && wait > 0 ? Math.ceil(wait) : undefined };
  if (status === 429) return new AppError("rate-limited", "Rate limited.", options);
  if (status === 401 || status === 403) return new AppError("permission-denied", "Not authorised.", options);
  if (status >= 500) return new AppError("server", `Server error ${status}.`, options);
  return new AppError("invalid-request", `Request rejected with ${status}.`, options);
}

/** Links an outer signal and a timeout into one controller (AbortSignal.any is missing in Safari 16). */
export function linkSignals(outer: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (outer?.aborted) controller.abort();
  outer?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    didTimeOut: () => timedOut,
    dispose: () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    },
  };
}

export function createHttpClient(options: HttpClientOptions): HttpClient {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const baseUrl = options.baseUrl.replace(/\/+$/, "");

  return {
    async request<T>(request: HttpRequest, parse: (data: unknown) => T): Promise<T> {
      const link = linkSignals(request.signal, request.timeoutMs ?? options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS);
      try {
        const extra = (await options.getHeaders?.()) ?? {};
        const hasBody = request.body !== undefined;
        const response = await fetchImpl(`${baseUrl}${request.path}`, {
          method: request.method ?? (hasBody ? "POST" : "GET"),
          headers: {
            Accept: "application/json",
            ...(hasBody ? { "Content-Type": "application/json" } : {}),
            ...extra,
            ...request.headers,
          },
          body: hasBody ? JSON.stringify(request.body) : undefined,
          signal: link.signal,
          ...(options.credentials ? { credentials: options.credentials } : {}),
        });
        if (!response.ok) throw await statusError(response);

        let data: unknown;
        try {
          data = await response.json();
        } catch (cause) {
          throw new AppError("invalid-response", "Response was not valid JSON.", { cause });
        }
        try {
          return parse(data);
        } catch (cause) {
          throw new AppError("invalid-response", "Response did not match the expected shape.", { cause });
        }
      } catch (error) {
        if (error instanceof AppError) throw error;
        if (isAbortError(error)) {
          throw link.didTimeOut()
            ? new AppError("timeout", "The request timed out.", { cause: error })
            : new AppError("aborted", "The request was cancelled.", { cause: error });
        }
        throw new AppError("network", "The network request failed.", { cause: error });
      } finally {
        link.dispose();
      }
    },
  };
}
