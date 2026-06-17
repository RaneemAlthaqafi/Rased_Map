import type {
  Alert,
  CongestionLevel,
  FlowType,
  InfluencingEvent,
  MovementPoint,
  MovementType,
  Period,
  Port,
  ResourceRow,
  Scope,
} from "./types";

export const periodLabels: Record<Period, string> = {
  today: "اليوم",
  week: "أسبوع",
  month: "شهر",
};

export const flowLabels: Record<FlowType, string> = {
  passengers: "مسافرين",
  trucks: "شاحنات",
};

export const movementLabels: Record<MovementType, string> = {
  arrival: "قدوم",
  departure: "مغادرة",
  freight: "شحن",
  import: "استيراد",
};

export const congestionLabels: Record<CongestionLevel, string> = {
  low: "منخفض",
  medium: "متوسط",
  high: "عالٍ",
  severe: "شديد",
};

export const movementOptionsByFlow: Record<FlowType, MovementType[]> = {
  passengers: ["arrival", "departure"],
  trucks: ["freight", "import"],
};

export function getDefaultMovement(flow: FlowType): MovementType {
  return flow === "passengers" ? "arrival" : "freight";
}

export function normalizeMovement(flow: FlowType, movement: MovementType): MovementType {
  return movementOptionsByFlow[flow].includes(movement) ? movement : getDefaultMovement(flow);
}

export const ports: Port[] = [
  {
    id: "raqai",
    nameAr: "الرقعي",
    borderAr: "الحدود الكويتية",
    x: 58,
    y: 38,
    congestionLevel: "severe",
    waitLabel: "01:35",
    rankValue: "5.6 ألف",
    sparkline: [28, 31, 30, 33, 44, 57, 41],
  },
  {
    id: "khafji",
    nameAr: "الخفجي",
    borderAr: "الحدود الكويتية",
    x: 65,
    y: 34,
    congestionLevel: "high",
    waitLabel: "01:10",
    rankValue: "3.8 ألف",
    sparkline: [21, 24, 26, 25, 32, 39, 35],
  },
  {
    id: "haditha",
    nameAr: "الحديثة",
    borderAr: "الحدود الأردنية",
    x: 27,
    y: 31,
    congestionLevel: "medium",
    waitLabel: "00:55",
    rankValue: "2.7 ألف",
    sparkline: [18, 22, 27, 23, 28, 31, 30],
  },
  {
    id: "halat-ammar",
    nameAr: "حالة عمار",
    borderAr: "الحدود الأردنية",
    x: 23,
    y: 56,
    congestionLevel: "low",
    waitLabel: "00:35",
    rankValue: "1.4 ألف",
    sparkline: [15, 13, 14, 16, 17, 19, 18],
  },
  {
    id: "jadidat-arar",
    nameAr: "جديدة عرعر",
    borderAr: "الحدود العراقية",
    x: 41,
    y: 22,
    congestionLevel: "medium",
    waitLabel: "00:48",
    rankValue: "1.8 ألف",
    sparkline: [16, 18, 17, 22, 24, 21, 23],
  },
  {
    id: "king-fahd",
    nameAr: "جسر الملك فهد",
    borderAr: "الحدود البحرينية",
    x: 76,
    y: 53,
    congestionLevel: "high",
    waitLabel: "01:20",
    rankValue: "4.2 ألف",
    sparkline: [32, 30, 35, 41, 48, 45, 42],
  },
  {
    id: "batha",
    nameAr: "البطحاء",
    borderAr: "الحدود الإماراتية",
    x: 72,
    y: 70,
    congestionLevel: "medium",
    waitLabel: "00:50",
    rankValue: "2.1 ألف",
    sparkline: [20, 19, 21, 25, 24, 27, 25],
  },
  {
    id: "wadiah",
    nameAr: "الوديعة",
    borderAr: "الحدود اليمنية",
    x: 48,
    y: 79,
    congestionLevel: "low",
    waitLabel: "00:30",
    rankValue: "1.2 ألف",
    sparkline: [12, 13, 13, 14, 15, 16, 15],
  },
  {
    id: "rub-alkhali",
    nameAr: "الربع الخالي",
    borderAr: "الحدود العمانية",
    x: 61,
    y: 82,
    congestionLevel: "low",
    waitLabel: "00:28",
    rankValue: "1.0 ألف",
    sparkline: [10, 11, 12, 11, 13, 14, 13],
  },
];

