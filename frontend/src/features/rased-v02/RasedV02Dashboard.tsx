"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import {
  congestionLabels,
  events,
  flowLabels,
  getAlerts,
  getDefaultMovement,
  getKpis,
  getMovementPoints,
  getPort,
  movementLabels,
  movementOptionsByFlow,
  normalizeMovement,
  periodLabels,
  ports,
} from "./data";
import type { CongestionLevel, FlowType, MovementPoint, MovementType, Period, Port, Scope } from "./types";

type CongestionFilter = "all" | CongestionLevel;

const basePath = (process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "").replace(/\/+$/, "");
const defaultFrom = "17/06/2026";
const defaultTo = "17/06/2026";

function readPeriod(value: string | null): Period {
  return value === "week" || value === "month" ? value : "today";
}

function readFlow(value: string | null): FlowType {
  return value === "trucks" ? "trucks" : "passengers";
}

function readMovement(value: string | null, flow: FlowType): MovementType {
  const raw = value as MovementType | null;
  return raw ? normalizeMovement(flow, raw) : getDefaultMovement(flow);
}

function readScope(value: string | null): Scope {
  return value === "port" ? "port" : "overview";
}

function formatNumber(value: number | undefined, flow: FlowType) {
  if (typeof value !== "number") return "";
  const formatted = value >= 1000 ? value.toLocaleString("en-US") : String(value);
  return flow === "passengers" ? `${formatted} مسافر` : `${formatted} شاحنة`;
}

function routeQuery(params: Record<string, string | null | undefined>) {
  const next = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) next.set(key, value);
  });
  return next.toString();
}

export function RasedV02Dashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const period = readPeriod(searchParams.get("period"));
  const flow = readFlow(searchParams.get("flow"));
  const movement = readMovement(searchParams.get("movement"), flow);
  const scope = readScope(searchParams.get("scope"));
  const port = getPort(searchParams.get("port") ?? undefined);
  const fromDate = searchParams.get("from") ?? defaultFrom;
  const toDate = searchParams.get("to") ?? defaultTo;
  const [searchTerm, setSearchTerm] = useState("");
  const [congestionFilter, setCongestionFilter] = useState<CongestionFilter>("all");

  const activeScope: Scope = scope === "port" ? "port" : "overview";
  const selectedPort = activeScope === "port" ? port : null;

  const updateDashboard = (patch: Partial<{
    scope: Scope;
    port: string;
    period: Period;
    flow: FlowType;
    movement: MovementType;
    from: string;
    to: string;
  }>) => {
    const nextFlow = patch.flow ?? flow;
    const nextMovement = patch.flow
      ? getDefaultMovement(nextFlow)
      : normalizeMovement(nextFlow, patch.movement ?? movement);
    const query = routeQuery({
      scope: patch.scope ?? activeScope,
      port: patch.scope === "overview" ? null : patch.port ?? selectedPort?.id,
      period: patch.period ?? period,
      flow: nextFlow,
      movement: nextMovement,
      from: patch.from ?? fromDate,
      to: patch.to ?? toDate,
    });
    router.push(`${basePath}/dashboard?${query}`);
  };

  const resourceHref = `${basePath}/resources?${routeQuery({
    port: selectedPort?.id ?? "raqai",
    period,
    flow,
    movement,
    from: fromDate,
    to: toDate,
  })}`;

  return (
    <div className="v02-shell" dir="rtl">
      <DashboardHeader />
      <main className="v02-main">
        <KpiStrip period={period} flow={flow} />
        <FilterBar
          searchTerm={searchTerm}
          onSearchTerm={setSearchTerm}
          fromDate={fromDate}
          toDate={toDate}
          period={period}
          flow={flow}
          movement={movement}
          congestionFilter={congestionFilter}
          onCongestionFilter={setCongestionFilter}
          onPeriod={(value) => updateDashboard({ period: value })}
          onFlow={(value) => updateDashboard({ flow: value })}
          onMovement={(value) => updateDashboard({ movement: value })}
        />

        <section className="v02-workspace" aria-label="لوحة معلومات حركة المنافذ">
          <aside className="v02-column v02-column-left">
            {selectedPort ? (
              <PortContextPanel
                port={selectedPort}
                period={period}
                flow={flow}
                movement={movement}
                resourceHref={resourceHref}
              />
            ) : (
              <OverviewInsights searchTerm={searchTerm} flow={flow} onSelectPort={(id) => updateDashboard({ scope: "port", port: id })} />
            )}
          </aside>

          <section className="v02-map-panel">
            <OperationalMap
              selectedPort={selectedPort}
              searchTerm={searchTerm}
              congestionFilter={congestionFilter}
              onSelectPort={(id) => updateDashboard({ scope: "port", port: id })}
              onOverview={() => updateDashboard({ scope: "overview", port: undefined })}
            />
          </section>

          <aside className="v02-column v02-column-right">
            <MovementChart
              period={period}
              flow={flow}
              movement={movement}
              scope={activeScope}
              port={selectedPort ?? undefined}
            />
            <AlertsPanel flow={flow} movement={movement} port={selectedPort ?? undefined} />
          </aside>
        </section>
      </main>
      <div className="v02-footer">
        <span>آخر تحديث: 17 يونيو 2026 - 13:25</span>
        <span>جميع الأوقات حسب التوقيت المحلي</span>
      </div>
    </div>
  );
}

