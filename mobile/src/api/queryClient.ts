import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "./client";

/**
 * Shared QueryClient. Defaults tuned for an operational dashboard:
 * stale-while-revalidate with a persisted cache so the app shows useful data
 * instantly on cold start, then refreshes.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000, // 1 min: data is "fresh" then revalidates on focus
      gcTime: 24 * 60 * 60 * 1000, // keep cache a day for offline cold-starts
      retry: (failureCount, error) => {
        // Never retry auth failures; retry transient network/5xx up to twice.
        if (error instanceof ApiError && (error.isUnauthorized || error.status === 400)) {
          return false;
        }
        return failureCount < 2;
      },
      refetchOnReconnect: true,
    },
  },
});

/** Persists the cache to AsyncStorage so cold starts render last-known data. */
export const asyncStoragePersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: "rased.query-cache.v1",
  throttleTime: 1000,
});
