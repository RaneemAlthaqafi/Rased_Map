"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { ForecastPoint, EventInfo } from "@/lib/api/rased-api";
import { fetchHourlyForecast, fetchEvents, type HourlyForecastPoint } from "@/lib/api/rased-api";
import type { PortSeed } from "../data/ports";
import { formatDateFull, formatNum } from "../lib/format";
import { colorForGroup } from "../lib/colors";

interface Props {
  port: PortSeed;
  date: string;                    // YYYY-MM-DD
  forecastRows: ForecastPoint[];   // already loaded for the parent port
  /** Which traffic family the user clicked into.
   *  - "passenger": only show قدوم + مغادرة (groups 1 + 2)
   *  - "cargo":     only show استيراد + تصدير (groups 3 + 4)
   *  - "all":       show all four (legacy behaviour) */
  kind?: "passenger" | "cargo" | "all";
  /** The exact chart filter active when the day was opened. */
  activeGroup?: 1 | 2 | 3 | 4 | null;
  lang: "ar" | "en";
  onClose: () => void;
}

const AR_DAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type TrafficGroup = 1 | 2 | 3 | 4;

const GROUP_META: Record<TrafficGroup, { ar: string; en: string; accent: string; class: "passenger" | "cargo" }> = {
  1: { ar: "قدوم المسافرين", en: "Passenger Arrival", accent: colorForGroup(1), class: "passenger" },
  2: { ar: "مغادرة المسافرين", en: "Passenger Departure", accent: colorForGroup(2), class: "passenger" },
  3: { ar: "استيراد الشحن", en: "Cargo Import", accent: colorForGroup(3), class: "cargo" },
  4: { ar: "تصدير الشحن", en: "Cargo Export", accent: colorForGroup(4), class: "cargo" },
};

const GROUP_FILTER_LABELS: Record<TrafficGroup, { ar: string; en: string }> = {
  1: { ar: "قدوم", en: "Arrival" },
  2: { ar: "مغادرة", en: "Departure" },
  3: { ar: "استيراد", en: "Import" },
  4: { ar: "تصدير", en: "Export" },
};

/**
 * Glassmorphic day-details side panel — opens when the user clicks a date in
 * the General-tab chart. Sits on the opposite side of the operational panel
 * and shows that day's complete picture: per-group predicted/actual/CI plus a
 * 24-hour breakdown for each group.
 */
