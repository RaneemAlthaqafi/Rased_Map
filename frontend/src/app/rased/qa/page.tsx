import { notFound } from "next/navigation";
import { VehicleQaPreview } from "@/features/rased/components/VehicleQaPreview";

/**
 * Development-only QA preview for the Rased traffic vehicle system.
 *
 * Guarded so it is NOT exposed in production/staging builds (where
 * NODE_ENV === "production") unless intentionally enabled via
 * NEXT_PUBLIC_RASED_QA=1. In `next dev` it is always available.
 */
export const dynamic = "force-static";

export default function RasedVehicleQaPage() {
  const isProdBuild = process.env.NODE_ENV === "production";
  const explicitlyEnabled = process.env.NEXT_PUBLIC_RASED_QA === "1";
  if (isProdBuild && !explicitlyEnabled) {
    notFound();
  }
  return <VehicleQaPreview />;
}
