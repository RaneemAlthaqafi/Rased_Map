import type { ForecastPoint, HourlyForecastPoint, PortSummary } from "@/api/types";
import {
  buildDayDetail,
  buildForecastSeries,
  buildPortCards,
  transformPortSummary,
} from "../transforms";

function summary(overrides: Partial<PortSummary>): PortSummary {
  return {
    port_cd: 31,
    port_name: "Al-Batha",
    latitude: 24.1,
    longitude: 51.5,
    segment: "passengers",
    arrival: "UAE",
    departure: "KSA",
    total_volume: 1000,
    avg_daily_volume: 100,
    max_daily_volume: 300,
    days_count: 10,
    date_min: "2026-01-01",
    date_max: "2026-06-01",
    ...overrides,
  };
}

describe("transformPortSummary", () => {
  it("marks isReal=true only when an actual value is present", () => {
    const withActual = transformPortSummary(summary({ today_actual_passenger: 500 }));
    expect(withActual.isReal).toBe(true);

    const predictionOnly = transformPortSummary(summary({ today_predicted_passenger: 500 }));
    expect(predictionOnly.isReal).toBe(false);
  });

  it("prefers actual over predicted for the headline total", () => {
    const card = transformPortSummary(
      summary({ today_predicted_passenger: 100, today_actual_passenger: 250, today_actual_cargo: 50 }),
    );
    expect(card.totalToday).toBe(300);
  });

  it("derives congestion from capacity utilization when present", () => {
    const card = transformPortSummary(summary({ capacity_utilization_pct: 95 }));
    expect(card.congestionLevel).toBe("severe");
  });

  it("uses canonical port name/coords from the seed, not the API", () => {
    const card = transformPortSummary(summary({ port_cd: 31, port_name: "WRONG" }));
    expect(card.nameEn).toBe("Al-Batha");
    expect(card.latitude).toBeCloseTo(24.14066, 4);
  });
});

describe("buildPortCards", () => {
  it("returns all 11 ports, flagging ports without a summary as hasData=false", () => {
    const cards = buildPortCards([summary({ port_cd: 31, today_predicted_passenger: 10 })]);
    expect(cards).toHaveLength(11);
    expect(cards.find((c) => c.portCd === "31")?.hasData).toBe(true);
    expect(cards.find((c) => c.portCd === "66")?.hasData).toBe(false);
  });
});

describe("buildForecastSeries", () => {
  const points: ForecastPoint[] = [
    { port_cd: 31, date: "2026-05-30", group: 1, direction: "in", segment: "passengers", predicted: 80, actual: 90 },
    { port_cd: 31, date: "2026-06-02", group: 1, direction: "in", segment: "passengers", predicted: 120, actual: null },
    { port_cd: 31, date: "2026-05-31", group: 1, direction: "in", segment: "passengers", predicted: 100, actual: 95 },
  ];

  it("sorts by date and flags today/future as prediction", () => {
    const series = buildForecastSeries(points, "2026-06-01");
    expect(series.map((p) => p.date)).toEqual(["2026-05-30", "2026-05-31", "2026-06-02"]);
    expect(series[0]!.isPrediction).toBe(false);
    expect(series[2]!.isPrediction).toBe(true);
  });
});

describe("buildDayDetail", () => {
  const hours: HourlyForecastPoint[] = [
    { port_cd: 31, group: 1, date: "2026-06-01", hour: 8, predicted: 40 },
    { port_cd: 31, group: 1, date: "2026-06-01", hour: 18, predicted: 120 },
    { port_cd: 31, group: 1, date: "2026-06-01", hour: 12, predicted: 70 },
  ];

  it("identifies the peak hour and totals the day", () => {
    const detail = buildDayDetail(hours, "2026-06-01", 1);
    expect(detail.peakHour).toBe(18);
    expect(detail.peakValue).toBe(120);
    expect(detail.total).toBe(230);
    expect(detail.hours).toHaveLength(24);
  });
});
