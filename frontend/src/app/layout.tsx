import type { Metadata } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import { Providers } from "./Providers";
import { thmanyahSans, thmanyahSerifDisplay } from "./fonts";
import "./globals.css";

const RASED_BASE_PATH = (process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "").replace(/\/+$/, "");

export const metadata: Metadata = {
  title: "راصد · معلومات حركة المنافذ",
  description:
    "Rased - live Saudi border-port traffic intelligence, passenger flow, congestion forecasting and operational decision support.",
  icons: {
    icon: `${RASED_BASE_PATH}/logos/rased-logo.png`,
    shortcut: `${RASED_BASE_PATH}/logos/rased-logo.png`,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning className={`${thmanyahSans.variable} ${thmanyahSerifDisplay.variable}`}>
      <head>
        <meta httpEquiv="Cache-Control" content="no-store, no-cache, must-revalidate, max-age=0" />
        <meta httpEquiv="Pragma" content="no-cache" />
        <meta httpEquiv="Expires" content="0" />
      </head>
      <body>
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
      </body>
    </html>
  );
}
