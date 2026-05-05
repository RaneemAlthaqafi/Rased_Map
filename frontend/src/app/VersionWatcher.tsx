"use client";

import { useEffect } from "react";

/**
 * Polls /api/build-version every 60s and force-reloads the page when the
 * deployed version differs from the version baked into the running JS.
 *
 * This is the *self-healing* layer for stuck caches: corporate proxies,
 * router caches, even browsers that ignore Cache-Control headers will
 * eventually be defeated because we reload with a fresh `?v={version}`
 * query string — every cache layer treats that as a brand-new URL and
 * fetches it from origin.
 */
export function VersionWatcher() {
  useEffect(() => {
    const localVersion = process.env.NEXT_PUBLIC_BUILD_VERSION ?? "dev";

    async function clearAllCachesAndReload(serverVersion: string) {
      // 1. Drop any Cache API entries (PWAs, accidental SW caches).
      try {
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
      } catch { /* no-op */ }
      // 2. Drop any registered service workers.
      try {
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
      } catch { /* no-op */ }
      // 3. Reload with a versioned URL — invalidates every upstream cache.
      const url = new URL(window.location.href);
      url.searchParams.set("v", serverVersion);
      // `replace` so the user can't click Back into the broken cached page.
      window.location.replace(url.toString());
    }

    // Only treat both sides as comparable when they look like real ISO build
    // timestamps. Avoids a fatal reload loop in case the server falls back to
    // the literal string "dev" (env not propagated to the standalone runtime).
    const looksLikeBuildTs = (s: string) => /^\d{4}-\d{2}-\d{2}/.test(s);

    async function check() {
      try {
        const r = await fetch("/api/build-version", { cache: "no-store" });
        if (!r.ok) return;
        const { version } = (await r.json()) as { version?: string };
        if (!version || version === localVersion) return;
        if (!looksLikeBuildTs(localVersion) || !looksLikeBuildTs(version)) {
          // eslint-disable-next-line no-console
          console.warn(
            "[rased] version watcher skipped (non-ISO build id):",
            { local: localVersion, server: version },
          );
          return;
        }
        // Both sides have valid ISO timestamps and differ — safe to reload.
        // eslint-disable-next-line no-console
        console.info("[rased] build mismatch — local:", localVersion, "server:", version);
        await clearAllCachesAndReload(version);
      } catch { /* network errors ignored — try again next tick */ }
    }

    // Wait until the page is fully loaded before doing the first check, so a
    // race with map/tile init can't cause an early reload before the user
    // sees anything.
    let id: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      // First check after 30s grace period; then every 5 minutes.
      const first = setTimeout(check, 30_000);
      id = setInterval(check, 5 * 60_000);
      return () => { clearTimeout(first); if (id) clearInterval(id); };
    };
    if (document.readyState === "complete") {
      return start();
    }
    const onLoad = () => start();
    window.addEventListener("load", onLoad, { once: true });
    return () => {
      window.removeEventListener("load", onLoad);
      if (id) clearInterval(id);
    };
  }, []);

  return null;
}
