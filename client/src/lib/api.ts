/**
 * HTTP client of the web app. Every call goes to this server only (C5-NF3).
 * Automatic refreshes send the refresh header: they do not count as activity for the
 * 15-minute timeout and are not written to the access log as a new view (C4-F1, C4-F4).
 */
import { EMBED } from "./embed";

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly code?: string, public readonly data?: Record<string, unknown>) {
    super(message);
  }
}

type AuthListener = (reason: "expired" | "signed-out", message: string) => void;
let authListener: AuthListener | null = null;

/** The app shell listens here to show the sign-in page when the session ends. */
export function onAuthLost(fn: AuthListener) {
  authListener = fn;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH";
  body?: unknown;
  /** Automatic refresh, not a user action. */
  refresh?: boolean;
  signal?: AbortSignal;
}

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.refresh) headers["x-careflow-refresh"] = "1";
  if (EMBED) headers["x-careflow-as"] = EMBED.as;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      credentials: "same-origin",
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "The CareFlow server cannot be reached. Check the network connection.", "offline");
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const message = (data && typeof data.error === "string" && data.error) || `Request failed (${res.status}).`;
    const code = data?.code as string | undefined;
    if (res.status === 401 && (code === "session-expired" || code === "signed-out") && !path.startsWith("/auth/login")) {
      authListener?.(code === "session-expired" ? "expired" : "signed-out", message);
    }
    throw new ApiError(res.status, message, code, data ?? undefined);
  }
  return data as T;
}

export const post = <T>(path: string, body: unknown = {}) => api<T>(path, { method: "POST", body });
export const put = <T>(path: string, body: unknown) => api<T>(path, { method: "PUT", body });
export const patch = <T>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body });

export function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}
