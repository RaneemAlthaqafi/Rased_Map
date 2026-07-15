/**
 * Minimal JWT helpers. We DO NOT verify the signature client-side (that needs
 * the server secret); we only read the `exp` claim for session-expiry UX. The
 * server remains the source of truth — a 401 always wins.
 */
export interface JwtClaims {
  sub?: string;
  email?: string;
  name?: string;
  role?: string;
  exp?: number; // seconds since epoch
  iat?: number;
  [k: string]: unknown;
}

function base64UrlDecode(input: string): string {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  // atob is available in the Hermes/RN runtime; Buffer is the Node/test path.
  const g = globalThis as unknown as {
    atob?: (s: string) => string;
    Buffer?: { from: (s: string, enc: string) => { toString: (enc: string) => string } };
  };
  const binary =
    typeof g.atob === "function"
      ? g.atob(base64)
      : g.Buffer
        ? g.Buffer.from(base64, "base64").toString("binary")
        : base64;
  try {
    return decodeURIComponent(
      binary
        .split("")
        .map((c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .join(""),
    );
  } catch {
    return binary;
  }
}

export function decodeJwt(token: string): JwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    return JSON.parse(base64UrlDecode(parts[1])) as JwtClaims;
  } catch {
    return null;
  }
}

/** ms until expiry; negative if already expired; null if no exp claim. */
export function msUntilExpiry(token: string, now = Date.now()): number | null {
  const claims = decodeJwt(token);
  if (!claims?.exp) return null;
  return claims.exp * 1000 - now;
}

/** Treat tokens within `skewMs` of expiry as expired (preemptive re-login). */
export function isExpired(token: string, skewMs = 60_000, now = Date.now()): boolean {
  const ms = msUntilExpiry(token, now);
  if (ms === null) return false; // no exp → rely on server 401
  return ms <= skewMs;
}