export const events: InfluencingEvent[] = [
  {
    id: "road-king-fahd",
    titleAr: "أعمال طريق",
    portId: "king-fahd",
    timeLabelAr: "17 يونيو · 06:30",
    category: "road",
    impactLevel: "متوسط",
  },
  {
    id: "inspection-raqai",
    titleAr: "تفتيش إضافي",
    portId: "raqai",
    timeLabelAr: "17 يونيو · 11:15",
    category: "inspection",
    impactLevel: "مرتفع",
  },
  {
    id: "peak-khafji",
    titleAr: "ذروة العودة",
    portId: "khafji",
    timeLabelAr: "17 يونيو · 17:45",
    category: "peak",
    impactLevel: "مرتفع",
  },
  {
    id: "weather-arar",
    titleAr: "أحوال جوية",
    portId: "jadidat-arar",
    timeLabelAr: "18 يونيو · 15:00",
    category: "weather",
    impactLevel: "متوسط",
  },
  {
    id: "maintenance-haditha",
    titleAr: "أعمال صيانة",
    portId: "haditha",
    timeLabelAr: "15 يونيو · 22:00",
    category: "maintenance",
    impactLevel: "متوسط",
  },
];

const todayPassengerArrival: MovementPoint[] = [
  { label: "00:00", actual: 720 },
  { label: "03:00", actual: 640 },
  { label: "06:00", actual: 980, event: "تفتيش إضافي" },
  { label: "09:00", actual: 1420 },
  { label: "12:00", actual: 1880 },
  { label: "15:00", actual: 2450, event: "ذروة" },
  { label: "18:00", actual: 2010 },
  { label: "21:00", actual: 1340 },
  { label: "24:00", actual: 880 },
];

const todayTruckFreight: MovementPoint[] = [
  { label: "00:00", actual: 420 },
  { label: "03:00", actual: 390 },
  { label: "06:00", actual: 620 },
  { label: "09:00", actual: 840 },
  { label: "12:00", actual: 980, event: "أعمال طريق" },
  { label: "15:00", actual: 1120, event: "ذروة" },
  { label: "18:00", actual: 930 },
  { label: "21:00", actual: 740 },
  { label: "24:00", actual: 510 },
];

const weekTrucks: MovementPoint[] = [
  { label: "السبت", actual: 3215, expected: 3600, event: "صيانة" },
  { label: "الأحد", actual: 4812, expected: 4300 },
  { label: "الاثنين", actual: 7842, expected: 5200, event: "ذروة" },
  { label: "الثلاثاء", actual: 6921, expected: 5600 },
  { label: "الأربعاء", expected: 6184 },
  { label: "الخميس", expected: 6672, event: "تفتيش" },
  { label: "الجمعة", expected: 5474 },
];

const weekPassengers: MovementPoint[] = [
  { label: "السبت", actual: 9800, expected: 9100 },
  { label: "الأحد", actual: 11240, expected: 10400 },
  { label: "الاثنين", actual: 14180, expected: 11900, event: "ذروة" },
  { label: "الثلاثاء", actual: 13260, expected: 12300 },
  { label: "الأربعاء", expected: 11850 },
  { label: "الخميس", expected: 12650, event: "ذروة" },
  { label: "الجمعة", expected: 10920 },
];

const monthTrucks: MovementPoint[] = [
  { label: "الأسبوع 1", actual: 3020, expected: 2800 },
  { label: "الأسبوع 2", actual: 3180, expected: 4300, event: "ازدحام" },
  { label: "الأسبوع 3", actual: 5980, expected: 4700, event: "ذروة" },
  { label: "الأسبوع 4", actual: 2540, expected: 4650 },
];

const monthPassengers: MovementPoint[] = [
  { label: "الأسبوع 1", actual: 18800, expected: 17600 },
  { label: "الأسبوع 2", actual: 21100, expected: 19900 },
  { label: "الأسبوع 3", actual: 24600, expected: 22400, event: "ذروة" },
  { label: "الأسبوع 4", actual: 20300, expected: 21500 },
];

export function getMovementPoints(
  period: Period,
  flow: FlowType,
  movement: MovementType,
  scope: Scope,
  portId?: string,
): MovementPoint[] {
  const portFactor = scope === "port" && portId === "raqai" ? 0.72 : scope === "port" ? 0.58 : 1;
  const directionFactor = movement === "departure" || movement === "import" ? 0.86 : 1;
  const source =
    period === "today"
      ? flow === "passengers"
        ? todayPassengerArrival
        : todayTruckFreight
      : period === "week"
        ? flow === "passengers"
          ? weekPassengers
          : weekTrucks
        : flow === "passengers"
          ? monthPassengers
          : monthTrucks;

  return source.map((point) => ({
    ...point,
    actual:
      typeof point.actual === "number"
        ? Math.round(point.actual * portFactor * directionFactor)
        : undefined,
    expected:
      typeof point.expected === "number"
        ? Math.round(point.expected * portFactor * directionFactor)
        : undefined,
  }));
}

