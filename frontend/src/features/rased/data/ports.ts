/**
 * Authoritative Saudi land-port master data (Rased).
 * Coordinates, names, and behavioral hints used across the map, simulation,
 * forecast, and operational panels. Kept as a typed module so the rest of the
 * app never hardcodes port info.
 */

export type CorridorType =
  | "east_gulf"        // heavy freight + passengers toward UAE/Oman/Bahrain
  | "causeway"         // Bahrain causeway — passenger dense
  | "kuwait_border"    // Kuwait-facing, mixed heavy
  | "jordan_iraq"      // northern trade corridors
  | "yemen_border"     // quieter southern
  | "oman_empty";      // Empty Quarter, low volume

export type BaselinePriority = "tier1" | "tier2" | "tier3";

export interface PortSeed {
  portCd: string;
  nameAr: string;
  nameEn: string;
  latitude: number;
  longitude: number;
  /** Short Arabic region/country-facing hint, used for tooltips and panel header. */
  regionHint: string;
  regionHintEn: string;
  corridorType: CorridorType;
  baselinePriority: BaselinePriority;
  /** 0..1. Higher = more traveler/passenger heavy. */
  passengerBias: number;
  /** 0..1. Higher = more truck/freight heavy. */
  truckBias: number;
  /** Verified local road corridor direction around the crossing, in degrees. */
  corridorBearingDeg: number;
  /**
   * Approximate historical daily passenger-trip baseline from real
   * pre-disruption data (2021+ records and pre-COVID lag references).
   * Used by the simulator so each port's volumes feel realistic.
   */
  historicalDailyBaseline: number;
}

export const PORT_SEEDS: PortSeed[] = [
  {
    portCd: "95",
    nameAr: "الحديثة",
    nameEn: "Al-Haditha",
    latitude: 31.51853,
    longitude: 37.10433,
    regionHint: "الحدود الأردنية",
    regionHintEn: "Jordan border",
    corridorType: "jordan_iraq",
    baselinePriority: "tier1",
    passengerBias: 0.82,
    truckBias: 0.55,
    corridorBearingDeg: 140.6,
    historicalDailyBaseline: 950,
  },
  {
    portCd: "90",
    nameAr: "جديدة عرعر",
    nameEn: "Jadidat Arar",
    latitude: 31.32881,
    longitude: 41.44515,
    regionHint: "الحدود العراقية",
    regionHintEn: "Iraq border",
    corridorType: "jordan_iraq",
    baselinePriority: "tier2",
    passengerBias: 0.45,
    truckBias: 0.65,
    corridorBearingDeg: 197.1,
    historicalDailyBaseline: 700,
  },
  {
    portCd: "54",
    nameAr: "الدرة",
    nameEn: "Al-Durra",
    latitude: 29.34461,
    longitude: 34.95458,
    regionHint: "الحدود الأردنية",
    regionHintEn: "Jordan border",
    corridorType: "jordan_iraq",
    baselinePriority: "tier1",
    passengerBias: 0.60,
    truckBias: 0.30,
    corridorBearingDeg: 175.6,
    historicalDailyBaseline: 4700,
  },
  {
    portCd: "51",
    nameAr: "حالة عمار",
    nameEn: "Halat Ammar",
    latitude: 29.17874,
    longitude: 36.07560,
    regionHint: "الحدود الأردنية",
    regionHintEn: "Jordan border",
    corridorType: "jordan_iraq",
    baselinePriority: "tier1",
    passengerBias: 0.85,
    truckBias: 0.40,
    corridorBearingDeg: 83.9,
    historicalDailyBaseline: 10000,
  },
  {
    portCd: "35",
    nameAr: "الرقعي",
    nameEn: "Al-Raq'i",
    latitude: 29.06333,
    longitude: 46.63911,
    regionHint: "الحدود الكويتية",
    regionHintEn: "Kuwait border",
    corridorType: "kuwait_border",
    baselinePriority: "tier2",
    passengerBias: 0.55,
    truckBias: 0.60,
    corridorBearingDeg: 219.7,
    historicalDailyBaseline: 250,
  },
  {
    portCd: "44",
    nameAr: "الخفجي",
    nameEn: "Al-Khafji",
    latitude: 28.52187,
    longitude: 48.41701,
    regionHint: "الحدود الكويتية",
    regionHintEn: "Kuwait border",
    corridorType: "kuwait_border",
    baselinePriority: "tier1",
    passengerBias: 0.70,
    truckBias: 0.75,
    corridorBearingDeg: 139.5,
    historicalDailyBaseline: 1900,
  },
  {
    portCd: "83",
    nameAr: "جسر الملك فهد",
    nameEn: "King Fahd Causeway",
    latitude: 26.18463,
    longitude: 50.31918,
    regionHint: "الحدود البحرينية",
    regionHintEn: "Bahrain border",
    corridorType: "causeway",
    baselinePriority: "tier1",
    passengerBias: 0.95,
    truckBias: 0.35,
    corridorBearingDeg: 293.7,
    historicalDailyBaseline: 1200,
  },
  {
    portCd: "41",
    nameAr: "سلوى",
    nameEn: "Salwa",
    latitude: 24.74332,
    longitude: 50.75516,
    regionHint: "الحدود القطرية",
    regionHintEn: "Qatar border",
    corridorType: "east_gulf",
    baselinePriority: "tier2",
    passengerBias: 0.55,
    truckBias: 0.70,
    corridorBearingDeg: 354.0,
    historicalDailyBaseline: 500,
  },
  {
    portCd: "31",
    nameAr: "البطحاء",
    nameEn: "Al-Batha",
    latitude: 24.14066,
    longitude: 51.56529,
    regionHint: "الحدود الإماراتية",
    regionHintEn: "UAE border",
    corridorType: "east_gulf",
    baselinePriority: "tier1",
    passengerBias: 0.75,
    truckBias: 0.85,
    corridorBearingDeg: 290.3,
    historicalDailyBaseline: 1500,
  },
  {
    portCd: "48",
    nameAr: "الربع الخالي",
    nameEn: "Rub' al Khali",
    latitude: 22.23093,
    longitude: 55.54654,
    regionHint: "الحدود العُمانية",
    regionHintEn: "Oman border",
    corridorType: "oman_empty",
    baselinePriority: "tier3",
    passengerBias: 0.30,
    truckBias: 0.30,
    corridorBearingDeg: 233.9,
    historicalDailyBaseline: 350,
  },
  {
    portCd: "66",
    nameAr: "الوديعة",
    nameEn: "Al-Wadiah",
    latitude: 16.95984,
    longitude: 47.01970,
    regionHint: "الحدود اليمنية",
    regionHintEn: "Yemen border",
    corridorType: "yemen_border",
    baselinePriority: "tier2",
    passengerBias: 0.40,
    truckBias: 0.55,
    corridorBearingDeg: 43.5,
    historicalDailyBaseline: 1500,
  },
];

export function getPortSeed(portCd: string): PortSeed | undefined {
  return PORT_SEEDS.find((p) => p.portCd === portCd);
}
