/**
 * Shared types + centralized Arabic copy for the unified Rased chart system.
 *
 * One chart concept drives Today (hourly), Week, and Month views plus the
 * day-details left rail, so they never drift visually. All operator-facing
 * text lives here (Arabic) — code/comments stay English.
 */

export type ChartPeriod = "day" | "week" | "month";
export type FlowType = "passengers" | "trucks";
export type MovementType = "arrival" | "departure" | "import" | "export";

/** Which conceptual line a series represents. */
export type SeriesKey = "actual" | "expected" | "lastYear";

export interface RasedChartPoint {
  /** Position on the X axis. For categorical charts this is the 0-based index. */
  x: number;
  /** Arabic label for this X position (weekday, hour, week-range…). */
  labelAr: string;
  value: number | null;
  /** Arabic unit for the tooltip, e.g. "مسافر" / "شاحنة". */
  unitAr: string;
  rawDate?: string;
  rawHour?: number;
}

export interface RasedChartSeries {
  key: SeriesKey;
  labelAr: string;
  color: string;
  /** Render the stroke dashed (expected / last-year). */
  dash?: boolean;
  points: RasedChartPoint[];
}

export interface RasedChartPeak {
  labelAr: string;
  value: number;
  /** Arabic X label where the peak sits (e.g. "15:00" or "الثلاثاء"). */
  xLabelAr: string;
}

export interface RasedLightningChartProps {
  period: ChartPeriod;
  flowType: FlowType;
  movementType?: MovementType;
  titleAr: string;
  /** Optional short Arabic takeaway under the title. */
  takeawayAr?: string;
  xAxisTitleAr: string;
  yAxisTitleAr: string;
  series: RasedChartSeries[];
  /** Whether the last-year series is currently visible. */
  showLastYear: boolean;
  /** Present → the "العام الماضي" button is shown. Absent → no toggle. */
  onToggleLastYear?: () => void;
  /** Disable the toggle (no last-year data) with an Arabic hint. */
  lastYearDisabledHintAr?: string;
  peakPoint?: RasedChartPeak;
  /** Top peak events to annotate on the curve (week/month) — at most ~3. */
  eventMarkers?: Array<{ x: number; labelAr: string }>;
  /** Drill-down: fired with the 0-based point index nearest the click. */
  onSelectIndex?: (index: number) => void;
  height?: number;
  /** "dark" (default) matches the government theme; "light" for QA/light mode. */
  mode?: "dark" | "light";
  lang?: "ar" | "en";
}

/** Canonical Arabic copy (spec §12). Centralized so labels never drift. */
export const AR = {
  day: "اليوم",
  week: "أسبوع",
  month: "شهر",
  titleDay: "الحركة اليوم بالساعة",
  titleWeek: "الحركة خلال الأسبوع",
  titleMonth: "الحركة خلال الشهر",
  xTime: "الوقت",
  xDays: "الأيام",
  xPeriod: "الفترة",
  yPassengers: "عدد المسافرين",
  yTrucks: "عدد الشاحنات",
  actual: "الفعلية",
  expected: "المتوقعة",
  lastYear: "العام الماضي",
  peak: "الذروة",
  events: "أحداث",
  unitPassenger: "مسافر",
  unitTruck: "شاحنة",
  arrival: "قدوم",
  departure: "مغادرة",
  import: "استيراد",
  export: "تصدير",
  hoverHint: "مرّر على المنحنى لعرض القيم",
  noData: "لا توجد بيانات كافية لعرض المنحنى",
  fallbackNote: "عرض مبسّط — تعذّر تحميل الرسم التفاعلي",
} as const;

export function periodTitleAr(period: ChartPeriod): string {
  return period === "day" ? AR.titleDay : period === "week" ? AR.titleWeek : AR.titleMonth;
}

export function xAxisTitleAr(period: ChartPeriod): string {
  return period === "day" ? AR.xTime : period === "week" ? AR.xDays : AR.xPeriod;
}

export function yAxisTitleAr(flow: FlowType): string {
  return flow === "trucks" ? AR.yTrucks : AR.yPassengers;
}

export function flowUnitAr(flow: FlowType): string {
  return flow === "trucks" ? AR.unitTruck : AR.unitPassenger;
}

export function movementLabelAr(movement?: MovementType): string {
  switch (movement) {
    case "arrival": return AR.arrival;
    case "departure": return AR.departure;
    case "import": return AR.import;
    case "export": return AR.export;
    default: return "";
  }
}
