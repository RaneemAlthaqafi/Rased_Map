"use client";

import { useSyncExternalStore } from "react";
import { fetchDataStatus } from "@/lib/api/rased-api";

let version = "";
let timer: ReturnType<typeof setInterval> | undefined;
let busy = false;
const listeners = new Set<() => void>();
async function poll() {
  if (busy || document.visibilityState === "hidden") return;
  busy = true;
  try {
    const next = (await fetchDataStatus()).data_version;
    if (next && next !== version) {
      version = next;
      listeners.forEach((notify) => notify());
    }
  } catch { /* Preserve the last successful dataset during connectivity loss. */ }
  finally { busy = false; }
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) {
    void poll();
    timer = setInterval(() => void poll(), 60_000);
    document.addEventListener("visibilitychange", poll);
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
      document.removeEventListener("visibilitychange", poll);
    }
  };
}
export function useDataVersion() {
  return useSyncExternalStore(subscribe, () => version, () => "");
}
