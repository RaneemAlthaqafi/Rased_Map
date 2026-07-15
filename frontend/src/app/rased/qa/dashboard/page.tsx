import { notFound } from "next/navigation";
import { DashboardHarness } from "@/features/rased/components/DashboardHarness";

/**
 * Development-only QA harness for the v0.2 operational dashboard layout.
 *
 * Same guard as the charts QA route: hidden in production/staging builds unless
 * NEXT_PUBLIC_RASED_QA=1; always available under `next dev`.
 */
export const dynamic = "force-static";

export default function RasedDashboardQaPage() {
  const isProdBuild = process.env.NODE_ENV === "production";
  const explicitlyEnabled = process.env.NEXT_PUBLIC_RASED_QA === "1";
  if (isProdBuild && !explicitlyEnabled) {
    notFound();
  }
  return <DashboardHarness />;
}
