import type { DataStatus } from "@/api/types";
import { deriveFreshness, newestModified } from "../freshness";

function status(lastModified: string | null, anyLoaded = true): DataStatus {
  const channel = { loaded: !!lastModified, rows: 1, last_modified: lastModified, source: "f.csv" };
  return {
    status: "ok",
    data_version: "abc123",
    server_time: "2026-06-01T00:00:00Z",
    any_loaded: anyLoaded,
    channels: {
      predictions: channel,
      actuals: { loaded: false, rows: 0, last_modified: null, source: null },
      aligned: { loaded: false, rows: 0, last_modified: null, source: null },
      events: { loaded: false, rows: 0, last_modified: null, source: null },
      qmo_lanes: { loaded: false, rows: 0, last_modified: null, source: null },
    },
  };
}

const NOW = Date.parse("2026-06-01T12:00:00Z");

describe("deriveFreshness", () => {
  it("is offline when the request errored and no cached status exists", () => {
    const r = deriveFreshness({ dataStatus: undefined, isError: true, isLoading: false, now: NOW });
    expect(r.state).toBe("offline");
  });

  it("is checking while loading with no data yet", () => {
    const r = deriveFreshness({ dataStatus: undefined, isError: false, isLoading: true, now: NOW });
    expect(r.state).toBe("checking");
  });

  it("is live when the newest channel is recent", () => {
    const r = deriveFreshness({
      dataStatus: status("2026-06-01T06:00:00Z"),
      isError: false,
      isLoading: false,
      now: NOW,
    });
    expect(r.state).toBe("live");
    expect(r.dataVersion).toBe("abc123");
  });

  it("is stale when the newest channel is older than the threshold", () => {
    const r = deriveFreshness({
      dataStatus: status("2026-05-28T06:00:00Z"),
      isError: false,
      isLoading: false,
      now: NOW,
    });
    expect(r.state).toBe("stale");
  });

  it("is never when nothing is loaded", () => {
    const r = deriveFreshness({ dataStatus: status(null, false), isError: false, isLoading: false, now: NOW });
    expect(r.state).toBe("never");
  });
});

describe("newestModified", () => {
  it("returns the most recent channel mtime", () => {
    expect(newestModified(status("2026-06-01T06:00:00Z"))).toBe("2026-06-01T06:00:00Z");
    expect(newestModified(undefined)).toBeNull();
  });
});
