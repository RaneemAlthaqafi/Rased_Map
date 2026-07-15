import Constants from "expo-constants";

import type { ApiErrorBody } from "./types";

/**
 * Resolve the single backend edge base URL. Priority:
 *   1. EXPO_PUBLIC_RASED_API_BASE_URL (bundled at build)
 *   2. expo config `extra.apiBaseUrl` (mirror, for diagnostics)
 * Trailing slashes are trimmed; "/api" is appended by callers via paths.
 */
export function getApiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_RASED_API_BASE_URL;
  const fromExtra = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl;
  const raw = (fromEnv ?? fromExtra ?? "").trim();
  return raw.replace(/\/+$/, "");
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail?: string;
  constructor(status: number, message: string, detail?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
  get isUnauthorized(): boolean {
    return this.status === 401;
  }
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

type TokenGetter = () => Promise<string | null> | string | null;
type UnauthorizedHandler = () => void;

let _getToken: TokenGetter = () => null;
let _onUnauthorized: UnauthorizedHandler = () => {};

/**
 * Wire the client to the auth store. Called once at startup (src/auth) to
 * avoid a static import cycle between client and authStore.
 */
export function configureApiClient(opts: {
  getToken?: TokenGetter;
  onUnauthorized?: UnauthorizedHandler;
}): void {
  if (opts.getToken) _getToken = opts.getToken;
  if (opts.onUnauthorized) _onUnauthorized = opts.onUnauthorized;
}

export interface ApiRequestOptions {
  method?: "GET" | "POST";
  /** JSON body (objects) — ignored when `form` is set. */
  body?: unknown;
  /** multipart/form-data body for uploads. */
  form?: FormData;
  query?: Record<string, string | number | boolean | null | undefined>;
  /** Attach the Bearer token. Default true; set false for /health, /login. */
  auth?: boolean;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: ApiRequestOptions["query"]): string {
  const base = getApiBaseUrl();
  const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue;
    params.append(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

/**
 * Typed fetch against the Rased API. Adds Bearer auth, maps 401 → logout,
 * normalizes errors, and supports cancellation via AbortSignal.
 */
export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { method = "GET", body, form, query, auth = true, signal } = options;

  if (!getApiBaseUrl()) {
    throw new ApiError(0, "EXPO_PUBLIC_RASED_API_BASE_URL is not configured");
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  if (auth) {
    const token = await _getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let payload: BodyInit | undefined;
  if (form) {
    payload = form; // browser/RN sets multipart boundary
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), { method, headers, body: payload, signal });
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    throw new ApiError(0, "network_error", (err as Error)?.message);
  }

  if (res.status === 401) {
    _onUnauthorized();
    throw new ApiError(401, "unauthorized");
  }

  if (!res.ok) {
    let detail: string | undefined;
    try {
      const errBody = (await res.json()) as ApiErrorBody;
      detail = errBody?.detail;
    } catch {
      // non-JSON error body
    }
    throw new ApiError(res.status, `http_${res.status}`, detail);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
