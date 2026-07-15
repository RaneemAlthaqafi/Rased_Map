const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ??
  process.env.NEXT_PUBLIC_RASED_BASE_PATH ??
  ""
).replace(/\/+$/, "");

const TOKEN_KEY = "rased.auth.token";
const USER_KEY = "rased.auth.user";
const LAST_IDENTIFIER_KEY = "rased.auth.last_identifier";

export interface RasedAuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  username?: string;
  port_cd?: number | null;
  allowed_port_cds?: number[] | null;
  scope?: "all" | "port" | string;
  country?: string;
  employee_id?: string;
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

export function saveRasedAuthUser(user: RasedAuthUser): void {
  if (!hasStorage()) return;
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function getLastRasedLoginIdentifier(): string {
  if (!hasStorage()) return "";
  const saved = window.localStorage.getItem(LAST_IDENTIFIER_KEY)?.trim() ?? "";
  return isRememberableEmail(saved) ? saved : "";
}

export function saveLastRasedLoginIdentifier(identifier: string): void {
  if (!hasStorage()) return;
  const cleaned = identifier.trim();
  if (isRememberableEmail(cleaned)) {
    window.localStorage.setItem(LAST_IDENTIFIER_KEY, cleaned);
  } else {
    window.localStorage.removeItem(LAST_IDENTIFIER_KEY);
  }
}

function isRememberableEmail(identifier: string): boolean {
  return /@zatca\.gov\.sa$/i.test(identifier.trim());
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

export async function loginToRased(identifier: string, password: string): Promise<RasedLoginResponse> {
  const loginIdentifier = identifier.trim();
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: loginIdentifier, password }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => res.statusText);
    throw new Error(`Login failed (${res.status}): ${body}`);
  }
  const auth = (await res.json()) as RasedLoginResponse;
  saveRasedAuth(auth);
  saveLastRasedLoginIdentifier(loginIdentifier.includes("@") ? loginIdentifier : auth.user.email || loginIdentifier);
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
  const user = (await res.json()) as RasedAuthUser;
  saveRasedAuthUser(user);
  return user;
}

export function redirectToRasedLogin(): void {
  if (typeof window === "undefined") return;
  window.location.assign(rasedLoginPath());
}
