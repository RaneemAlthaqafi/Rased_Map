import { Suspense } from "react";
import { RasedV02Dashboard } from "@/features/rased-v02/RasedV02Dashboard";

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="v02-shell" />}>
      <RasedV02Dashboard />
    </Suspense>
  );
}
