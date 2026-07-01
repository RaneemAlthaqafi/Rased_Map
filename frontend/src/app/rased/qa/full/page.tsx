import { notFound } from "next/navigation";
import { QaFullPageClient } from "./QaFullPageClient";

/**
 * Development-only QA harness for the FULL /rased page (header + KPI bar +
 * map + port dashboard) without the auth gate, so layout work can be
 * screenshotted headlessly against simulator data.
 *
 * Guarded exactly like /rased/qa: hidden in production/staging builds unless
 * NEXT_PUBLIC_RASED_QA=1 is set at build time.
 *
 * Query params: ?port=35&tf=day|week|month&lang=ar|en&theme=dark|light
 */
export const dynamic = "force-static";

export default function RasedFullQaPage() {
  const isProdBuild = process.env.NODE_ENV === "production";
  const explicitlyEnabled = process.env.NEXT_PUBLIC_RASED_QA === "1";
  if (isProdBuild && !explicitlyEnabled) {
    notFound();
  }
  return <QaFullPageClient />;
}
