/**
 * Secure session storage. The JWT lives ONLY in the device keychain/keystore
 * (expo-secure-store) — never AsyncStorage, never logged. The cached user
 * object is non-sensitive and stored alongside for instant UI on cold start.
 */
import * as SecureStore from "expo-secure-store";

import type { AuthUser } from "@/api/types";
import { isExpired } from "./jwt";

const TOKEN_KEY = "rased.auth.token";
const USER_KEY = "rased.auth.user";
// Whether the user opted into biometric unlock (non-secret flag).
const BIOMETRIC_KEY = "rased.auth.biometric";

const secureOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export async function getToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY, secureOptions);
}

/** Returns the token only if present AND not (near-)expired. */
export async function getValidToken(): Promise<string | null> {
  const token = await getToken();
  if (!token) return null;
  return isExpired(token) ? null : token;
}

export async function getUser(): Promise<AuthUser | null> {
  const raw = await SecureStore.getItemAsync(USER_KEY, secureOptions);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export async function saveSession(token: string, user: AuthUser): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token, secureOptions);
  await SecureStore.setItemAsync(USER_KEY, JSON.stringify(user), secureOptions);
}

export async function clearSession(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY, secureOptions);
  await SecureStore.deleteItemAsync(USER_KEY, secureOptions);
}

export async function setBiometricEnabled(enabled: boolean): Promise<void> {
  if (enabled) await SecureStore.setItemAsync(BIOMETRIC_KEY, "1", secureOptions);
  else await SecureStore.deleteItemAsync(BIOMETRIC_KEY, secureOptions);
}

export async function isBiometricEnabled(): Promise<boolean> {
  return (await SecureStore.getItemAsync(BIOMETRIC_KEY, secureOptions)) === "1";
}
