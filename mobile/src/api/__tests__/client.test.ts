import { ApiError, apiFetch, configureApiClient, getApiBaseUrl } from "../client";

const BASE = "https://api.test";

describe("api client", () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_RASED_API_BASE_URL = BASE;
    configureApiClient({ getToken: () => "tok-123", onUnauthorized: jest.fn() });
    (global as any).fetch = jest.fn();
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it("builds the URL from base + path and trims trailing slash", () => {
    process.env.EXPO_PUBLIC_RASED_API_BASE_URL = "https://api.test/";
    expect(getApiBaseUrl()).toBe("https://api.test");
  });

  it("attaches the Bearer token on authenticated calls", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, status: 200, json: async () => ({ rows: 1 }) });
    await apiFetch("/api/ports/summary");
    const [, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(init.headers.Authorization).toBe("Bearer tok-123");
  });

  it("omits the token when auth:false (health/login)", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, status: 200, json: async () => ({ status: "ok" }) });
    await apiFetch("/api/health", { auth: false });
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe(`${BASE}/api/health`);
    expect(init.headers.Authorization).toBeUndefined();
  });

  it("serializes query params", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true, status: 200, json: async () => [] });
    await apiFetch("/api/forecast", { query: { port_cd: 31, group: 1, missing: undefined } });
    const [url] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toContain("port_cd=31");
    expect(url).toContain("group=1");
    expect(url).not.toContain("missing");
  });

  it("maps 401 to ApiError and invokes the unauthorized handler", async () => {
    const onUnauthorized = jest.fn();
    configureApiClient({ getToken: () => "tok", onUnauthorized });
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, json: async () => ({ detail: "no" }) });
    await expect(apiFetch("/api/ports")).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("surfaces the error detail on non-2xx", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ detail: "Schema mismatch" }),
    });
    await expect(apiFetch("/api/upload", { method: "POST", body: {} })).rejects.toMatchObject({
      status: 400,
      detail: "Schema mismatch",
    });
  });

  it("wraps network failures as a status-0 ApiError", async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error("boom"));
    const err: unknown = await apiFetch("/api/ports").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).isNetwork).toBe(true);
  });

  it("throws when no base URL is configured", async () => {
    process.env.EXPO_PUBLIC_RASED_API_BASE_URL = "";
    await expect(apiFetch("/api/health", { auth: false })).rejects.toBeInstanceOf(ApiError);
  });
});
