"use client";

import { trackActivity, type ActivityTrackPayload } from "@/lib/api/rased-api";

const SESSION_KEY = "rased.activity.session_id";
const PAGE_TRACK_KEY = "rased.activity.page_tracked";

function hasStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function rasedActivitySessionId(): string {
  if (!hasStorage()) return "";
  const existing = window.localStorage.getItem(SESSION_KEY);
  if (existing) return existing;
  const next =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `session-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  window.localStorage.setItem(SESSION_KEY, next);
  return next;
}

export function clearRasedActivitySession(): void {
  if (!hasStorage()) return;
  window.localStorage.removeItem(SESSION_KEY);
  window.sessionStorage.removeItem(PAGE_TRACK_KEY);
}

export function trackRasedActivity(payload: ActivityTrackPayload): void {
  if (typeof window === "undefined") return;
  const session_id = payload.session_id || rasedActivitySessionId();
  void trackActivity({ ...payload, session_id }).catch(() => {
    // Telemetry should never interrupt the operational dashboard.
  });
}

export function trackCurrentRasedPageOnce(): void {
  if (!hasStorage()) return;
  const path = window.location.pathname;
  const key = `${path}:${rasedActivitySessionId()}`;
  if (window.sessionStorage.getItem(PAGE_TRACK_KEY) === key) return;
  window.sessionStorage.setItem(PAGE_TRACK_KEY, key);

  const event_type = path.includes("/monitoring")
    ? "monitoring_opened"
    : path.includes("/admin")
      ? "admin_opened"
      : path.includes("/rased")
        ? "dashboard_opened"
        : "page_visited";
  const module = path.includes("/monitoring")
    ? "monitoring"
    : path.includes("/admin")
      ? "admin"
      : path.includes("/rased")
        ? "dashboard"
        : "page";

  trackRasedActivity({
    event_type,
    page_path: path,
    module,
    status: "opened",
    metadata: { title: document.title || "" },
  });
}
