import { Suspense } from "react";
import { RasedV02Resources } from "@/features/rased-v02/RasedV02Resources";

export default function ResourcesPage() {
  return (
    <Suspense fallback={<div className="v02-shell" />}>
      <RasedV02Resources />
    </Suspense>
  );
}
