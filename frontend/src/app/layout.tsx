import type { Metadata } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import { Providers } from "./Providers";
import { thmanyahSans, thmanyahSerifDisplay } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "راصد · معلومات حركة المنافذ",
  description:
    "Rased - live Saudi border-port traffic intelligence, passenger flow, congestion forecasting and operational decision support.",
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%2303191d'/%3E%3Cpath d='M32 10 52 46H12L32 10Z' fill='%234fbbbd'/%3E%3Ccircle cx='32' cy='34' r='8' fill='%23fabb33'/%3E%3C/svg%3E",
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
