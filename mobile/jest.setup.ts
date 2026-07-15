/* Jest setup: mock native modules that have no JS implementation in the test env. */
import "@testing-library/react-native";

// expo-secure-store → in-memory map so auth tests are deterministic.
jest.mock("expo-secure-store", () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (k: string) => (store.has(k) ? store.get(k)! : null)),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      store.set(k, v);
    }),
    deleteItemAsync: jest.fn(async (k: string) => {
      store.delete(k);
    }),
    __reset: () => store.clear(),
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: "whenUnlockedThisDeviceOnly",
  };
});

jest.mock("expo-local-authentication", () => ({
  hasHardwareAsync: jest.fn(async () => false),
  isEnrolledAsync: jest.fn(async () => false),
  authenticateAsync: jest.fn(async () => ({ success: false })),
  supportedAuthenticationTypesAsync: jest.fn(async () => []),
}));

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  selectionAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
  NotificationFeedbackType: { Success: "success", Warning: "warning", Error: "error" },
}));

jest.mock("expo-localization", () => ({
  getLocales: () => [{ languageCode: "ar", languageTag: "ar-SA", textDirection: "rtl" }],
}));

// MapLibre is native-only; render nothing in tests.
jest.mock("@maplibre/maplibre-react-native", () => ({
  __esModule: true,
  MapView: "MapView",
  Camera: "Camera",
  PointAnnotation: "PointAnnotation",
  MarkerView: "MarkerView",
  ShapeSource: "ShapeSource",
  CircleLayer: "CircleLayer",
  setAccessToken: jest.fn(),
}));
