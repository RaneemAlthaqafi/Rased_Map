"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchEvents, type EventInfo } from "@/lib/api/rased-api";
import { formatDateFull } from "../lib/format";
import {
  eventDisplayName,
  eventMetaText,
  translateEventBehavior,
  translateEventCategory,
  translateEventCountry,
  translateEventType,
} from "../lib/eventLabels";

type CalendarView = "week" | "month" | "list";
type EventTone = "critical" | "warning" | "normal" | "maintenance" | "delay" | "inspection";

export type DashboardEventFilter = {
  source: "chart" | "calendar" | "manual" | null;
  date?: string;
  tone?: EventTone;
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
  onClearFilter?: () => void;
}

type CalendarEvent = {
  id: string;
  date: string;
  title: string;
  tone: EventTone;
  country: string;
  category: string;
  type: string;
  behavior: string;
  meta: string;
  source: EventInfo;
};

const AR_DAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const AR_DAY_SHORT = ["أحد", "اثن", "ثلا", "أرب", "خمي", "جمع", "سبت"];
const EN_DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const TONE_LABEL: Record<EventTone, { ar: string; en: string }> = {
  critical: { ar: "عالي الأثر", en: "High impact" },
  warning: { ar: "يحتاج متابعة", en: "Needs follow-up" },
  normal: { ar: "مجدول", en: "Scheduled" },
  maintenance: { ar: "صيانة", en: "Maintenance" },
  delay: { ar: "تأخير", en: "Delay" },
  inspection: { ar: "فحص", en: "Inspection" },
};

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
  const start = dateKey(first);
  const gridStart = weekStart(start);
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
  const id = `${event.date || "unknown"}-${event.country || "country"}-${index}`;
  return {
    id,
    date: event.date,
    title: eventDisplayName(event, lang),
    tone: toneForEvent(event),
    country: translateEventCountry(event.country, lang, event.country_ar),
    category: translateEventCategory(event.category, lang, event.category_ar),
    type: translateEventType(event.type, lang, event.type_ar),
    behavior: translateEventBehavior(event.behavior, lang, event.behavior_ar),
    meta: eventMetaText(event, lang),
    source: event,
  };
}

function eventMatchesFilter(event: CalendarEvent, filter?: DashboardEventFilter): boolean {
  if (!filter || !filter.source) return true;
  if (filter.date && event.date !== filter.date) return false;
  if (filter.tone && event.tone !== filter.tone) return false;
  return true;
}

function filterLabel(filter: DashboardEventFilter | undefined, lang: "ar" | "en"): string {
  if (!filter?.source) return "";
  if (filter.date) {
    return `${dayName(filter.date, lang === "ar")} · ${formatDateFull(filter.date, lang)}`;
  }
  if (filter.tone) return TONE_LABEL[filter.tone][lang];
  return lang === "ar" ? "تصفية نشطة" : "Active filter";
}

function detailsAction(event: CalendarEvent, isAr: boolean): string {
  if (event.tone === "critical" || event.tone === "warning") {
    return isAr ? "راجع أثر الحدث على الحركة وراقب الذروة المرتبطة." : "Review the traffic impact and watch the related peak.";
  }
  if (event.tone === "maintenance" || event.tone === "delay" || event.tone === "inspection") {
    return isAr ? "نسّق مع الفريق التشغيلي وتابع تحديثات المنفذ." : "Coordinate with operations and monitor port updates.";
  }
  return isAr ? "للاطلاع والمتابعة عند الحاجة." : "For awareness and follow-up if needed.";
}