export function DayDetailsPanel({ port, date, forecastRows, kind = "all", activeGroup = null, lang, onClose }: Props) {
  const isAr = lang === "ar";
  const portCdNum = parseInt(port.portCd, 10);

  // Pick the group ids available in this detail panel based on the direction
  // selected in the operational panel. This panel reflects that selection; it
  // does not own another interactive filter.
  const filterGroups = useMemo<ReadonlyArray<TrafficGroup>>(
    () => (
      kind === "passenger" ? [1, 2] :
      kind === "cargo"     ? [3, 4] :
                             [1, 2, 3, 4]
    ),
    [kind],
  );
  const activeVisibleGroup = activeGroup && filterGroups.includes(activeGroup) ? activeGroup : null;
  const visibleGroups: ReadonlyArray<TrafficGroup> = activeVisibleGroup ? [activeVisibleGroup] : filterGroups;
  const activeMeta = activeVisibleGroup ? GROUP_META[activeVisibleGroup] : null;
  const activeLabel = activeVisibleGroup ? GROUP_FILTER_LABELS[activeVisibleGroup] : null;

  const sectionLabel =
    kind === "passenger" ? (isAr ? "حركة المسافرين" : "Passenger traffic") :
    kind === "cargo"     ? (isAr ? "حركة الشحن"   : "Cargo traffic") :
                           (isAr ? "أحجام الحركة لليوم" : "Daily traffic volumes");

  // Allow ESC to close — small UX detail that adds polish.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Events for this exact day — drives the "why is there congestion?" panel.
  const [events, setEvents] = useState<EventInfo[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    if (!Number.isFinite(portCdNum)) { setEventsLoading(false); return; }
    setEventsLoading(true);
    fetchEvents({ port_cd: portCdNum, date })
      .then((rs) => { if (!cancelled) { setEvents(rs); setEventsLoading(false); } })
      .catch(() => { if (!cancelled) { setEvents([]); setEventsLoading(false); } });
    return () => { cancelled = true; };
  }, [portCdNum, date]);

  // Slice the forecast rows for this exact date.
  const dayRows = useMemo(
    () => forecastRows.filter((r) => r.date === date),
    [forecastRows, date]
  );
  const activeRow = activeVisibleGroup
    ? dayRows.find((row) => row.group === activeVisibleGroup)
    : null;
  const activeGap =
    activeRow?.predicted != null && activeRow?.actual != null
      ? activeRow.actual - activeRow.predicted
      : null;

  const dow = new Date(date + "T00:00:00Z").getUTCDay();
  const dayName = isAr ? AR_DAY[dow] : EN_DAY[dow];
  const dateLabel = formatDateFull(date, lang);

  return (
    <aside
      className={`rased-day-panel rased-day-panel-${isAr ? "ar" : "en"}`}
      dir={isAr ? "rtl" : "ltr"}
      role="dialog"
      aria-modal="false"
      aria-label={isAr ? "تفاصيل اليوم" : "Day details"}
    >
      <div className="rased-day-panel-glow" aria-hidden />

      <header className="rased-day-panel-head">
        <div className="rased-day-panel-eyebrow">
          {isAr ? "تفاصيل اليوم" : "Day details"} · {isAr ? port.nameAr : port.nameEn}
        </div>
        <h2 className="rased-day-panel-title">
          <span className="rased-day-panel-day">{dayName}</span>
          <span className="rased-day-panel-date">{dateLabel}</span>
        </h2>
        <button
          type="button"
          className="rased-day-panel-close"
          aria-label={isAr ? "إغلاق" : "Close"}
          onClick={onClose}
        >
          ✕
        </button>
      </header>

      <div className="rased-day-panel-body">
        {/* Events — explains *why* this day spikes (F1, Eid, marathons, etc.) */}
        {!eventsLoading && events.length > 0 && (
          <div className="rased-day-events">
            <div className="rased-day-events-head">
              <span className="rased-day-events-icon" aria-hidden>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </span>
              <span className="rased-day-events-title">
                {isAr ? "أحداث قد تفسّر الازدحام" : "Likely drivers of congestion"}
              </span>
              <span className="rased-day-events-count">{events.length}</span>
            </div>
            <div className="rased-day-events-list">
              {events.map((e, i) => (
                <EventRow key={`${e.country}-${i}`} ev={e} lang={lang} />
              ))}
            </div>
          </div>
        )}

        {/* At-a-glance KPIs — one summary card per group, scoped to the
            chart the user clicked from (passengers OR cargo OR all). */}
        <section className="rased-day-section">
          <header className="rased-day-section-head">
            <span className="rased-day-section-title">{sectionLabel}</span>
            <span className="rased-day-section-hint">
              {isAr
                ? "متوقع مقابل فعلي لكل اتجاه — مع نسبة دقّة التنبؤ"
                : "Predicted vs. actual per direction — with forecast accuracy"}
            </span>
          </header>
          {activeMeta && activeLabel ? (
            <div className="rased-day-active-filters" aria-label={isAr ? "الاتجاه المعروض" : "Visible direction"}>
              <span
                className="rased-day-passive-filter"
                style={{ "--filter-accent": activeMeta.accent } as CSSProperties}
              >
                <span className="rased-day-active-filter-dot" aria-hidden />
                {isAr ? activeLabel.ar : activeLabel.en}
              </span>
              <span className="rased-day-filter-context" aria-label={isAr ? "ملخص الفلتر المعروض" : "Visible filter summary"}>
                <span>
                  <b>{isAr ? "المتوقع" : "Forecast"}</b>
                  {activeRow?.predicted != null ? formatNum(activeRow.predicted, lang) : "-"}
                </span>
                <span>
                  <b>{isAr ? "الفعلي" : "Actual"}</b>
                  {activeRow?.actual != null ? formatNum(activeRow.actual, lang) : "-"}
                </span>
                <span className={activeGap != null && activeGap > 0 ? "is-up" : activeGap != null && activeGap < 0 ? "is-down" : ""}>
                  <b>{isAr ? "الفرق" : "Gap"}</b>
                  {activeGap != null
                    ? `${activeGap > 0 ? "+" : ""}${formatNum(activeGap, lang)}`
                    : "-"}
                </span>
              </span>
            </div>
          ) : null}
          <div className={`rased-day-summary-grid ${visibleGroups.length === 2 ? "is-pair" : ""}`}>
            {visibleGroups.map((g) => {
              const r = dayRows.find((x) => x.group === g);
              const meta = GROUP_META[g];
              return (
                <SummaryCard
                  key={g}
                  label={isAr ? meta.ar : meta.en}
                  accent={meta.accent}
                  pred={r?.predicted ?? null}
                  act={r?.actual ?? null}
                  lang={lang}
                />
              );
            })}
          </div>
        </section>

        {/* Per-group detail rows + hourly micro-curve — same scope. */}
        <section className="rased-day-section">
          <header className="rased-day-section-head">
            <span className="rased-day-section-title">
              {isAr ? "التوزيع على ساعات اليوم" : "Hourly breakdown"}
            </span>
            <span className="rased-day-section-hint">
              {isAr
                ? "منحنى الـ ٢٤ ساعة لكل اتجاه مع تأشير ساعة الذروة"
                : "24-hour curve per direction with peak hour marked"}
            </span>
          </header>
          <div className="rased-day-groups">
            {visibleGroups.map((g) => {
              const r = dayRows.find((x) => x.group === g);
              if (!r) return null;
              const meta = GROUP_META[g];
              return (
                <GroupRow
                  key={g}
                  portCd={portCdNum}
                  date={date}
                  group={g}
                  row={r}
                  accent={meta.accent}
                  titleAr={meta.ar}
                  titleEn={meta.en}
                  lang={lang}
                />
              );
            })}
            {visibleGroups.every((g) => !dayRows.find((x) => x.group === g)) && (
              <div className="rased-day-empty">
                {isAr ? "لا توجد بيانات لهذا اليوم" : "No data for this date"}
              </div>
            )}
          </div>
        </section>
      </div>
    </aside>
  );
}

