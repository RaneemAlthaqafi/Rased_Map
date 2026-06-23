"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchEvents, type EventInfo } from "@/lib/api/rased-api";
import { formatDateFull } from "../lib/format";
import {
  eventDisplayName,
  translateEventCategory,
  translateEventCountry,
  translateEventType,
} from "../lib/eventLabels";

interface Props {
  portCd: number;
  lang: "ar" | "en";
  /** Day mode: events for a single date. */
  date?: string;
  /** Week/month: events across the visible window. */
  dateFrom?: string;
  dateTo?: string;
  onDaySelect?: (date: string) => void;
}

const AR_DAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function dayName(dateStr: string, isAr: boolean): string {
  const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return (isAr ? AR_DAY : EN_DAY)[dow] ?? "";
}

function sevClass(type: string | null | undefined): "is-major" | "is-event" | "is-minor" {
  const sev = (type || "").toLowerCase();
  if (sev === "major") return "is-major";
  if (sev === "event") return "is-event";
  return "is-minor";
}

/**
 * Influencing events box for the dashboard's right column. Shows the events that
 * may explain congestion. In day mode it's scoped to the selected date; in
 * week/month it spans the visible window. Each card surfaces title, date, day
 * name, location, and an impact tag (per spec). Reuses the existing
 * `rased-day-event*` severity styling so it matches the rest of the system.
 */
export function InfluencingEventsPanel({ portCd, lang, date, dateFrom, dateTo, onDaySelect }: Props) {
  const isAr = lang === "ar";
  const [events, setEvents] = useState<EventInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    if (!Number.isFinite(portCd) || (!date && !dateFrom)) {
      setEvents([]);
      setLoading(false);
      return;
    }
    setLoading(true);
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
        }
      });
    return () => { cancelled = true; };
  }, [portCd, date, dateFrom, dateTo]);

  const sorted = useMemo(
    () => [...events].sort((a, b) => (a.date || "").localeCompare(b.date || "")),
    [events],
  );
  const grouped = useMemo(() => {
    const map = new Map<string, EventInfo[]>();
    sorted.forEach((event) => {
      const key = event.date || "unknown";
      const list = map.get(key) ?? [];
      list.push(event);
      map.set(key, list);
    });
    return Array.from(map.entries()).map(([day, dayEvents]) => ({ day, events: dayEvents }));
  }, [sorted]);

  useEffect(() => {
    if (grouped.length <= 1) {
      setExpandedDays(new Set(grouped.map((group) => group.day)));
      return;
    }
    setExpandedDays(new Set(grouped.slice(0, 1).map((group) => group.day)));
  }, [grouped]);

  function toggleDay(day: string) {
    if (day !== "unknown") onDaySelect?.(day);
    setExpandedDays((current) => {
      const next = new Set(current);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  }

  const title = isAr ? "الأحداث المؤثرة" : "Influencing events";
  const subtitle = isAr ? "أحداث قد تفسّر الازدحام" : "Events that may explain congestion";

  return (
    <section className="rased-events-panel" aria-label={title}>
      <div className="rased-events-head">
        <div className="rased-events-head-icon" aria-hidden>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4.5" width="18" height="16" rx="2.5" />
            <path d="M8 2.75v3.5M16 2.75v3.5M3 9h18" />
          </svg>
        </div>
        <div className="rased-events-head-copy">
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        {!loading && sorted.length > 0 ? (
          <span className="rased-events-count">{sorted.length}</span>
        ) : null}
      </div>

      {loading && sorted.length === 0 ? (
        <div className="rased-events-loading">{isAr ? "جارٍ التحميل…" : "Loading…"}</div>
      ) : sorted.length === 0 ? (
        <div className="rased-events-empty">
          {isAr ? "لا توجد أحداث مؤثرة في هذه الفترة" : "No influencing events in this period"}
        </div>
      ) : (
        <div className={`rased-events-list ${loading ? "is-refreshing" : ""}`}>
          {grouped.map(({ day, events: dayEvents }) => {
            const isExpanded = expandedDays.has(day);
            const displayDate = day === "unknown" ? "" : day;
            return (
              <section key={day} className="rased-event-day-group">
                <button
                  type="button"
                  className="rased-event-day-toggle"
                  onClick={() => toggleDay(day)}
                  aria-expanded={isExpanded}
                >
                  <span className="rased-event-day-toggle-copy">
                    <strong>{displayDate ? dayName(displayDate, isAr) : (isAr ? "بدون تاريخ" : "No date")}</strong>
                    {displayDate ? <small>{formatDateFull(displayDate, lang)}</small> : null}
                  </span>
                  <span className="rased-event-day-count">
                    {dayEvents.length}
                    <i>{isAr ? "حدث" : dayEvents.length === 1 ? "event" : "events"}</i>
                  </span>
                  <svg viewBox="0 0 24 24" aria-hidden className={isExpanded ? "is-open" : ""}>
                    <path d="m8 10 4 4 4-4" />
                  </svg>
                </button>
                {isExpanded ? (
                  <div className="rased-event-day-items">
                    {dayEvents.map((ev, i) => {
                      const cls = sevClass(ev.type);
                      const country = translateEventCountry(ev.country, lang, ev.country_ar);
                      const category = translateEventCategory(ev.category, lang, ev.category_ar);
                      const type = translateEventType(ev.type, lang, ev.type_ar);
                      return (
                        <article key={`${ev.date}-${ev.country}-${i}`} className={`rased-event-card ${cls}`}>
                          <div className="rased-event-title">{eventDisplayName(ev, lang)}</div>
                          <div className="rased-event-tags">
                            {country ? <span className="rased-event-loc">{country}</span> : null}
                            {category ? <span className="rased-event-cat">{category}</span> : null}
                            {type ? <span className={`rased-event-impact ${cls}`}>{type}</span> : null}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