export function DashboardHeader() {
  const logo = `${basePath}/logos/zatca-logo.png`;
  return (
    <header className="v02-header">
      <div className="v02-header-actions" aria-label="إجراءات">
        <button className="v02-icon-button" aria-label="الملف الشخصي"><span className="v02-line-icon user" /></button>
        <button className="v02-icon-button" aria-label="التنبيهات"><span className="v02-line-icon bell" /></button>
        <button className="v02-lang-button" type="button">English</button>
        <button className="v02-logout-button" type="button">تسجيل الخروج</button>
      </div>
      <div className="v02-brand">
        <div>
          <h1>راصد · معلومات حركة المنافذ</h1>
          <p>متابعة تشغيلية لحركة الركاب والشاحنات والتنبؤ بالازدحام</p>
        </div>
        <img src={logo} alt="هيئة الزكاة والضريبة والجمارك" />
      </div>
    </header>
  );
}

function KpiStrip({ period, flow }: { period: Period; flow: FlowType }) {
  return (
    <section className="v02-kpi-strip" aria-label="المؤشرات الرئيسية">
      {getKpis(period, flow).map((card) => (
        <article className="v02-kpi-card" key={card.label}>
          <div>
            <span className="v02-kpi-label">{card.label}</span>
            <strong>{card.value}</strong>
            <span className="v02-kpi-unit">{card.unit}</span>
          </div>
          <IconGlyph name={card.icon} />
        </article>
      ))}
    </section>
  );
}

function FilterBar({
  searchTerm,
  onSearchTerm,
  fromDate,
  toDate,
  period,
  flow,
  movement,
  congestionFilter,
  onCongestionFilter,
  onPeriod,
  onFlow,
  onMovement,
}: {
  searchTerm: string;
  onSearchTerm: (value: string) => void;
  fromDate: string;
  toDate: string;
  period: Period;
  flow: FlowType;
  movement: MovementType;
  congestionFilter: CongestionFilter;
  onCongestionFilter: (value: CongestionFilter) => void;
  onPeriod: (value: Period) => void;
  onFlow: (value: FlowType) => void;
  onMovement: (value: MovementType) => void;
}) {
  return (
    <section className="v02-filter-bar" aria-label="الفلاتر">
      <label className="v02-search">
        <span className="v02-visually-hidden">بحث عن منفذ</span>
        <input value={searchTerm} onChange={(event) => onSearchTerm(event.target.value)} placeholder="بحث عن منفذ" />
        <span className="v02-search-icon" />
      </label>
      <DatePill label="من" value={fromDate} />
      <DatePill label="إلى" value={toDate} />
      <SegmentedControl
        label="الفترة"
        value={period}
        options={[
          ["today", periodLabels.today],
          ["week", periodLabels.week],
          ["month", periodLabels.month],
        ]}
        onChange={(value) => onPeriod(value as Period)}
      />
      <SegmentedControl
        label="مستوى الازدحام"
        value={congestionFilter}
        options={[
          ["all", "عام"],
          ["low", congestionLabels.low],
          ["medium", congestionLabels.medium],
          ["high", congestionLabels.high],
          ["severe", congestionLabels.severe],
        ]}
        onChange={(value) => onCongestionFilter(value as CongestionFilter)}
      />
      <SegmentedControl
        label="نوع التدفق"
        value={flow}
        options={[
          ["passengers", flowLabels.passengers],
          ["trucks", flowLabels.trucks],
        ]}
        onChange={(value) => onFlow(value as FlowType)}
      />
      <SegmentedControl
        label="نوع الحركة"
        value={movement}
        options={movementOptionsByFlow[flow].map((item) => [item, movementLabels[item]])}
        onChange={(value) => onMovement(value as MovementType)}
      />
    </section>
  );
}

