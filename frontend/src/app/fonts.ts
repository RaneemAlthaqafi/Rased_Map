import localFont from "next/font/local";

// Self-hosted via next/font/local so the asset URLs are emitted under the app's
// basePath (e.g. /staging) — a plain CSS `url("/fonts/..")` would 404 there.
export const thmanyahSans = localFont({
  src: [
    { path: "../../public/fonts/thmanyahsans-Light.woff2", weight: "300", style: "normal" },
    { path: "../../public/fonts/thmanyahsans-Regular.woff2", weight: "400", style: "normal" },
    { path: "../../public/fonts/thmanyahsans-Medium.woff2", weight: "500", style: "normal" },
    { path: "../../public/fonts/thmanyahsans-Bold.woff2", weight: "700", style: "normal" },
    { path: "../../public/fonts/thmanyahsans-Black.woff2", weight: "900", style: "normal" },
  ],
  variable: "--font-thmanyah-sans",
  display: "swap",
  fallback: ["Somar", "Segoe UI", "system-ui", "sans-serif"],
});

export const thmanyahSerifDisplay = localFont({
  src: [
    { path: "../../public/fonts/thmanyahserifdisplay-Medium.woff2", weight: "500", style: "normal" },
    { path: "../../public/fonts/thmanyahserifdisplay-Bold.woff2", weight: "700", style: "normal" },
    { path: "../../public/fonts/thmanyahserifdisplay-Black.woff2", weight: "900", style: "normal" },
  ],
  variable: "--font-thmanyah-serif",
  display: "swap",
  fallback: ["Somar", "Segoe UI", "system-ui", "serif"],
});
