"use client";

import { RasedPageContent } from "@/features/rased/components/RasedPageContent";
import { RasedAuthGate } from "@/lib/auth/RasedAuthGate";

export default function RasedPage() {
  return (
    <RasedAuthGate>
      <RasedPageContent />
    </RasedAuthGate>
  );
}
