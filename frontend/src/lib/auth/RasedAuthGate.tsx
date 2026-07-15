"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { trackCurrentRasedPageOnce } from "@/lib/activity/rased-activity";
import { clearRasedAuth, fetchRasedMe, getRasedAuthToken, redirectToRasedLogin } from "./rased-auth";

export function RasedAuthGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const token = getRasedAuthToken();
    if (!token) {
      redirectToRasedLogin();
      return;
    }

    fetchRasedMe()
      .then(() => {
        if (!cancelled) {
          setReady(true);
          trackCurrentRasedPageOnce();
        }
      })
      .catch(() => {
        if (cancelled) return;
        clearRasedAuth();
        redirectToRasedLogin();
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!ready) {
    return (
      <div className="rased-auth-loading" aria-live="polite">
        <div className="rased-spinner" />
      </div>
    );
  }

  return <>{children}</>;
}
