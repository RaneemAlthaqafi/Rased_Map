/// <reference types="expo/types" />

// Typed access to the public env vars the app reads at runtime.
declare namespace NodeJS {
  interface ProcessEnv {
    EXPO_PUBLIC_RASED_API_BASE_URL?: string;
    EXPO_PUBLIC_RASED_MAP_STYLE_URL?: string;
    EXPO_PUBLIC_RASED_ENV?: "local" | "staging" | "production";
  }
}
