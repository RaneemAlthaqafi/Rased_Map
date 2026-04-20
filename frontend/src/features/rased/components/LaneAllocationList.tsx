"use client";

import type { LaneAllocation, LaneType } from "../types";

const LANE_AR: Record<LaneType, string> = {
  passenger_car: "سيارات ركاب",
  truck: "شاحنات",
  bus: "حافلات",
  express: "مسار سريع",
  inspection: "تفتيش مكثف",
};
const LANE_EN: Record<LaneType, string> = {
  passenger_car: "Passenger cars",
  truck: "Trucks",
  bus: "Buses",
  express: "Express",
  inspection: "Inspection",
};

interface Props {
  lanes: LaneAllocation[];
  lang: "ar" | "en";
}

function utilColor(u: number): string {
  if (u >= 80) return "#E84A41";
  if (u >= 60) return "#FABB33";
  return "#4FBBBD";
}

export function LaneAllocationList({ lanes, lang }: Props) {
  return (
    <div className="rased-lane-list">
      {lanes.map((lane) => {
        const name = lang === "ar" ? LANE_AR[lane.laneType] : LANE_EN[lane.laneType];
        return (
          <div key={lane.laneId} className="rased-lane-row">
            <div className="rased-lane-head">
              <div className="rased-lane-name">
                <span className="rased-lane-id">{lane.laneId.split("-").pop()}</span>
                <span>{name}</span>
              </div>
              <div className="rased-lane-shift">{lang === "ar" ? "و." : "Shift"} {lane.assignedShift}</div>
            </div>
            <div className="rased-lane-bar">
              <div
                className="rased-lane-bar-fill"
                style={{ width: `${lane.utilizationPercent}%`, background: utilColor(lane.utilizationPercent) }}
              />
            </div>
            <div className="rased-lane-meta">
              <span>{lang === "ar" ? "موظفون" : "Staff"}: {lane.staffCount}</span>
              <span>{lang === "ar" ? "تفتيش" : "CP"}: {lane.checkpointAssigned}</span>
              <span>{lang === "ar" ? "أشعة" : "X"}: {lane.xrayAssigned}</span>
              <span className="rased-lane-util" style={{ color: utilColor(lane.utilizationPercent) }}>
                {lane.utilizationPercent}%
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