function DatePill({ label, value }: { label: string; value: string }) {
  return (
    <div className="v02-date-pill">
      <span>{label}</span>
      <strong>{value}</strong>
      <span className="v02-line-icon calendar" />
    </div>
  );
}

function SegmentedControl({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}) {
  return (
    <div className="v02-segment-group">
      <span className="v02-filter-label">{label}</span>
      <div className="v02-segmented" role="group" aria-label={label}>
        {options.map(([key, text]) => (
          <button
            className={key === value ? "is-active" : ""}
            key={key}
            type="button"
            onClick={() => onChange(key)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function OverviewInsights({
  searchTerm,
  flow,
  onSelectPort,
}: {
  searchTerm: string;
  flow: FlowType;
  onSelectPort: (id: string) => void;
}) {
  const visiblePorts = useMemo(() => {
    const normalized = searchTerm.trim();
    return ports
      .filter((port) => !normalized || port.nameAr.includes(normalized) || port.borderAr.includes(normalized))
      .slice(0, 5);
  }, [searchTerm]);

  return (
    <>
      <PanelCard title="أكثر المنافذ ازدحامًا">
        <div className="v02-busiest-list">
          {visiblePorts.map((port, index) => (
            <button className="v02-busiest-row" type="button" key={port.id} onClick={() => onSelectPort(port.id)}>
              <span className="v02-rank">{index + 1}</span>
              <span className={`v02-dot level-${port.congestionLevel}`} />
              <span className="v02-port-name">{port.nameAr}</span>
              <strong>{port.rankValue}</strong>
              <Sparkline values={port.sparkline} />
            </button>
          ))}
        </div>
      </PanelCard>
      <PanelCard title="الحركة اليوم بالساعة">
        <MiniActualChart flow={flow} />
      </PanelCard>
    </>
  );
}

function PortContextPanel({
  port,
  period,
  flow,
  movement,
  resourceHref,
}: {
  port: Port;
  period: Period;
  flow: FlowType;
  movement: MovementType;
  resourceHref: string;
}) {
  return (
    <>
      <PanelCard title={`${port.nameAr} · تفاصيل المنفذ`}>
        <div className="v02-port-context">
          <p>{port.borderAr}</p>
          <div className="v02-context-grid">
            <Metric label="مستوى الازدحام" value={congestionLabels[port.congestionLevel]} tone={port.congestionLevel} />
            <Metric label="زمن الانتظار الحالي" value={port.waitLabel} />
            <Metric label={flow === "passengers" ? "الحركة اليوم" : "حركة الشاحنات"} value={flow === "passengers" ? "2,450" : "1,120"} />
            <Metric label="نوع الحركة" value={movementLabels[movement]} />
          </div>
        </div>
      </PanelCard>
      <PanelCard title="الحركة اليوم بالساعة">
        <MiniActualChart flow={flow} />
      </PanelCard>
      <PanelCard title="الموارد المقترحة">
        <div className="v02-resource-mini">
          {[
            ["06:00–14:00", "توزيع قياسي"],
            ["14:00–22:00", "تعزيز الموارد"],
            ["22:00–06:00", "الحفاظ على التوزيع"],
          ].map(([shift, action]) => (
            <div key={shift}>
              <strong>{shift}</strong>
              <span>{action}</span>
            </div>
          ))}
        </div>
        <Link className="v02-primary-link" href={resourceHref}>
          إدارة الموارد
        </Link>
      </PanelCard>
    </>
  );
}

function OperationalMap({
  selectedPort,
  searchTerm,
  congestionFilter,
  onSelectPort,
  onOverview,
}: {
  selectedPort: Port | null;
  searchTerm: string;
  congestionFilter: CongestionFilter;
  onSelectPort: (id: string) => void;
  onOverview: () => void;
}) {
  const normalized = searchTerm.trim();
  const visiblePorts = ports.filter((port) => {
    const matchesTerm = !normalized || port.nameAr.includes(normalized) || port.borderAr.includes(normalized);
    const matchesLevel = congestionFilter === "all" || port.congestionLevel === congestionFilter;
    return matchesTerm && matchesLevel;
  });

  return (
    <div className="v02-map-card">
      <div className="v02-map-toolbar">
        <button type="button" onClick={onOverview}>المنافذ البرية</button>
        <div>
          <button type="button" aria-label="تكبير">+</button>
          <button type="button" aria-label="تصغير">−</button>
        </div>
      </div>
      <div className="v02-map-canvas" aria-label="خريطة المنافذ البرية">
        <svg className="v02-kingdom-lines" viewBox="0 0 100 100" aria-hidden="true">
          <path d="M25 20 C39 12 55 16 69 25 C80 35 84 55 75 72 C66 88 42 90 28 76 C15 62 12 37 25 20Z" />
          <path d="M41 22 C43 34 50 37 58 38" />
          <path d="M58 38 C67 40 72 47 76 53" />
          <path d="M58 38 C52 48 51 64 48 79" />
          <path d="M58 38 C43 44 31 49 23 56" />
          <path d="M58 38 C50 31 37 30 27 31" />
        </svg>
        <span className="v02-region-label region-iraq">العراق</span>
        <span className="v02-region-label region-kuwait">الكويت</span>
        <span className="v02-region-label region-jordan">الأردن</span>
        <span className="v02-region-label region-uae">الإمارات</span>
        <span className="v02-region-label region-oman">عمان</span>
        <span className="v02-region-label region-saudi">المملكة العربية السعودية</span>
        {visiblePorts.map((port) => {
          const isSelected = selectedPort?.id === port.id;
          return (
            <button
              className={`v02-map-port level-${port.congestionLevel} ${isSelected ? "is-selected" : ""}`}
              style={{ left: `${port.x}%`, top: `${port.y}%` }}
              key={port.id}
              type="button"
              onClick={() => onSelectPort(port.id)}
            >
              <span className="v02-port-pulse" />
              <span className="v02-port-label">{port.nameAr}</span>
            </button>
          );
        })}
        <div className="v02-map-legend">
          <span>حجم الحركة</span>
          {(["low", "medium", "high", "severe"] as CongestionLevel[]).map((level) => (
            <i className={`level-${level}`} key={level} title={congestionLabels[level]} />
          ))}
          <span>مرتفع</span>
        </div>
      </div>
    </div>
  );
}

function MovementChart({
  period,
  flow,
  movement,
  scope,
  port,
}: {
  period: Period;
  flow: FlowType;
  movement: MovementType;
  scope: Scope;
  port?: Port;
}) {
  const points = getMovementPoints(period, flow, movement, scope, port?.id);
  const title =
    period === "today"
      ? "الحركة اليوم بالساعة"
      : period === "week"
        ? "الحركة خلال الأسبوع"
        : "الحركة خلال الشهر";
  const subtitle = `${flowLabels[flow]} · ${movementLabels[movement]}`;
  const yLabel = flow === "passengers" ? "عدد المسافرين" : "عدد الشاحنات";

  return (
    <PanelCard title={title} eyebrow={subtitle} className="v02-movement-card">
      <div className="v02-chart-head">
        <span>{yLabel}</span>
        <ChartLegend period={period} />
      </div>
      {period === "today" ? (
        <ActualOnlyLineChart points={points} flow={flow} />
      ) : period === "week" ? (
        <WeeklyBarForecastChart points={points} />
      ) : (
        <MonthlyForecastChart points={points} />
      )}
    </PanelCard>
  );
}

function ChartLegend({ period }: { period: Period }) {
  if (period === "today") {
    return (
      <div className="v02-legend">
        <span><i className="actual" />الحركة الفعلية</span>
      </div>
    );
  }
  return (
    <div className="v02-legend">
      <span><i className="actual" />الفعلية</span>
      <span><i className="expected" />المتوقعة</span>
    </div>
  );
}

function ActualOnlyLineChart({ points, flow }: { points: MovementPoint[]; flow: FlowType }) {
  const values = points.map((point) => point.actual ?? 0);
  const max = Math.max(...values) * 1.15;
  const peakIndex = values.indexOf(Math.max(...values));
  const path = values.map((value, index) => {
    const x = 6 + (index / (values.length - 1)) * 88;
    const y = 82 - (value / max) * 64;
    return `${x},${y}`;
  }).join(" ");
  const peakValue = values[peakIndex];
  const peakX = 6 + (peakIndex / (values.length - 1)) * 88;
  const peakY = 82 - (peakValue / max) * 64;

  return (
    <div className="v02-line-chart">
      <svg viewBox="0 0 100 100" role="img" aria-label="شارت الحركة الفعلية فقط">
        <GridLines />
        <polyline className="v02-chart-line actual" points={path} />
        <circle className="v02-peak-dot" cx={peakX} cy={peakY} r="2.8" />
        <g className="v02-peak-callout">
          <rect x={Math.max(4, peakX - 12)} y={Math.max(5, peakY - 21)} width="24" height="15" rx="2.5" />
          <text x={peakX} y={Math.max(11, peakY - 13)}>ذروة</text>
          <text x={peakX} y={Math.max(17, peakY - 7)}>{formatNumber(peakValue, flow)}</text>
        </g>
      </svg>
      <AxisLabels labels={points.map((point) => point.label)} />
      <EventMarkers points={points} />
    </div>
  );
}

function WeeklyBarForecastChart({ points }: { points: MovementPoint[] }) {
  const max = Math.max(...points.flatMap((point) => [point.actual ?? 0, point.expected ?? 0])) * 1.16;
  const expectedPoints = points
    .map((point, index) => {
      if (typeof point.expected !== "number") return null;
      const x = 7 + (index / (points.length - 1)) * 86;
      const y = 82 - (point.expected / max) * 62;
      return `${x},${y}`;
    })
    .filter(Boolean)
    .join(" ");

  return (
    <div className="v02-line-chart">
      <svg viewBox="0 0 100 100" role="img" aria-label="شارت أسبوعي فعلي ومتوقع">
        <GridLines />
        {points.map((point, index) => {
          if (typeof point.actual !== "number") return null;
          const x = 4 + (index / points.length) * 91;
          const h = (point.actual / max) * 62;
          return (
            <g key={point.label}>
              <rect className="v02-bar actual" x={x} y={82 - h} width="7.5" height={h} rx="1.5" />
              <text className="v02-bar-label" x={x + 3.75} y={78 - h}>{point.actual.toLocaleString("en-US")}</text>
            </g>
          );
        })}
        <polyline className="v02-chart-line expected" points={expectedPoints} />
      </svg>
      <AxisLabels labels={points.map((point) => point.label)} />
      <EventMarkers points={points} />
    </div>
  );
}

function MonthlyForecastChart({ points }: { points: MovementPoint[] }) {
  const max = Math.max(...points.flatMap((point) => [point.actual ?? 0, point.expected ?? 0])) * 1.16;
  const actualPath = points.map((point, index) => {
    const value = point.actual ?? 0;
    const x = 7 + (index / (points.length - 1)) * 86;
    const y = 82 - (value / max) * 62;
    return `${x},${y}`;
  }).join(" ");
  const expectedPath = points.map((point, index) => {
    const value = point.expected ?? 0;
    const x = 7 + (index / (points.length - 1)) * 86;
    const y = 82 - (value / max) * 62;
    return `${x},${y}`;
  }).join(" ");
  const peak = points.reduce((best, point, index) => {
    const value = point.actual ?? 0;
    return value > best.value ? { index, value } : best;
  }, { index: 0, value: 0 });
  const peakX = 7 + (peak.index / (points.length - 1)) * 86;
  const peakY = 82 - (peak.value / max) * 62;

  return (
    <div className="v02-line-chart">
      <svg viewBox="0 0 100 100" role="img" aria-label="شارت شهري فعلي ومتوقع">
        <GridLines />
        <polyline className="v02-chart-line expected" points={expectedPath} />
        <polyline className="v02-chart-line actual" points={actualPath} />
        <circle className="v02-peak-dot" cx={peakX} cy={peakY} r="2.7" />
        <g className="v02-peak-callout">
          <rect x={Math.max(4, peakX - 12)} y={Math.max(5, peakY - 19)} width="24" height="14" rx="2.5" />
          <text x={peakX} y={Math.max(12, peakY - 11)}>{peak.value.toLocaleString("en-US")}</text>
        </g>
      </svg>
      <AxisLabels labels={points.map((point) => point.label)} />
      <EventMarkers points={points} />
    </div>
  );
}

function GridLines() {
  return (
    <g className="v02-grid-lines">
      <line x1="5" y1="20" x2="95" y2="20" />
      <line x1="5" y1="40" x2="95" y2="40" />
      <line x1="5" y1="60" x2="95" y2="60" />
      <line x1="5" y1="82" x2="95" y2="82" />
    </g>
  );
}

function AxisLabels({ labels }: { labels: string[] }) {
  return (
    <div className="v02-axis-labels">
      {labels.map((label) => <span key={label}>{label}</span>)}
    </div>
  );
}

function EventMarkers({ points }: { points: MovementPoint[] }) {
  return (
    <div className="v02-event-markers">
      {points.map((point) => (
        <span className={point.event ? "has-event" : ""} key={point.label} title={point.event || ""}>
          {point.event ? point.event : ""}
        </span>
      ))}
    </div>
  );
}

function AlertsPanel({ flow, movement, port }: { flow: FlowType; movement: MovementType; port?: Port }) {
  const alertPort = port ?? getPort("raqai");
  const cards = getAlerts(flow, movement, alertPort.id);
  return (
    <div className="v02-alert-stack">
      {cards.map((alert) => {
        const affectedPort = getPort(alert.portId);
        return (
          <article className={`v02-alert-card tone-${alert.tone}`} key={alert.titleAr}>
            <h3>{alert.titleAr}</h3>
            <div className="v02-alert-grid">
              <span>المنفذ المتأثر</span>
              <strong>{affectedPort.nameAr}</strong>
              <span>نوع الحركة</span>
              <strong>{movementLabels[alert.movementType]}</strong>
              <span>الوقت المتوقع</span>
              <strong>{alert.timeLabelAr}</strong>
              {alert.expectedCount && (
                <>
                  <span>العدد المتوقع</span>
                  <strong>{alert.expectedCount}</strong>
                </>
              )}
              {alert.impactAr && (
                <>
                  <span>التأثير المتوقع</span>
                  <strong>{alert.impactAr}</strong>
                </>
              )}
            </div>
            <p>{alert.descriptionAr}</p>
            <button type="button">عرض التفاصيل</button>
          </article>
        );
      })}
      <PanelCard title="الأحداث المؤثرة" compact>
        <InfluencingEvents limit={4} portId={port?.id} />
      </PanelCard>
    </div>
  );
}

export function InfluencingEvents({ limit = 3, portId }: { limit?: number; portId?: string }) {
  const visibleEvents = events
    .filter((event) => !portId || event.portId === portId || event.portId === "king-fahd")
    .slice(0, limit);

  return (
    <div className="v02-events-list">
      {visibleEvents.map((event) => {
        const port = getPort(event.portId);
        return (
          <div className={`v02-event-chip category-${event.category}`} key={event.id}>
            <strong>{event.titleAr}</strong>
            <span>{port.nameAr}</span>
            <small>{event.timeLabelAr}</small>
            <em>{event.impactLevel}</em>
          </div>
        );
      })}
      <button className="v02-ghost-link" type="button">عرض جميع الأحداث</button>
    </div>
  );
}

export function PanelCard({
  title,
  eyebrow,
  children,
  compact,
  className = "",
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <section className={`v02-panel ${compact ? "is-compact" : ""} ${className}`}>
      <div className="v02-panel-header">
        <h2>{title}</h2>
        {eyebrow && <span>{eyebrow}</span>}
      </div>
      {children}
    </section>
  );
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: CongestionLevel;
}) {
  return (
    <div className={`v02-metric ${tone ? `level-${tone}` : ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MiniActualChart({ flow }: { flow: FlowType }) {
  const points = getMovementPoints("today", flow, flow === "passengers" ? "arrival" : "freight", "overview");
  const values = points.map((point) => point.actual ?? 0);
  const max = Math.max(...values);
  const path = values.map((value, index) => {
    const x = 5 + (index / (values.length - 1)) * 90;
    const y = 78 - (value / max) * 58;
    return `${x},${y}`;
  }).join(" ");
  return (
    <div className="v02-mini-chart">
      <svg viewBox="0 0 100 90" aria-label="الحركة الفعلية">
        <GridLines />
        <polyline className="v02-chart-line actual" points={path} />
      </svg>
      <div className="v02-mini-caption">
        <span>الحركة الفعلية</span>
        <strong>{formatNumber(Math.max(...values), flow)}</strong>
      </div>
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = Math.max(1, max - min);
  const points = values.map((value, index) => {
    const x = 4 + (index / (values.length - 1)) * 48;
    const y = 24 - ((value - min) / span) * 18;
    return `${x},${y}`;
  }).join(" ");
  return (
    <svg className="v02-sparkline" viewBox="0 0 56 28" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
}

export function IconGlyph({ name }: { name: string }) {
  return <span className={`v02-glyph glyph-${name}`} aria-hidden="true" />;
}
