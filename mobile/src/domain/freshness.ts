/**
 * Derives the user-facing freshness state from /api/data-status plus the
 * query's own success/error timing. Pure and unit-tested.
 */
import type { DataStatus } from "@/api/types";

export type FreshnessState = "live" | "stale" | "offline" | "never" | "checking";

/** Daily data → flag stale once the newest channel is older than ~26h. */
export const DEFAULT_STALE_AFTER_MS = 26 * 60 * 60 * 1000;

export interface FreshnessInput {
  dataStatus: DataStatus | undefined;
  isError: boolean;
  isLoading: boolean;
  staleAfterMs?: number;
  now?: number;
}

export interface FreshnessResult {
  state: FreshnessState;
  newestModifiedIso: string | null;
  dataVersion: string | null;
}

/** Most recent channel mtime across all loaded channels. */
export function newestModified(status: DataStatus | undefined): string | null {
  if (!status) return null;
  let newest: number | null = null;
  let newestIso: string | null = null;
  for (const ch of Object.values(status.channels)) {
    if (!ch.last_modified) continue;
    const t = new Date(ch.last_modified).getTime();
    if (!Number.isFinite(t)) continue;
    if (newest == null || t > newest) {
      newest = t;
      newestIso = ch.last_modified;
    }
  }
  return newestIso;
}

export function deriveFreshness(input: FreshnessInput): FreshnessResult {
  const { dataStatus, isError, isLoading, staleAfterMs = DEFAULT_STALE_AFTER_MS, now = Date.now() } = input;

  const newestIso = newestModified(dataStatus);
  const dataVersion = dataStatus?.data_version ?? null;

  if (isError && !dataStatus) return { state: "offline", newestModifiedIso: newestIso, dataVersion };
  if (isLoading && !dataStatus) return { state: "checking", newestModifiedIso: newestIso, dataVersion };
  if (!dataStatus) return { state: "checking", newestModifiedIso: newestIso, dataVersion };

  if (!dataStatus.any_loaded || !newestIso) {
    return { state: "never", newestModifiedIso: newestIso, dataVersion };
  }

  const ageMs = now - new Date(newestIso).getTime();
  const state: FreshnessState = ageMs > staleAfterMs ? "stale" : "live";
  // A request error on top of cached status still means we're offline-ish.
  return { state: isError ? "stale" : state, newestModifiedIso: newestIso, dataVersion };
}