export function getAlerts(flow: FlowType, movement: MovementType, portId = "raqai"): Alert[] {
  const isTruck = flow === "trucks";
  return [
    {
      titleAr: "الذروة القادمة",
      portId,
      movementType: movement,
      timeLabelAr: isTruck ? "09:00 الاثنين" : "15:00 اليوم",
      expectedCount: isTruck ? "8,300 شاحنة" : "2.1 ألف مسافر",
      impactAr: isTruck ? "استعداد لزيادة الشحن" : "رفع جاهزية مسارات القدوم",
      descriptionAr: isTruck
        ? "يتوقع ارتفاع حركة الشاحنات قبل الظهيرة."
        : "يتوقع ارتفاع حركة القدوم في فترة المساء.",
      tone: "peak",
    },
    {
      titleAr: "تنبيه قادم",
      portId: portId === "raqai" ? "king-fahd" : portId,
      movementType: movement,
      timeLabelAr: "22:00 اليوم",
      impactAr: "تأخير متوسط",
      descriptionAr: "أعمال صيانة بوابة الدخول قد تؤثر على الطاقة الاستيعابية مؤقتًا.",
      tone: "warning",
    },
  ];
}

export function getKpis(period: Period, flow: FlowType) {
  if (flow === "trucks") {
    return [
      { label: period === "today" ? "الشاحنات اليوم" : "إجمالي حركة الشاحنات", value: "42,736", unit: "شاحنة", icon: "truck" },
      { label: "الشحن اليوم", value: "58.8 ألف", unit: "طن", icon: "freight" },
      { label: "الحركة المتوقعة", value: "8,300", unit: "خلال الذروة القادمة", icon: "calendar" },
      { label: "منافذ مزدحمة", value: "9 / 10", unit: "منافذ برية", icon: "network" },
    ];
  }

  return [
    { label: "الركاب اليوم", value: "22.8 ألف", unit: "مسافر", icon: "passenger" },
    { label: "الحركة المتوقعة", value: "3.4 ألف", unit: "خلال 4 ساعات", icon: "calendar" },
    { label: "متوسط زمن الانتظار", value: "01:35", unit: "ساعة", icon: "timer" },
    { label: "منافذ مزدحمة", value: "9 / 10", unit: "منافذ برية", icon: "network" },
  ];
}

export function getResourceRows(period: Period): ResourceRow[] {
  if (period === "today") {
    return [
      { label: "06:00–14:00", passport: 16, vehicles: 11, inspection: 7, freight: 5, actionAr: "توزيع قياسي" },
      { label: "14:00–22:00", passport: 24, vehicles: 16, inspection: 11, freight: 8, actionAr: "تعزيز الموارد" },
      { label: "22:00–06:00", passport: 18, vehicles: 13, inspection: 9, freight: 7, actionAr: "الحفاظ على التوزيع" },
    ];
  }

  if (period === "week") {
    return [
      { label: "السبت", passport: 46, vehicles: 30, inspection: 22, freight: 14, actionAr: "متابعة التشغيل" },
      { label: "الأحد", passport: 50, vehicles: 34, inspection: 24, freight: 20, actionAr: "رفع جاهزية المسارات" },
      { label: "الاثنين", passport: 56, vehicles: 37, inspection: 28, freight: 24, actionAr: "تعزيز الجوازات والمركبات" },
      { label: "الثلاثاء", passport: 47, vehicles: 32, inspection: 23, freight: 16, actionAr: "العودة للوضع الطبيعي" },
      { label: "الأربعاء", passport: 44, vehicles: 29, inspection: 21, freight: 15, actionAr: "توزيع قياسي" },
    ];
  }

  return [
    { label: "الأسبوع 1", passport: 46, vehicles: 30, inspection: 22, freight: 14, actionAr: "حالة طبيعية - متابعة التشغيل" },
    { label: "الأسبوع 2", passport: 50, vehicles: 34, inspection: 24, freight: 20, actionAr: "رفع جاهزية المسارات" },
    { label: "الأسبوع 3", passport: 56, vehicles: 37, inspection: 28, freight: 24, actionAr: "تعزيز كوادر الجوازات والمركبات" },
    { label: "الأسبوع 4", passport: 47, vehicles: 32, inspection: 23, freight: 16, actionAr: "العودة للوضع الطبيعي" },
  ];
}

export function getPort(portId?: string): Port {
  return ports.find((port) => port.id === portId) ?? ports[0];
}
