import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ApiError, configureApiClient } from "@/api/client";
import * as api from "@/api/endpoints";
import { queryClient } from "@/api/queryClient";
import type { AuthUser } from "@/api/types";
import { isBiometricAvailable, promptBiometric } from "./biometric";
import {
  clearSession,
  getUser,
  getValidToken,
  isBiometricEnabled,
  saveSession,
  setBiometricEnabled,
} from "./authStore";

export type AuthStatus =
  | "loading" // bootstrapping from secure storage
  | "authenticated"
  | "unauthenticated"
  | "locked"; // valid session exists but biometric unlock required

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  biometricEnabled: boolean;
  biometricAvailable: boolean;
  login: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  unlock: () => Promise<boolean>;
  enableBiometric: (enabled: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [biometricEnabled, setBiometricEnabledState] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  // Guards against re-entrant unauthorized handling.
  const signingOut = useRef(false);

  const signOut = useCallback(async () => {
    await clearSession();
    queryClient.clear();
    setUser(null);
    setStatus("unauthenticated");
  }, []);

  // Wire the API client: token getter + uniform 401 → sign out.
  useEffect(() => {
    configureApiClient({
      getToken: () => getValidToken(),
      onUnauthorized: () => {
        if (signingOut.current) return;
        signingOut.current = true;
        void signOut().finally(() => {
          signingOut.current = false;
        });
      },
    });
  }, [signOut]);

  // Bootstrap on launch: read secure storage, then confirm with /auth/me.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [token, cachedUser, bioEnabled, bioAvail] = await Promise.all([
        getValidToken(),
        getUser(),
        isBiometricEnabled(),
        isBiometricAvailable(),
      ]);
      if (cancelled) return;
      setBiometricEnabledState(bioEnabled);
      setBiometricAvailable(bioAvail);

      if (!token) {
        setStatus("unauthenticated");
        return;
      }
      setUser(cachedUser);

      // Validate the token against the server (also refreshes the user).
      try {
        const me = await api.getMe();
        if (cancelled) return;
        setUser(me);
        setStatus(bioEnabled ? "locked" : "authenticated");
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.isUnauthorized) {
          await clearSession();
          setStatus("unauthenticated");
        } else {
          // Network error but we have a cached valid token → allow offline use.
          setStatus(bioEnabled ? "locked" : "authenticated");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login(email.trim().toLowerCase(), password);
    await saveSession(res.token, res.user);
    setUser(res.user);
    setStatus("authenticated");
  }, []);

  const unlock = useCallback(async () => {
    const ok = await promptBiometric("افتح راصد | Unlock Rased");
    if (ok) setStatus("authenticated");
    return ok;
  }, []);

  const enableBiometric = useCallback(async (enabled: boolean) => {
    await setBiometricEnabled(enabled);
    setBiometricEnabledState(enabled);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      biometricEnabled,
      biometricAvailable,
      login,
      signOut,
      unlock,
      enableBiometric,
    }),
    [status, user, biometricEnabled, biometricAvailable, login, signOut, unlock, enableBiometric],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
