"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  flowLabels,
  getDefaultMovement,
  getPort,
  getResourceRows,
  movementLabels,
  movementOptionsByFlow,
  normalizeMovement,
  periodLabels,
} from "./data";
import { DashboardHeader, IconGlyph, InfluencingEvents, PanelCard } from "./RasedV02Dashboard";
import type { FlowType, MovementType, Period, ResourceRow } from "./types";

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

function routeQuery(params: Record<string, string | null | undefined>) {
  const next = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) next.set(key, value);
  });
  return next.toString();
}

export function RasedV02Resources() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const period = readPeriod(searchParams.get("period"));
  const flow = readFlow(searchParams.get("flow"));
  const movement = readMovement(searchParams.get("movement"), flow);
  const port = getPort(searchParams.get("port") ?? "raqai");
  const fromDate = searchParams.get("from") ?? defaultFrom;
  const toDate = searchParams.get("to") ?? defaultTo;
  const rows = getResourceRows(period);
  const chartTitle =
    period === "today"
      ? "توزيع الموارد حسب الفترة"
      : period === "week"
        ? "خطة الموارد خلال الأسبوع"
        : "خطة الموارد خلال الشهر";

  const update = (patch: Partial<{ period: Period; flow: FlowType; movement: MovementType }>) => {
    const nextFlow = patch.flow ?? flow;
    const nextMovement = patch.flow
      ? getDefaultMovement(nextFlow)
      : normalizeMovement(nextFlow, patch.movement ?? movement);
    router.push(`${basePath}/resources?${routeQuery({
      port: port.id,
      period: patch.period ?? period,
      flow: nextFlow,
      movement: nextMovement,
      from: fromDate,
      to: toDate,
    })}`);
  };

  const dashboardHref = `${basePath}/dashboard?${routeQuery({
    scope: "port",
    port: port.id,
    period,
    flow,
    movement,
    from: fromDate,
    to: toDate,
  })}`;

  return (
    <div className="v02-shell v02-resource-shell" dir="rtl">
      <DashboardHeader />
      <main className="v02-main">
        <section className="v02-resource-title">
          <div>
            <span>{port.nameAr}</span>
            <h1>إدارة الموارد</h1>
            <p>تخطيط وتوزيع الموارد حسب الطلب والوقت</p>
          </div>
          <Link href={dashboardHref}>العودة لتفاصيل المنفذ</Link>
        </section>

        <section className="v02-filter-bar v02-resource-filter" aria-label="فلاتر إدارة الموارد">
          <label className="v02-search">
            <span className="v02-visually-hidden">بحث عن منفذ</span>
            <input defaultValue={port.nameAr} placeholder="بحث عن منفذ" />
            <span className="v02-search-icon" />
          </label>
          <DatePill label="من" value={fromDate} />
          <DatePill label="إلى" value={toDate} />
          <ResourceSegment
            label="الفترة"
            value={period}
            options={[
              ["today", periodLabels.today],
              ["week", periodLabels.week],
              ["month", periodLabels.month],
            ]}
            onChange={(value) => update({ period: value as Period })}
          />
          <ResourceSegment
            label="نوع التدفق"
            value={flow}
            options={[
              ["passengers", flowLabels.passengers],
              ["trucks", flowLabels.trucks],
            ]}
            onChange={(value) => update({ flow: value as FlowType })}
          />
          <ResourceSegment
            label="نوع الحركة"
            value={movement}
            options={movementOptionsByFlow[flow].map((key) => [key, movementLabels[key]])}
            onChange={(value) => update({ movement: value as MovementType })}
          />
        </section>

        <section className="v02-kpi-strip v02-resource-summary" aria-label="ملخص إدارة الموارد">
          {resourceSummary(period).map((card) => (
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

        <section className="v02-resource-layout">
          <div className="v02-resource-primary">
            <PanelCard title={chartTitle} className="v02-resource-chart-card">
              <ResourceStackedChart rows={rows} />
            </PanelCard>
            <PanelCard title="خطة التوزيع المبسطة">
              <SimpleDistributionTable rows={rows} />
            </PanelCard>
          </div>

          <aside className="v02-resource-side">
            <PanelCard title="الأحداث المؤثرة">
              <InfluencingEvents limit={3} portId={port.id} />
            </PanelCard>
            <PanelCard title="توصيات سريعة">
              <QuickRecommendations period={period} />
            </PanelCard>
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

function resourceSummary(period: Period) {
  if (period === "today") {
    return [
      { label: "أكثر فترة ازدحامًا", value: "14:00 – 22:00", unit: "فترة الذروة", icon: "calendar" },
      { label: "إجمالي الكوادر", value: "145", unit: "كوادر", icon: "passenger" },
      { label: "المسارات المفتوحة", value: "9", unit: "مسارات", icon: "network" },
      { label: "أعلى عملية", value: "جوازات", unit: "78 كوادر مطلوبة", icon: "freight" },
    ];
  }

  if (period === "week") {
    return [
      { label: "أكثر يوم ازدحامًا", value: "الاثنين", unit: "7,842 حركة", icon: "calendar" },
      { label: "إجمالي الكوادر", value: "612", unit: "خلال الأسبوع", icon: "passenger" },
      { label: "المسارات المفتوحة", value: "9", unit: "متوسط يومي", icon: "network" },
      { label: "أعلى عملية", value: "شحن", unit: "تعزيز مطلوب", icon: "freight" },
    ];
  }

  return [
    { label: "أكثر أسبوع ازدحامًا", value: "الأسبوع 3", unit: "21 – 27 يونيو", icon: "calendar" },
    { label: "إجمالي الكوادر", value: "145", unit: "الموصى بها هذا الشهر", icon: "passenger" },
    { label: "المسارات المفتوحة", value: "9", unit: "مسارات", icon: "network" },
    { label: "أعلى عملية", value: "المسارات", unit: "78 كوادر مطلوبة", icon: "freight" },
  ];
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

function ResourceSegment({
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

function ResourceStackedChart({ rows }: { rows: ResourceRow[] }) {
  const max = Math.max(...rows.map((row) => total(row)));
  return (
    <div className="v02-resource-chart" aria-label="شارت توزيع الموارد">
      <div className="v02-resource-legend">
        <span><i className="passport" />جوازات</span>
        <span><i className="vehicles" />مركبات</span>
        <span><i className="inspection" />تفتيش</span>
        <span><i className="freight" />شحن</span>
      </div>
      <div className="v02-stacked-bars">
        {rows.map((row) => {
          const rowTotal = total(row);
          return (
            <div className="v02-stacked-item" key={row.label}>
              <strong>{rowTotal}</strong>
              <div className="v02-stacked-bar" style={{ height: `${Math.max(120, (rowTotal / max) * 240)}px` }}>
                <span className="passport" style={{ height: `${(row.passport / rowTotal) * 100}%` }}>{row.passport}</span>
                <span className="vehicles" style={{ height: `${(row.vehicles / rowTotal) * 100}%` }}>{row.vehicles}</span>
                <span className="inspection" style={{ height: `${(row.inspection / rowTotal) * 100}%` }}>{row.inspection}</span>
                <span className="freight" style={{ height: `${(row.freight / rowTotal) * 100}%` }}>{row.freight}</span>
              </div>
              <em>{row.label}</em>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SimpleDistributionTable({ rows }: { rows: ResourceRow[] }) {
  return (
    <div className="v02-table-wrap">
      <table className="v02-resource-table">
        <thead>
          <tr>
            <th>الفترة</th>
            <th>جوازات</th>
            <th>مركبات</th>
            <th>تفتيش</th>
            <th>شحن</th>
            <th>الإجمالي</th>
            <th>الإجراء المقترح</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td>{row.label}</td>
              <td>{row.passport}</td>
              <td>{row.vehicles}</td>
              <td>{row.inspection}</td>
              <td>{row.freight}</td>
              <td><strong>{total(row)}</strong></td>
              <td>{row.actionAr}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QuickRecommendations({ period }: { period: Period }) {
  const items = period === "today"
    ? ["تعزيز الجوازات في فترة الذروة", "دعم مسار المركبات", "زيادة التفتيش في الفترة المسائية"]
    : period === "week"
      ? ["رفع جاهزية الاثنين", "توزيع فرق الدعم قبل الذروة", "متابعة أعمال الطريق يوم السبت"]
      : ["تعزيز كوادر الأسبوع 3", "توسيع مسارات المركبات", "تفعيل الدعم المتنقل عند الزيادة"];

  return (
    <div className="v02-recommendations">
      {items.map((item) => (
        <div key={item}>
          <strong>{item}</strong>
          <span>إجراء تشغيلي مقترح</span>
        </div>
      ))}
      <div className="v02-resource-actions">
        <button type="button">اعتماد</button>
        <button type="button">تصدير</button>
        <button type="button">إغلاق</button>
      </div>
    </div>
  );
}

function total(row: ResourceRow) {
  return row.passport + row.vehicles + row.inspection + row.freight;
}
