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
  /** Optional richer label for hover, e.g. date + weekday. */
  hoverLabelAr?: string;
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

export const EN = {
  day: "Today",
  week: "Week",
  month: "Month",
  titleDay: "Hourly movement today",
  titleWeek: "Movement during the week",
  titleMonth: "Movement during the month",
  xTime: "Time",
  xDays: "Days",
  xPeriod: "Period",
  yPassengers: "Passenger count",
  yTrucks: "Truck count",
  actual: "Actual",
  expected: "Expected",
  lastYear: "Last year",
  peak: "Peak",
  events: "Events",
  unitPassenger: "passenger",
  unitTruck: "truck",
  arrival: "Arrival",
  departure: "Departure",
  import: "Import",
  export: "Export",
  expectedMovement: "Expected movement",
  hoverHint: "Hover over the curve to inspect values",
  noData: "Not enough data to draw the chart",
  fallbackNote: "Simplified view — interactive chart could not load",
} as const;

const EN_BY_AR = new Map<string, string>([
  [AR.day, EN.day],
  [AR.week, EN.week],
  [AR.month, EN.month],
  [AR.titleDay, EN.titleDay],
  [AR.titleWeek, EN.titleWeek],
  [AR.titleMonth, EN.titleMonth],
  [AR.xTime, EN.xTime],
  [AR.xDays, EN.xDays],
  [AR.xPeriod, EN.xPeriod],
  [AR.yPassengers, EN.yPassengers],
  [AR.yTrucks, EN.yTrucks],
  [AR.actual, EN.actual],
  [AR.expected, EN.expected],
  [AR.lastYear, EN.lastYear],
  [AR.peak, EN.peak],
  [AR.events, EN.events],
  [AR.unitPassenger, EN.unitPassenger],
  [AR.unitTruck, EN.unitTruck],
  [AR.arrival, EN.arrival],
  [AR.departure, EN.departure],
  [AR.import, EN.import],
  [AR.export, EN.export],
  ["الحركة المتوقعة", EN.expectedMovement],
  [AR.hoverHint, EN.hoverHint],
  [AR.noData, EN.noData],
  [AR.fallbackNote, EN.fallbackNote],
]);

export function chartText(text: string | undefined, lang: "ar" | "en" = "ar"): string {
  if (!text) return "";
  return lang === "ar" ? text : (EN_BY_AR.get(text) ?? text);
}

export function periodTitleAr(period: ChartPeriod): string {
  return period === "day" ? AR.titleDay : period === "week" ? AR.titleWeek : AR.titleMonth;
}

export function periodTitle(period: ChartPeriod, lang: "ar" | "en" = "ar"): string {
  if (lang === "ar") return periodTitleAr(period);
  return period === "day" ? EN.titleDay : period === "week" ? EN.titleWeek : EN.titleMonth;
}

export function xAxisTitleAr(period: ChartPeriod): string {
  return period === "day" ? AR.xTime : period === "week" ? AR.xDays : AR.xPeriod;
}

export function xAxisTitle(period: ChartPeriod, lang: "ar" | "en" = "ar"): string {
  if (lang === "ar") return xAxisTitleAr(period);
  return period === "day" ? EN.xTime : period === "week" ? EN.xDays : EN.xPeriod;
}

export function yAxisTitleAr(flow: FlowType): string {
  return flow === "trucks" ? AR.yTrucks : AR.yPassengers;
}

export function yAxisTitle(flow: FlowType, lang: "ar" | "en" = "ar"): string {
  if (lang === "ar") return yAxisTitleAr(flow);
  return flow === "trucks" ? EN.yTrucks : EN.yPassengers;
}

export function flowUnitAr(flow: FlowType): string {
  return flow === "trucks" ? AR.unitTruck : AR.unitPassenger;
}

export function flowUnit(flow: FlowType, lang: "ar" | "en" = "ar"): string {
  if (lang === "ar") return flowUnitAr(flow);
  return flow === "trucks" ? EN.unitTruck : EN.unitPassenger;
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

export function movementLabel(movement?: MovementType, lang: "ar" | "en" = "ar"): string {
  if (lang === "ar") return movementLabelAr(movement);
  switch (movement) {
    case "arrival": return EN.arrival;
    case "departure": return EN.departure;
    case "import": return EN.import;
    case "export": return EN.export;
    default: return "";
  }
}
