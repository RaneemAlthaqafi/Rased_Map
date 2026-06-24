import { decodeJwt, isExpired, msUntilExpiry } from "../jwt";

/** Build an unsigned JWT-shaped string with the given payload. */
function makeJwt(payload: Record<string, unknown>): string {
  const b64 = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj)).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.signature`;
}

describe("jwt helpers", () => {
  it("decodes the payload claims", () => {
    const token = makeJwt({ sub: "u1", role: "admin", exp: 1900000000 });
    expect(decodeJwt(token)).toMatchObject({ sub: "u1", role: "admin" });
  });

  it("returns null for a malformed token", () => {
    expect(decodeJwt("not-a-jwt")).toBeNull();
  });

  it("computes ms until expiry", () => {
    const now = 1_000_000_000_000;
    const token = makeJwt({ exp: now / 1000 + 3600 });
    expect(msUntilExpiry(token, now)).toBeCloseTo(3600 * 1000, -2);
  });

  it("treats tokens within the skew window as expired", () => {
    const now = 1_000_000_000_000;
    const almost = makeJwt({ exp: now / 1000 + 30 }); // 30s left, skew 60s
    expect(isExpired(almost, 60_000, now)).toBe(true);

    const fresh = makeJwt({ exp: now / 1000 + 7200 });
    expect(isExpired(fresh, 60_000, now)).toBe(false);
  });

  it("never treats a token without exp as locally expired", () => {
    const token = makeJwt({ sub: "u1" });
    expect(isExpired(token)).toBe(false);
  });
});
