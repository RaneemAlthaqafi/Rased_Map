const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ??
  process.env.NEXT_PUBLIC_RASED_BASE_PATH ??
  ""
).replace(/\/+$/, "");

const TOKEN_KEY = "rased.auth.token";
const USER_KEY = "rased.auth.user";

export interface RasedAuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  last_login_ip?: string;
  last_login_at?: string | null;
}

export interface RasedLoginResponse {
  token: string;
  user: RasedAuthUser;
}

function hasStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getRasedAuthToken(): string | null {
  if (!hasStorage()) return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function getRasedAuthUser(): RasedAuthUser | null {
  if (!hasStorage()) return null;
  const raw = window.localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as RasedAuthUser;
  } catch {
    return null;
  }
}

export function saveRasedAuth(auth: RasedLoginResponse): void {
  if (!hasStorage()) return;
  window.localStorage.setItem(TOKEN_KEY, auth.token);
  window.localStorage.setItem(USER_KEY, JSON.stringify(auth.user));
}

export function clearRasedAuth(): void {
  if (!hasStorage()) return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
}

export function rasedAuthHeaders(): Record<string, string> {
  const token = getRasedAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function rasedLoginPath(): string {
  const basePath = (process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "").replace(/\/+$/, "");
  return `${basePath}/login`;
}

export async function loginToRased(email: string, password: string): Promise<RasedLoginResponse> {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => res.statusText);
    throw new Error(`Login failed (${res.status}): ${body}`);
  }
  const auth = (await res.json()) as RasedLoginResponse;
  saveRasedAuth(auth);
  return auth;
}

export async function fetchRasedMe(): Promise<RasedAuthUser> {
  const res = await fetch(`${API_BASE}/api/auth/me`, {
    headers: rasedAuthHeaders(),
  });
  if (!res.ok) {
    clearRasedAuth();
    const body = await res.text().catch(() => res.statusText);
    throw new Error(`Session check failed (${res.status}): ${body}`);
  }
  return res.json();
}

export function redirectToRasedLogin(): void {
  if (typeof window === "undefined") return;
  window.location.assign(rasedLoginPath());
}
