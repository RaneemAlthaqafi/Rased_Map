"use client";
import { useDataVersion } from "../hooks/useDataVersion";

import { useEffect, useMemo, useState } from "react";
import { downloadEventsReport, fetchEvents, type EventInfo } from "@/lib/api/rased-api";
import { formatDateFull } from "../lib/format";
import { eventDisplayName } from "../lib/eventLabels";

type CalendarMode = "day" | "week" | "month";
type EventTone = "critical" | "warning" | "normal" | "maintenance" | "delay" | "inspection";

export type DashboardEventFilter = {
  source: "chart" | "calendar" | null;
  date?: string;
};

interface Props {
  portCd: number;
  lang: "ar" | "en";
  /** Day mode: events for a single date. */
  date?: string;
  /** Week/month: events across the visible window. */
  dateFrom?: string;
  dateTo?: string;
  onDaySelect?: (date: string) => void;
  filter?: DashboardEventFilter;
  onFilterChange?: (filter: DashboardEventFilter) => void;
}

type CalendarEvent = {
  id: string;
  date: string;
  title: string;
  tone: EventTone;
};

const AR_DAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const AR_DAY_SHORT = ["أحد", "اثن", "ثلا", "أرب", "خمي", "جمع", "سبت"];
const EN_DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parseDateKey(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00Z`);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(dateStr: string, days: number): string {
  const d = parseDateKey(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return dateKey(d);
}

function daysBetween(from: string, to: string): number {
  const a = parseDateKey(from).getTime();
  const b = parseDateKey(to).getTime();
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function dayName(dateStr: string, isAr: boolean): string {
  const dow = parseDateKey(dateStr).getUTCDay();
  return (isAr ? AR_DAY : EN_DAY)[dow] ?? "";
}

function shortDayName(dateStr: string, isAr: boolean): string {
  const dow = parseDateKey(dateStr).getUTCDay();
  return (isAr ? AR_DAY_SHORT : EN_DAY_SHORT)[dow] ?? "";
}

function monthTitle(dateStr: string, lang: "ar" | "en"): string {
  return parseDateKey(dateStr).toLocaleDateString(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function weekStart(dateStr: string): string {
  const d = parseDateKey(dateStr);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return dateKey(d);
}

function monthGrid(dateStr: string): string[] {
  const d = parseDateKey(dateStr);
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const gridStart = weekStart(dateKey(first));
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
}

function weekGrid(dateStr: string): string[] {
  const start = weekStart(dateStr);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function toneForEvent(event: EventInfo): EventTone {
  const text = [
    event.type,
    event.type_ar,
    event.category,
    event.category_ar,
    event.name,
    event.name_ar,
    event.behavior,
    event.behavior_ar,
  ].map(normalize).join(" ");

  if (text.includes("maintenance") || text.includes("صيانة")) return "maintenance";
  if (text.includes("delay") || text.includes("تأخير") || text.includes("تعطل")) return "delay";
  if (text.includes("inspection") || text.includes("فحص") || text.includes("تفتيش")) return "inspection";
  if (text.includes("major") || text.includes("حرج") || text.includes("عالي")) return "critical";
  if (text.includes("event") || text.includes("مؤثر") || text.includes("متابعة")) return "warning";
  return "normal";
}

function mapEvent(event: EventInfo, lang: "ar" | "en", index: number): CalendarEvent {
  return {
    id: `${event.date || "unknown"}-${event.country || "country"}-${index}`,
    date: event.date || "",
    title: eventDisplayName(event, lang),
    tone: toneForEvent(event),
  };
}

function resolveMode(date: string | undefined, dateFrom: string | undefined, dateTo: string | undefined): CalendarMode {
  if (date) return "day";
  if (dateFrom && dateTo && daysBetween(dateFrom, dateTo) > 14) return "month";
  return "week";
}

function filterLabel(date: string, lang: "ar" | "en"): string {
  return `${dayName(date, lang === "ar")} · ${formatDateFull(date, lang)}`;
}

export function InfluencingEventsPanel({
  portCd,
  lang,
  date,
  dateFrom,
  dateTo,
  onDaySelect,
  filter,
  onFilterChange,
}: Props) {
  const dataVersion = useDataVersion();
  const isAr = lang === "ar";
  const [events, setEvents] = useState<EventInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [exporting, setExporting] = useState<"pdf" | "xlsx" | null>(null);
  const [exportError, setExportError] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<string | null>(null);
  const [calendarDay, setCalendarDay] = useState<string | null>(null);
  const browsingDays = calendarMonth ? monthGrid(calendarMonth + "-01") : null;
  const queryDate = calendarMonth ? undefined : date;
  const queryFrom = browsingDays?.[0] ?? dateFrom;
  const queryTo = browsingDays?.[41] ?? dateTo ?? dateFrom;

  useEffect(() => {
    let cancelled = false;
    if (!Number.isFinite(portCd) || (!queryDate && !queryFrom)) {
      setEvents([]);
      setLoading(false);
      setError(false);
      return;
    }

    setLoading(true);
    setError(false);

    const params = queryDate
      ? { port_cd: portCd, date: queryDate }
      : { port_cd: portCd, date_from: queryFrom!, date_to: queryTo };

    fetchEvents(params)
      .then((rows) => {
        if (!cancelled) {
          setEvents(rows);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEvents([]);
          setLoading(false);
          setError(true);
        }
      });

    return () => { cancelled = true; };
  }, [portCd, queryDate, queryFrom, queryTo, dataVersion]);

  const calendarEvents = useMemo(
    () => events
      .filter((event) => Boolean(event.date))
      .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
      .map((event, index) => mapEvent(event, lang, index)),
    [events, lang],
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    calendarEvents.forEach((event) => {
      const list = map.get(event.date) ?? [];
      list.push(event);
      map.set(event.date, list);
    });
    return map;
  }, [calendarEvents]);

  const mode = calendarMonth ? "month" : resolveMode(date, dateFrom, dateTo);
  const baseDate = calendarMonth ? calendarMonth + "-01" : filter?.date ?? date ?? dateFrom ?? new Date().toISOString().slice(0, 10);
  const selectedDay = calendarMonth ? calendarDay : date ?? filter?.date;
  const selectedEvents = selectedDay ? (eventsByDate.get(selectedDay) ?? []) : [];
  const visibleDays = mode === "month" ? monthGrid(baseDate) : weekGrid(baseDate);
  const title = isAr ? "الأحداث المؤثرة" : "Influencing events";
  const subtitle = mode === "day"
    ? (isAr ? "قائمة أحداث اليوم" : "Today events")
    : (isAr ? "اختر يومًا من التقويم أو الرسم البياني" : "Select a day from the calendar or chart");
  const summary = isAr
    ? `${calendarEvents.length} حدث`
    : `${calendarEvents.length} events`;

  function selectDay(day: string, source: DashboardEventFilter["source"] = "calendar") {
    if (calendarMonth) {
      setCalendarDay(day);
      return;
    }
    onFilterChange?.({ source, date: day });
    onDaySelect?.(day);
  }

  async function exportReport(format: "pdf" | "xlsx") {
    if (calendarEvents.length === 0 || exporting) return;
    setExporting(format);
    setExportError(false);
    try {
      await downloadEventsReport(
        queryDate
          ? { port_cd: portCd, date: queryDate }
          : { port_cd: portCd, date_from: queryFrom, date_to: queryTo },
        format,
        lang,
      );
    } catch {
      setExportError(true);
    } finally {
      setExporting(null);
    }
  }

  return (
    <section className={`rased-events-calendar-panel is-${mode}`} aria-label={title}>
      <div className="rased-events-cal-head">
        <div className="rased-events-cal-head-copy">
          <span className="rased-events-cal-kicker">{subtitle}</span>
          <h3>{title}</h3>
          <p>{summary}</p>
          <label style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 8 }}>
            <span>{isAr ? "شهر الأحداث" : "Events month"}</span>
            <input
              type="month"
              style={{ background: "transparent", color: "inherit", border: "1px solid currentColor", borderRadius: 4, padding: "4px 8px", maxWidth: "100%", minWidth: 0 }}
              value={calendarMonth ?? baseDate.slice(0, 7)}
              onChange={(event) => {
                const month = event.target.value;
                if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
                setCalendarMonth(month);
                setCalendarDay(null);
              }}
            />
          </label>
          {calendarMonth && (
            <button type="button" onClick={() => { setCalendarMonth(null); setCalendarDay(null); }}>
              {isAr ? "العودة لفترة اللوحة" : "Dashboard period"}
            </button>
          )}
        </div>
        <div className="rased-events-cal-actions">
          <div className="rased-events-export-actions" role="group" aria-label={isAr ? "تحميل بيانات الأحداث" : "Download event data"}>
            <button
              type="button"
              className="rased-events-export-button is-excel"
              onClick={() => exportReport("xlsx")}
              disabled={loading || calendarEvents.length === 0 || exporting !== null}
              title={isAr ? "تحميل الأحداث بصيغة Excel" : "Download events as Excel"}
              aria-label={isAr ? "تحميل الأحداث بصيغة Excel" : "Download events as Excel"}
            >
              <span aria-hidden>{exporting === "xlsx" ? "…" : "↓"}</span>
              Excel
            </button>
            <button
              type="button"
              className="rased-events-export-button is-pdf"
              onClick={() => exportReport("pdf")}
              disabled={loading || calendarEvents.length === 0 || exporting !== null}
              title={isAr ? "تحميل الأحداث بصيغة PDF" : "Download events as PDF"}
              aria-label={isAr ? "تحميل الأحداث بصيغة PDF" : "Download events as PDF"}
            >
              <span aria-hidden>{exporting === "pdf" ? "…" : "↓"}</span>
              PDF
            </button>
          </div>
          <span className="rased-events-cal-count">{calendarEvents.length}</span>
        </div>
      </div>

      {exportError ? (
        <div className="rased-events-export-error" role="status">
          {isAr ? "تعذر تحميل الملف. حاول مرة أخرى." : "Could not download the file. Try again."}
        </div>
      ) : null}

      {loading && calendarEvents.length === 0 ? (
        <div className="rased-events-cal-state">{isAr ? "جارٍ تحميل الأحداث…" : "Loading events…"}</div>
      ) : error ? (
        <div className="rased-events-cal-state is-error">{isAr ? "تعذر تحميل الأحداث" : "Could not load events"}</div>
      ) : calendarEvents.length === 0 ? (
        <div className="rased-events-cal-state">{isAr ? "لا توجد أحداث" : "No events"}</div>
      ) : mode === "day" ? (
        <SelectedDayEvents
          day={date ?? baseDate}
          events={calendarEvents}
          lang={lang}
          immediate
        />
      ) : (
        <>
          <div className={`rased-events-calendar is-${mode} ${loading ? "is-refreshing" : ""}`}>
            <div className="rased-events-calendar-title">
              {mode === "month" ? monthTitle(baseDate, lang) : `${formatDateFull(visibleDays[0], lang)} - ${formatDateFull(visibleDays[visibleDays.length - 1], lang)}`}
            </div>
            <div className="rased-events-calendar-weekdays" dir={isAr ? "rtl" : "ltr"}>
              {weekGrid(weekStart(baseDate)).map((day) => (
                <span key={day}>{shortDayName(day, isAr)}</span>
              ))}
            </div>
            <div className="rased-events-calendar-grid" dir={isAr ? "rtl" : "ltr"}>
              {visibleDays.map((day) => {
                const dayEvents = eventsByDate.get(day) ?? [];
                const isSelected = selectedDay === day;
                const isOutOfMonth = mode === "month" && day.slice(0, 7) !== baseDate.slice(0, 7);
                const visibleDots = dayEvents.slice(0, mode === "month" ? 4 : 6);
                return (
                  <button
                    key={day}
                    type="button"
                    className={`rased-events-day-cell ${isSelected ? "is-selected" : ""} ${isOutOfMonth ? "is-muted" : ""}`}
                    onClick={() => selectDay(day)}
                    aria-label={`${filterLabel(day, lang)} - ${dayEvents.length}`}
                  >
                    <span className="rased-events-day-cell-head">
                      <span>{parseDateKey(day).getUTCDate()}</span>
                      <small>{shortDayName(day, isAr)}</small>
                    </span>
                    {dayEvents.length > 0 ? (
                      <span className="rased-events-dot-row" aria-hidden="true">
                        {visibleDots.map((event) => (
                          <i key={event.id} className={`rased-events-dot is-${event.tone}`} />
                        ))}
                        {dayEvents.length > visibleDots.length ? (
                          <b className="rased-events-day-event-count">+{dayEvents.length - visibleDots.length}</b>
                        ) : null}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {selectedDay ? (
            <SelectedDayEvents
              day={selectedDay}
              events={selectedEvents}
              lang={lang}
            />
          ) : (
            <div className="rased-events-cal-state is-hint">
              {isAr ? "اختر يومًا من التقويم أو اضغط نقطة في الرسم البياني لعرض أحداث ذلك اليوم." : "Select a day in the calendar or chart to show that day’s events."}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function SelectedDayEvents({
  day,
  events,
  lang,
  immediate = false,
}: {
  day: string;
  events: CalendarEvent[];
  lang: "ar" | "en";
  immediate?: boolean;
}) {
  const isAr = lang === "ar";

  return (
    <section className={`rased-events-selected-panel ${immediate ? "is-immediate" : ""}`}>
      <div className="rased-events-selected-head">
        <span>{immediate ? (isAr ? "قائمة اليوم" : "Today list") : (isAr ? "أحداث اليوم المحدد" : "Selected day events")}</span>
        <strong>{dayName(day, isAr)} · {formatDateFull(day, lang)}</strong>
        <b>{events.length}</b>
      </div>

      {events.length === 0 ? (
        <div className="rased-events-cal-state">{isAr ? "لا توجد أحداث في هذا اليوم" : "No events on this day"}</div>
      ) : (
        <div className="rased-events-selected-list">
          {events.map((event) => (
            <article key={event.id} className={`rased-events-agenda-card is-${event.tone}`}>
              <i aria-hidden />
              <span>{event.title}</span>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