/* ── Big summary card (one per traffic class) ────────────────────────────── */
function SummaryCard({
  label, accent, pred, act, lang,
}: {
  label: string;
  accent: string;
  pred: number | null;
  act: number | null;
  lang: "ar" | "en";
}) {
  const isAr = lang === "ar";
  // Forecast accuracy: 100% when predicted == actual, falling toward 0 as the
  // gap widens. Only meaningful when we have both numbers.
  const accuracy =
    pred != null && act != null && pred > 0
      ? Math.max(0, Math.min(100, 100 - (Math.abs(act - pred) / pred) * 100))
      : null;

  // Map accuracy → traffic-light gradient: green at 100, amber mid, red low.
  const accuracyTone = (a: number) => {
    if (a >= 95) return { fg: "#1f9d6b", bg: "rgba(31,157,107,0.18)" };
    if (a >= 85) return { fg: "#4FCC8A", bg: "rgba(79,204,138,0.16)" };
    if (a >= 70) return { fg: "#E4A93C", bg: "rgba(228,169,60,0.18)" };
    if (a >= 55) return { fg: "#E58236", bg: "rgba(229,130,54,0.20)" };
    return { fg: "#E84A41", bg: "rgba(232,74,65,0.20)" };
  };
  const tone = accuracy != null ? accuracyTone(accuracy) : null;

  return (
    <div className="rased-day-summary-card">
      <div className="rased-day-summary-head">
        <span className="rased-day-summary-dot" style={{ background: accent, boxShadow: `0 0 8px ${accent}` }} />
        <span className="rased-day-summary-label">{label}</span>
      </div>

      <div className="rased-day-summary-figs">
        <div className="rased-day-fig">
          <span className="rased-day-fig-key">{isAr ? "متوقع" : "Predicted"}</span>
          <span className="rased-day-fig-val" style={{ color: accent }}>
            {pred != null ? formatNum(Math.round(pred), lang) : "—"}
          </span>
        </div>
        <div className="rased-day-fig">
          <span className="rased-day-fig-key">{isAr ? "فعلي" : "Actual"}</span>
          <span className="rased-day-fig-val" style={{ color: "#4FBBBD" }}>
            {act != null ? formatNum(Math.round(act), lang) : "—"}
          </span>
          {accuracy != null && tone && (
            <span
              className="rased-day-fig-accuracy"
              style={{ color: tone.fg, background: tone.bg }}
              title={isAr ? "نسبة دقّة التنبؤ" : "Forecast accuracy"}
            >
              <span className="rased-day-fig-accuracy-key">
                {isAr ? "دقّة" : "Accuracy"}
              </span>
              <span className="rased-day-fig-accuracy-val">
                {accuracy.toFixed(1)}%
              </span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── Event row — pretty pill with country + category + name ──────────────── */
function EventRow({ ev, lang }: { ev: EventInfo; lang: "ar" | "en" }) {
  const isAr = lang === "ar";
  const sev = (ev.type || "").toLowerCase();
  const sevClass =
    sev === "major" ? "is-major" :
    sev === "event" ? "is-event" :
    "is-minor";

  // Translate common country names to Arabic.
  const COUNTRY_AR: Record<string, string> = {
    "KSA": "السعودية", "UAE": "الإمارات", "Kuwait": "الكويت",
    "Bahrain": "البحرين", "Qatar": "قطر", "Jordan": "الأردن",
    "Oman": "عُمان", "ME": "الشرق الأوسط",
  };
  const country = isAr ? (COUNTRY_AR[ev.country] ?? ev.country) : ev.country;

  // Strip mojibake (the dataset has some Arabic embedded as cp1256 -> garbled).
  // Keep ASCII / clean Arabic only; if the name is mostly garbage, fall back.
  const cleanName = (() => {
    const raw = (ev.name || "").trim();
    // Heuristic: if more than 25% of chars are unmapped placeholder chars, drop.
    const bad = (raw.match(/[\uFFFD\u00BF\u00C2-\u00C3]/g) || []).length;
    if (raw.length > 0 && bad / raw.length > 0.25) {
      return raw.split("|")[0].trim() || raw;
    }
    return raw;
  })();

  return (
    <div className={`rased-day-event ${sevClass}`}>
      <div className="rased-day-event-meta">
        <span className="rased-day-event-country">{country}</span>
        {ev.category && (
          <span className="rased-day-event-cat">{ev.category}</span>
        )}
        {ev.type && (
          <span className={`rased-day-event-sev ${sevClass}`}>
            {isAr
              ? (sev === "major" ? "حدث رئيسي" : sev === "event" ? "حدث" : "ثانوي")
              : ev.type}
          </span>
        )}
      </div>
      <div className="rased-day-event-name">{cleanName}</div>
    </div>
  );
}

/* ── Per-group row with inline 24-hour curve ─────────────────────────────── */
function GroupRow({
  portCd, date, group, row, accent, titleAr, titleEn, lang,
}: {
  portCd: number;
  date: string;
  group: number;
  row: ForecastPoint;
  accent: string;
  titleAr: string;
  titleEn: string;
  lang: "ar" | "en";
}) {
  const isAr = lang === "ar";
  const [hourly, setHourly] = useState<HourlyForecastPoint[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!Number.isFinite(portCd)) return;
    fetchHourlyForecast({ port_cd: portCd, group, date })
      .then((rows) => { if (!cancelled) setHourly(rows); })
      .catch(() => { if (!cancelled) setHourly([]); });
    return () => { cancelled = true; };
  }, [portCd, group, date]);

  const slots = useMemo(() => {
    const map = new Map<number, number | null>();
    (hourly ?? []).forEach((r) => map.set(r.hour, r.predicted));
    return Array.from({ length: 24 }, (_, h) => map.get(h) ?? null);
  }, [hourly]);

  const W = 200;
  const H = 36;
  const max = Math.max(1, ...slots.filter((v): v is number => v != null));
  const xAt = (i: number) => (i / 23) * W;
  const yAt = (v: number) => H - (v / max) * (H - 4) - 2;

  const segs: string[] = [];
  let cur: string[] = [];
  slots.forEach((v, i) => {
    if (v == null) { if (cur.length > 1) segs.push(`M ${cur.join(" L ")}`); cur = []; }
    else cur.push(`${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
  });
  if (cur.length > 1) segs.push(`M ${cur.join(" L ")}`);
  const path = segs.join(" ");

  const peak = slots.reduce<number>((best, v, i, arr) => (v != null && v > (arr[best] ?? -Infinity) ? i : best), 0);
  const fmtHour = (h: number) => {
    const period = isAr ? (h >= 12 ? "م" : "ص") : (h >= 12 ? "PM" : "AM");
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh}:00 ${period}`;
  };
  const peak12 = fmtHour(peak);

  const hasAny = slots.some((v) => v != null);

  // Hover state: which hour the cursor is over (0-23, or null when off).
  // We snap to the nearest sampled hour so the dot lands on the data point.
  const [hoverHour, setHoverHour] = useState<number | null>(null);
  const hoverVal = hoverHour != null ? slots[hoverHour] : null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!hasAny) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverHour(Math.round(ratio * 23));
  };

  // Pull the hovered point's pixel position back into the relative parent so
  // we can place the tooltip above it. xAt is in viewBox units; the SVG uses
  // preserveAspectRatio="none", so percentage mapping is straightforward.
  const hoverPctX = hoverHour != null ? (hoverHour / 23) * 100 : null;

  return (
    <div className="rased-day-group">
      <div className="rased-day-group-head">
        <span className="rased-day-group-dot" style={{ background: accent }} />
        <span className="rased-day-group-title">{isAr ? titleAr : titleEn}</span>
        {hasAny && (
          <span className="rased-day-group-peak">
            {isAr ? "الذروة" : "Peak"}: {peak12}
          </span>
        )}
      </div>

      <div className="rased-day-group-figs">
        <span className="rased-day-group-fig">
          <span className="rased-day-group-fig-key">{isAr ? "متوقع" : "Predicted"}</span>
          <span className="rased-day-group-fig-val" style={{ color: accent }}>
            {row.predicted != null ? formatNum(Math.round(row.predicted), lang) : "—"}
          </span>
        </span>
        <span className="rased-day-group-fig">
          <span className="rased-day-group-fig-key">{isAr ? "فعلي" : "Actual"}</span>
          <span className="rased-day-group-fig-val">
            {row.actual != null ? formatNum(Math.round(row.actual), lang) : "—"}
          </span>
        </span>
      </div>

      <div className="rased-day-group-spark">
        {hasAny ? (
          <>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              width="100%"
              height={H}
              preserveAspectRatio="none"
              onPointerMove={onMove}
              onPointerEnter={onMove}
              onPointerLeave={() => setHoverHour(null)}
              role="img"
              aria-label={isAr ? "منحنى ساعات اليوم" : "Hourly distribution"}
            >
              <path d={path} fill="none" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              {peak >= 0 && slots[peak] != null && (
                <circle cx={xAt(peak)} cy={yAt(slots[peak] as number)} r="2.5" fill="#FABB33" stroke="#04252a" strokeWidth="0.8" />
              )}
              {/* Hover guide line + dot */}
              {hoverHour != null && hoverVal != null && (
                <g pointerEvents="none">
                  <line
                    x1={xAt(hoverHour)} x2={xAt(hoverHour)}
                    y1={0} y2={H}
                    stroke={accent} strokeOpacity="0.45"
                    strokeWidth="1" strokeDasharray="2 2"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle
                    cx={xAt(hoverHour)}
                    cy={yAt(hoverVal)}
                    r="3"
                    fill={accent}
                    stroke="#04252a"
                    strokeWidth="1"
                  />
                </g>
              )}
            </svg>
            {hoverHour != null && hoverPctX != null && (
              <div
                className={`rased-day-group-spark-tip ${hoverPctX > 80 ? "is-end" : hoverPctX < 20 ? "is-start" : ""}`}
                /* physical `left` so RTL doesn't flip the tooltip to the
                 * opposite side of the cursor — the SVG itself draws in
                 * physical coords regardless of document direction. */
                style={{ left: `${hoverPctX}%`, right: "auto" }}
              >
                <span className="rased-day-group-spark-tip-hour">{fmtHour(hoverHour)}</span>
                <span className="rased-day-group-spark-tip-val" style={{ color: accent }}>
                  {hoverVal != null ? formatNum(Math.round(hoverVal), lang) : (isAr ? "لا قراءة" : "no data")}
                </span>
              </div>
            )}
          </>
        ) : (
          <span className="rased-day-group-spark-empty">{isAr ? "لا توزيع ساعي" : "No hourly data"}</span>
        )}
      </div>
    </div>
  );
}
