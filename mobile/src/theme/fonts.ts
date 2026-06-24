import { useFonts } from "expo-font";

/**
 * Loads the Somar family. Names here MUST match `fonts` in tokens.ts and the
 * expo-font plugin entries in app.config.ts.
 */
export function useAppFonts(): { fontsLoaded: boolean; fontError: Error | null } {
  const [fontsLoaded, fontError] = useFonts({
    "Somar-Regular": require("../../assets/fonts/Somar-Regular.otf"),
    "Somar-Medium": require("../../assets/fonts/Somar-Medium.otf"),
    "Somar-SemiBold": require("../../assets/fonts/Somar-SemiBold.otf"),
    "Somar-Bold": require("../../assets/fonts/Somar-Bold.otf"),
  });
  return { fontsLoaded, fontError: fontError ?? null };
}
