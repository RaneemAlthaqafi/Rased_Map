import { notFound } from "next/navigation";
import { ChartHarness } from "@/features/rased/components/charts/ChartHarness";

/**
 * Development-only QA harness for the unified Rased chart system.
 *
 * Same guard as the vehicle QA route: hidden in production/staging builds
 * unless NEXT_PUBLIC_RASED_QA=1; always available under `next dev`.
 */
export const dynamic = "force-static";

export default function RasedChartsQaPage() {
  const isProdBuild = process.env.NODE_ENV === "production";
  const explicitlyEnabled = process.env.NEXT_PUBLIC_RASED_QA === "1";
  if (isProdBuild && !explicitlyEnabled) {
    notFound();
  }
  return <ChartHarness />;
}
