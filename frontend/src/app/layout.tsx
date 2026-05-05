import type { Metadata } from "next";
import Script from "next/script";
import { IBM_Plex_Sans_Arabic, Inter } from "next/font/google";
import { Providers } from "./Providers";
import { VersionWatcher } from "./VersionWatcher";
import "./globals.css";

const plexAr = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-plex-ar",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "راصد · معلومات حركة المنافذ",
  description:
    "Rased — live Saudi border-port traffic intelligence, passenger flow, congestion forecasting and operational decision support.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const build = process.env.NEXT_PUBLIC_BUILD_VERSION ?? "dev";
  return (
    <html lang="ar" suppressHydrationWarning className={`${plexAr.variable} ${inter.variable}`}>
      <head>
        {/* Aggressive cache busting via meta — protects users behind corporate
            proxies that strip HTTP cache headers but still honour pragmas. */}
        <meta httpEquiv="Cache-Control" content="no-store, no-cache, must-revalidate, max-age=0" />
        <meta httpEquiv="Pragma" content="no-cache" />
        <meta httpEquiv="Expires" content="0" />
        <meta name="rased-build" content={build} />
      </head>
      <body>
        {/* Defensive: kill any stray ServiceWorker that may have been registered
            previously and is intercepting fetches with stale assets. Runs early
            in the head so it executes before any other script. */}
        <Script id="rased-sw-killer" strategy="beforeInteractive">
          {`
            try {
              if ('serviceWorker' in navigator) {
                navigator.serviceWorker.getRegistrations().then(function(rs) {
                  rs.forEach(function(r) { r.unregister(); });
                });
              }
              if ('caches' in window) {
                caches.keys().then(function(keys) {
                  keys.forEach(function(k) { caches.delete(k); });
                });
              }
            } catch (e) { /* no-op */ }
          `}
        </Script>
        <Providers>{children}</Providers>
        {/* Self-healing version watcher: polls /api/build-version and
            force-reloads with ?v={build} when the deployment moves on.
            Defeats stuck network proxies & browser caches automatically. */}
        <VersionWatcher />
      </body>
    </html>
  );
}
