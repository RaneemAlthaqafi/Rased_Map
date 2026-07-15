import type { PanelSegment } from "../types";

export type TrafficGroup = 1 | 2 | 3 | 4;
export type TrafficFlowKind = "passenger" | "cargo";
export type TrafficDirectionKind = "arrival" | "departure";

export function trafficGroupFromSegment(
  segment: PanelSegment,
  passengerDirection: 1 | 2 = 1,
): TrafficGroup {
  if (segment === "car_out") return 2;
  if (segment === "truck_in") return 3;
  if (segment === "truck_out") return 4;
  return passengerDirection;
}

export function flowKindForGroup(group: TrafficGroup): TrafficFlowKind {
  return group <= 2 ? "passenger" : "cargo";
}

export function directionKindForGroup(group: TrafficGroup): TrafficDirectionKind {
  return group === 1 || group === 3 ? "arrival" : "departure";
}

export function trafficGroupLabel(group: TrafficGroup, lang: "ar" | "en"): string {
  if (lang === "ar") {
    if (group === 1) return "\u0642\u062f\u0648\u0645 \u0627\u0644\u0645\u0633\u0627\u0641\u0631\u064a\u0646";
    if (group === 2) return "\u0645\u063a\u0627\u062f\u0631\u0629 \u0627\u0644\u0645\u0633\u0627\u0641\u0631\u064a\u0646";
    if (group === 3) return "\u0627\u0633\u062a\u064a\u0631\u0627\u062f \u0627\u0644\u0634\u062d\u0646";
    return "\u062a\u0635\u062f\u064a\u0631 \u0627\u0644\u0634\u062d\u0646";
  }
  if (group === 1) return "Passenger arrival";
  if (group === 2) return "Passenger departure";
  if (group === 3) return "Cargo import";
  return "Cargo export";
}