function preferredView(date: string | undefined, dateFrom: string | undefined, dateTo: string | undefined): CalendarView {
  if (date) return "week";
  if (dateFrom && dateTo && daysBetween(dateFrom, dateTo) > 14) return "month";
  return "week";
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
  onClearFilter,
}: Props) {
  const isAr = lang === "ar";
  const [events, setEvents] = useState<EventInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [view, setView] = useState<CalendarView>(() => preferredView(date, dateFrom, dateTo));
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);

  useEffect(() => {
    setView(preferredView(date, dateFrom, dateTo));
  }, [date, dateFrom, dateTo]);

  useEffect(() => {
    let cancelled = false;
    if (!Number.isFinite(portCd) || (!date && !dateFrom)) {
      setEvents([]);
      setLoading(false);
      setError(false);
      return;
    }
    setLoading(true);
    setError(false);
    const params = date
      ? { port_cd: portCd, date }
      : { port_cd: portCd, date_from: dateFrom, date_to: dateTo || dateFrom };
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
  }, [portCd, date, dateFrom, dateTo]);

  const calendarEvents = useMemo(
    () => events
      .filter((event) => Boolean(event.date))
      .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
      .map((event, index) => mapEvent(event, lang, index)),
    [events, lang],
  );

  const filteredEvents = useMemo(
    () => calendarEvents.filter((event) => eventMatchesFilter(event, filter)),
    [calendarEvents, filter],
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    filteredEvents.forEach((event) => {
      const list = map.get(event.date) ?? [];
      list.push(event);
      map.set(event.date, list);
    });
    return map;
  }, [filteredEvents]);

  const baseDate = filter?.date ?? date ?? dateFrom ?? new Date().toISOString().slice(0, 10);
  const visibleDays = view === "month" ? monthGrid(baseDate) : weekGrid(baseDate);
  const activeFilterLabel = filterLabel(filter, lang);
  const title = isAr ? "الأحداث" : "Events";
  const subtitle = isAr ? "تقويم الأحداث المرتبطة بالحركة" : "Calendar of traffic-related events";
  const summary = isAr
    ? `${filteredEvents.length} من ${calendarEvents.length} حدث`
    : `${filteredEvents.length} of ${calendarEvents.length} events`;

  function selectDay(day: string, source: DashboardEventFilter["source"] = "calendar") {
    onFilterChange?.({ source, date: day });
    onDaySelect?.(day);
  }

  function selectTone(tone: EventTone) {
    onFilterChange?.({ source: "manual", tone });
  }

  return (
    <section className="rased-events-calendar-panel" aria-label={title}>
      <div className="rased-events-cal-head">
        <div className="rased-events-cal-head-copy">
          <span className="rased-events-cal-kicker">{subtitle}</span>
          <h3>{title}</h3>
          <p>{summary}</p>
        </div>
        <span className="rased-events-cal-count">{filteredEvents.length}</span>
      </div>

      <div className="rased-events-cal-toolbar" aria-label={isAr ? "خيارات التقويم" : "Calendar options"}>
        <div className="rased-events-cal-views" role="group" aria-label={isAr ? "طريقة العرض" : "View"}>
          {(["week", "month", "list"] as CalendarView[]).map((item) => (
            <button
              key={item}
              type="button"
              className={view === item ? "is-active" : ""}
              onClick={() => setView(item)}
            >
              {item === "week" ? (isAr ? "أسبوع" : "Week") : item === "month" ? (isAr ? "شهر" : "Month") : (isAr ? "قائمة" : "List")}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="rased-events-cal-today"
          onClick={() => selectDay(new Date().toISOString().slice(0, 10), "manual")}
        >
          {isAr ? "اليوم" : "Today"}
        </button>
      </div>

      <div className="rased-events-cal-legend" aria-label={isAr ? "ألوان الأحداث" : "Event colors"}>
        {(["critical", "warning", "normal", "maintenance", "delay", "inspection"] as EventTone[]).map((tone) => (
          <button
            key={tone}
            type="button"
            className={`rased-events-tone is-${tone} ${filter?.tone === tone ? "is-active" : ""}`}
            onClick={() => selectTone(tone)}
          >
            <i aria-hidden />
            {TONE_LABEL[tone][lang]}
          </button>
        ))}
      </div>

      {activeFilterLabel ? (
        <div className="rased-events-active-filter">
          <span>{isAr ? "تصفية حسب الرسم البياني" : "Filtered by dashboard"}</span>
          <b>{activeFilterLabel}</b>
          <button type="button" onClick={onClearFilter}>
            {isAr ? "إزالة التصفية" : "Clear"}
          </button>
        </div>
      ) : null}

      {loading && calendarEvents.length === 0 ? (
        <div className="rased-events-cal-state">{isAr ? "جارٍ تحميل الأحداث…" : "Loading events…"}</div>
      ) : error ? (
        <div className="rased-events-cal-state is-error">{isAr ? "تعذر تحميل الأحداث" : "Could not load events"}</div>
      ) : calendarEvents.length === 0 ? (
        <div className="rased-events-cal-state">{isAr ? "لا توجد أحداث" : "No events"}</div>
      ) : view === "list" ? (
        <EventAgenda
          events={filteredEvents}
          lang={lang}
          onEventClick={setSelectedEvent}
          onDaySelect={(day) => selectDay(day)}
        />
      ) : (
        <div className={`rased-events-calendar is-${view} ${loading ? "is-refreshing" : ""}`}>
          <div className="rased-events-calendar-title">
            {view === "month" ? monthTitle(baseDate, lang) : `${formatDateFull(visibleDays[0], lang)} - ${formatDateFull(visibleDays[visibleDays.length - 1], lang)}`}
          </div>
          <div className="rased-events-calendar-weekdays" dir="ltr">
            {weekGrid(weekStart(baseDate)).map((day) => (
              <span key={day}>{shortDayName(day, isAr)}</span>
            ))}
          </div>
          <div className="rased-events-calendar-grid" dir="ltr">
            {visibleDays.map((day) => {
              const dayEvents = eventsByDate.get(day) ?? [];
              const isSelected = filter?.date === day;
              const isOutOfMonth = view === "month" && day.slice(0, 7) !== baseDate.slice(0, 7);
              return (
                <div key={day} className={`rased-events-day-cell ${isSelected ? "is-selected" : ""} ${isOutOfMonth ? "is-muted" : ""}`}>
                  <button type="button" className="rased-events-day-cell-head" onClick={() => selectDay(day)}>
                    <span>{parseDateKey(day).getUTCDate()}</span>
                    <small>{shortDayName(day, isAr)}</small>
                  </button>
                  <div className="rased-events-day-items">
                    {dayEvents.slice(0, view === "week" ? 4 : 2).map((event) => (
                      <button
                        key={event.id}
                        type="button"
                        className={`rased-events-cal-event is-${event.tone}`}
                        onClick={() => setSelectedEvent(event)}
                        title={event.title}
                      >
                        <i aria-hidden />
                        <span>{event.title}</span>
                      </button>
                    ))}
                    {dayEvents.length > (view === "week" ? 4 : 2) ? (
                      <button type="button" className="rased-events-more" onClick={() => { setView("list"); selectDay(day); }}>
                        +{dayEvents.length - (view === "week" ? 4 : 2)}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {selectedEvent ? (
        <EventDetailsDialog
          event={selectedEvent}
          lang={lang}
          onClose={() => setSelectedEvent(null)}
        />
      ) : null}
    </section>
  );
}

function EventAgenda({
  events,
  lang,
  onEventClick,
  onDaySelect,
}: {
  events: CalendarEvent[];
  lang: "ar" | "en";
  onEventClick: (event: CalendarEvent) => void;
  onDaySelect: (day: string) => void;
}) {
  const isAr = lang === "ar";
  const grouped = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    events.forEach((event) => {
      const list = map.get(event.date) ?? [];
      list.push(event);
      map.set(event.date, list);
    });
    return Array.from(map.entries());
  }, [events]);

  if (grouped.length === 0) {
    return <div className="rased-events-cal-state">{isAr ? "لا توجد أحداث ضمن التصفية الحالية" : "No events match the active filter"}</div>;
  }

  return (
    <div className="rased-events-agenda">
      {grouped.map(([day, dayEvents]) => (
        <section key={day} className="rased-events-agenda-day">
          <button type="button" className="rased-events-agenda-day-head" onClick={() => onDaySelect(day)}>
            <span>{dayName(day, isAr)}</span>
            <strong>{formatDateFull(day, lang)}</strong>
            <b>{dayEvents.length}</b>
          </button>
          <div className="rased-events-agenda-items">
            {dayEvents.map((event) => (
              <button
                key={event.id}
                type="button"
                className={`rased-events-agenda-card is-${event.tone}`}
                onClick={() => onEventClick(event)}
              >
                <i aria-hidden />
                <span>{event.title}</span>
                {event.meta ? <small>{event.meta}</small> : null}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function EventDetailsDialog({
  event,
  lang,
  onClose,
}: {
  event: CalendarEvent;
  lang: "ar" | "en";
  onClose: () => void;
}) {
  const isAr = lang === "ar";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="rased-event-details-backdrop" onMouseDown={onClose}>
      <section
        className="rased-event-details"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rased-event-details-title"
        dir={isAr ? "rtl" : "ltr"}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button type="button" className="rased-event-details-close" onClick={onClose} aria-label={isAr ? "إغلاق" : "Close"}>
          ×
        </button>
        <span className={`rased-event-details-tone is-${event.tone}`}>
          <i aria-hidden />
          {TONE_LABEL[event.tone][lang]}
        </span>
        <h3 id="rased-event-details-title">{event.title}</h3>
        <dl>
          <div>
            <dt>{isAr ? "التاريخ" : "Date"}</dt>
            <dd>{dayName(event.date, isAr)} · {formatDateFull(event.date, lang)}</dd>
          </div>
          {event.type ? (
            <div>
              <dt>{isAr ? "النوع" : "Type"}</dt>
              <dd>{event.type}</dd>
            </div>
          ) : null}
          {event.category ? (
            <div>
              <dt>{isAr ? "التصنيف" : "Category"}</dt>
              <dd>{event.category}</dd>
            </div>
          ) : null}
          {event.behavior ? (
            <div>
              <dt>{isAr ? "النمط" : "Pattern"}</dt>
              <dd>{event.behavior}</dd>
            </div>
          ) : null}
          {event.country ? (
            <div>
              <dt>{isAr ? "الجهة المرتبطة" : "Related entity"}</dt>
              <dd>{event.country}</dd>
            </div>
          ) : null}
        </dl>
        <div className="rased-event-details-action">
          <strong>{isAr ? "الإجراء المقترح" : "Suggested action"}</strong>
          <p>{detailsAction(event, isAr)}</p>
        </div>
      </section>
    </div>
  );
}
