import type { ExpoConfig, ConfigContext } from "expo/config";

/**
 * Rased Mobile — Expo app config.
 *
 * The single backend knob is EXPO_PUBLIC_RASED_API_BASE_URL (the HTTPS edge,
 * e.g. https://<host>:8080/staging). It is read at runtime via process.env in
 * src/api/client.ts; we also surface it in `extra` for diagnostics/Constants.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Rased",
  slug: "rased-mobile",
  scheme: "rased",
  version: "0.1.0",
  orientation: "default",
  userInterfaceStyle: "automatic",
  newArchEnabled: true,
  icon: "./assets/icon.png",
  splash: {
    image: "./assets/splash.png",
    resizeMode: "contain",
    backgroundColor: "#04252a",
  },
  assetBundlePatterns: ["**/*"],
  ios: {
    supportsTablet: true,
    bundleIdentifier: "sa.gov.zatca.rased",
    infoPlist: {
      // App Transport Security: internet traffic stays HTTPS-only (no arbitrary
      // loads). NSAllowsLocalNetworking permits plain-HTTP to LAN/.local hosts
      // only — needed for same-network staging against the edge on :8080.
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: false,
        NSAllowsLocalNetworking: true,
      },
      NSFaceIDUsageDescription:
        "يُستخدم التعرف على الوجه لفتح راصد بأمان | Face ID is used to unlock Rased securely.",
    },
  },
  android: {
    package: "sa.gov.zatca.rased",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#04252a",
    },
    edgeToEdgeEnabled: true,
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-localization",
    [
      "expo-font",
      {
        fonts: [
          "./assets/fonts/Somar-Regular.otf",
          "./assets/fonts/Somar-Medium.otf",
          "./assets/fonts/Somar-SemiBold.otf",
          "./assets/fonts/Somar-Bold.otf",
        ],
      },
    ],
    [
      "expo-local-authentication",
      {
        faceIDPermission:
          "يُستخدم التعرف على الوجه لفتح راصد بأمان | Face ID is used to unlock Rased securely.",
      },
    ],
    "@maplibre/maplibre-react-native",
  ],
  // typedRoutes left off: routes are navigated via runtime template strings
  // (e.g. `/port/${portCd}`), which the generated Href union would reject.
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_RASED_API_BASE_URL ?? "",
    mapStyleUrl: process.env.EXPO_PUBLIC_RASED_MAP_STYLE_URL ?? "",
  },
});
