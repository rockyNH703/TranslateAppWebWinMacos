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
}

const DEFAULT_TIMEOUT_MS = 15_000;

function statusError(status: number): AppError {
  if (status === 429) return new AppError("rate-limited", "Rate limited.", { status });
  if (status === 401 || status === 403) return new AppError("permission-denied", "Not authorised.", { status });
  if (status >= 500) return new AppError("server", `Server error ${status}.`, { status });
  return new AppError("invalid-request", `Request rejected with ${status}.`, { status });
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
        });
        if (!response.ok) throw statusError(response.status);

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
