export type Period = "today" | "week" | "month";
export type FlowType = "passengers" | "trucks";
export type MovementType = "arrival" | "departure" | "freight" | "import";
export type CongestionLevel = "low" | "medium" | "high" | "severe";
export type Scope = "overview" | "port";

export type Port = {
  id: string;
  nameAr: string;
  borderAr: string;
  x: number;
  y: number;
  congestionLevel: CongestionLevel;
  waitLabel: string;
  rankValue: string;
  sparkline: number[];
};

export type MovementPoint = {
  label: string;
  actual?: number;
  expected?: number;
  event?: string;
};

export type Alert = {
  titleAr: "الذروة القادمة" | "تنبيه قادم";
  portId: string;
  movementType: MovementType;
  timeLabelAr: string;
  expectedCount?: string;
  impactAr?: string;
  descriptionAr?: string;
  tone: "peak" | "warning";
};

export type InfluencingEvent = {
  id: string;
  titleAr: string;
  portId: string;
  timeLabelAr: string;
  category: "maintenance" | "inspection" | "weather" | "seasonal" | "road" | "peak";
  impactLevel: "منخفض" | "متوسط" | "مرتفع";
};

export type ResourceRow = {
  label: string;
  passport: number;
  vehicles: number;
  inspection: number;
  freight: number;
  actionAr: string;
};
