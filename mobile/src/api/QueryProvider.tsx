import { onlineManager, focusManager } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import React, { useEffect } from "react";
import { AppState, type AppStateStatus } from "react-native";

import { asyncStoragePersister, queryClient } from "./queryClient";

/**
 * Wraps the app in a persisted QueryClient and bridges React Native's AppState
 * to TanStack's focusManager so foreground polling/refetch only runs while the
 * app is active (battery- and data-friendly).
 */
export function QueryProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const sub = AppState.addEventListener("change", (status: AppStateStatus) => {
      focusManager.setFocused(status === "active");
    });
    return () => sub.remove();
  }, []);

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister: asyncStoragePersister, maxAge: 24 * 60 * 60 * 1000 }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}

/** Expose a hook for components to manually flag connectivity if needed. */
export function setOnline(isOnline: boolean): void {
  onlineManager.setOnline(isOnline);
}
