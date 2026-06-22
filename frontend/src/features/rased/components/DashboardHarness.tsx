"use client";

import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { useRealData } from "../api/useRealData";
import { RasedDashboard } from "./RasedDashboard";
import type { PanelSegment, Timeframe } from "../types";

/**
 * QA harness for the v0.2 operational dashboard. Renders the real
 * `RasedDashboard` against the dev backend with toggles for the dimensions the
 * spec requires — language, period, theme, flow, and the right-column collapse
 * — so all 10 scenarios can be exercised by hand:
 *   1-3) Arabic × day/week/month   4-6) English × day/week/month
 *   7) right column expanded       8) right column collapsed
 *   9) week chart click → secondary only  10) month chart click → secondary only
 */
export function DashboardHarness() {
  const { lang, setLang } = useI18n();
  const { ports, snapshots } = useRealData();

  const [timeframe, setTimeframe] = useState<Timeframe>("week");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [collapsed, setCollapsed] = useState(false);
  const [segment, setSegment] = useState<PanelSegment>("car_in");
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [drilldown, setDrilldown] = useState<string>(today);

  const port = useMemo(
    () => ports.find((p) => p.portCd === "35") ?? ports[0] ?? null,
    [ports],
  );

  const passengerDirection: 1 | 2 = segment === "car_out" ? 2 : 1;
  const cargoDirection: 3 | 4 = segment === "truck_out" ? 4 : 3;

  const Btn = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button type="button" className={on ? "is-on" : ""} onClick={onClick}>{children}</button>
  );

  return (
    <div className={`rased-shell rased-redesign-v02 rased-shell-${theme} rased-density-standard rased-dash-harness`}>
      <div className="rased-chart-harness-bar" dir={lang === "ar" ? "rtl" : "ltr"}>
        <h1>{lang === "ar" ? "مختبر اللوحة — Dashboard QA" : "Dashboard QA harness"}</h1>
        <div className="rased-chart-harness-controls">
          <Btn on={lang === "ar"} onClick={() => setLang(lang === "ar" ? "en" : "ar")}>{lang === "ar" ? "عربي" : "EN"}</Btn>
          <Btn on={theme === "dark"} onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}>{theme === "dark" ? "Dark" : "Light"}</Btn>
          <Btn on={timeframe === "day"} onClick={() => setTimeframe("day")}>Day</Btn>
          <Btn on={timeframe === "week"} onClick={() => setTimeframe("week")}>Week</Btn>
          <Btn on={timeframe === "month"} onClick={() => setTimeframe("month")}>Month</Btn>
          <Btn on={segment === "car_in"} onClick={() => setSegment("car_in")}>Passengers</Btn>
          <Btn on={segment === "truck_in"} onClick={() => setSegment("truck_in")}>Cargo</Btn>
          <Btn on={collapsed} onClick={() => setCollapsed((v) => !v)}>{collapsed ? "Expand right" : "Collapse right"}</Btn>
        </div>
      </div>

      <main className="rased-main rased-dash-harness-main">
        {port ? (
          <RasedDashboard
            key={`${port.portCd}-${timeframe}`}
            port={port}
            ports={ports}
            snapshots={snapshots}
            timeframe={timeframe}
            selectedDate={today}
            segment={segment}
            passengerDirection={passengerDirection}
            cargoDirection={cargoDirection}
            dateRange={null}
            congestionFilter="all"
            shellTheme={theme}
            lang={lang}
            selectedDrilldownDate={drilldown}
            onDrilldownDateChange={setDrilldown}
            rightColumnCollapsed={collapsed}
            onToggleRightColumn={() => setCollapsed((v) => !v)}
            onBackToMap={() => { /* harness: stay on dashboard */ }}
          />
        ) : (
          <div className="rased-dual-empty rased-dash-harness-empty">
            {lang === "ar" ? "لا توجد منافذ — تأكد من تشغيل الخادم" : "No ports — is the backend running?"}
          </div>
        )}
      </main>
    </div>
  );
}
