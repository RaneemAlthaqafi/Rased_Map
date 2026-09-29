import type { QmoRunResult } from "../../lib/api/rased-api";

type Dependencies = {
  dates: (scenario: number, port: string) => Promise<string[]>;
  calculate: (scenario: number, params: { port_name: string; date: string }) => Promise<QmoRunResult>;
  progress: (completed: number, total: number, port: string, date: string) => void;
};

// Keep each request bounded without dropping dates or changing the QMO equations.
export async function calculateAllPorts(scenario: number, ports: string[], deps: Dependencies) {
  const work: { port_name: string; date: string }[] = [];
  for (const port of [...new Set(ports)]) {
    const dates = await deps.dates(scenario, port);
    for (const date of [...new Set(dates)].sort()) work.push({ port_name: port, date });
  }
  if (!work.length) throw new Error("No forecast dates available for calculation");
  const result: QmoRunResult = { scenario_id: scenario, port: "all", lanes_rows: 0,
    daily_metrics_rows: 0, shift_summary_rows: 0, dates_processed: 0, duration_ms: 0 };
  const completedDates = new Set<string>();
  for (const [index, item] of work.entries()) {
    deps.progress(index, work.length, item.port_name, item.date);
    const part = await deps.calculate(scenario, item);
    result.lanes_rows += part.lanes_rows;
    result.daily_metrics_rows += part.daily_metrics_rows;
    result.shift_summary_rows += part.shift_summary_rows;
    result.duration_ms! += part.duration_ms ?? 0;
    completedDates.add(item.date);
    deps.progress(index + 1, work.length, item.port_name, item.date);
  }
  result.dates_processed = completedDates.size;
  return result;
}
