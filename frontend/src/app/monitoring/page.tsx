"use client";

import { RasedAuthGate } from "@/lib/auth/RasedAuthGate";
import { ActivityMonitoringClient } from "./ActivityMonitoringClient";

export default function MonitoringPage() {
  return (
    <RasedAuthGate>
      <ActivityMonitoringClient />
    </RasedAuthGate>
  );
}
