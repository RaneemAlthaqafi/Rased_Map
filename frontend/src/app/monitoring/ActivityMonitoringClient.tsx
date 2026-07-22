"use client";

import type { CSSProperties } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  fetchActivityMonitoring,
  type ActivityMonitoringParams,
  type ActivityMonitoringResponse,
  type ActivityPortSummary,
  type ActivityUserSummary,
} from "@/lib/api/rased-api";
import { getRasedAuthUser } from "@/lib/auth/rased-auth";
import { useI18n } from "@/lib/i18n/context";
import { RasedHeader } from "@/features/rased/components/RasedHeader";
import { PORT_SEEDS } from "@/features/rased/data/ports";

type LoadState = "idle" | "loading" | "ready" | "error";

const DAY_LABELS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const STATUS_LABELS: Record<string, string> = {
  active: "نشط",
  idle: "خامل",
  offline: "غير متصل",
  inactive: "غير نشط",
};
const STATUS_HINTS: Record<string, string> = {
  active: "تفاعل حديث",
  idle: "داخل ولم يتفاعل مؤخرًا",
  offline: "لا توجد جلسة حديثة",
  inactive: "لم يدخل منذ مدة",
};
const MOJIBAKE_MARKERS = ["╪", "┘", "┬", "├", "┤", "└", "┴", "┐", "┌", "┼", "�"];

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function sevenDaysAgo(): string {
  const date = new Date();
  date.setDate(date.getDate() - 6);
  return date.toISOString().slice(0, 10);
}

function portName(portCd?: number | null): string {
  if (!portCd) return "كل المنافذ";
  const port = PORT_SEEDS.find((item) => Number(item.portCd) === Number(portCd));
  return port?.nameAr ?? `منفذ ${portCd}`;
}

function looksMojibake(value?: string | null): boolean {
  const text = value ?? "";
  return MOJIBAKE_MARKERS.some((marker) => text.includes(marker));
}

function cleanDisplayName(value?: string | null): string {
  const text = (value ?? "").trim();
  return text && !looksMojibake(text) ? text : "";
}

function userPrimary(user: { email?: string | null; name?: string | null; username?: string | null }): string {
  return user.email || cleanDisplayName(user.name) || user.username || "مستخدم";
}

function userSecondary(user: { email?: string | null; name?: string | null; username?: string | null }): string {
  const name = cleanDisplayName(user.name);
  if (!name || name.toLowerCase() === (user.email ?? "").toLowerCase()) return "";
  return name;
}

function formatTime(value?: string | null): string {
  if (!value) return "لا يوجد";
  try {
    return new Intl.DateTimeFormat("ar-SA", {
      timeZone: "Asia/Riyadh",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function minutesLabel(minutes?: number | null): string {
  if (minutes === null || minutes === undefined) return "لا يوجد";
  if (minutes < 1) return "الآن";
  if (minutes < 60) return `قبل ${minutes} دقيقة`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `قبل ${hours} ساعة`;
  return `قبل ${Math.floor(hours / 24)} يوم`;
}

function scoreClass(score: number): string {
  if (score >= 70) return "is-good";
  if (score >= 35) return "is-mid";
  return "is-low";
}

function cleanFilters(filters: ActivityMonitoringParams): ActivityMonitoringParams {
  return Object.fromEntries(
    Object.entries(filters).filter(([, value]) => value !== undefined && value !== null && value !== ""),
  ) as ActivityMonitoringParams;
}

export function ActivityMonitoringClient() {
  const { lang } = useI18n();
  const [filters, setFilters] = useState<ActivityMonitoringParams>({
    date_from: sevenDaysAgo(),
    date_to: todayKey(),
  });
  const [draft, setDraft] = useState<ActivityMonitoringParams>(filters);
  const [data, setData] = useState<ActivityMonitoringResponse | null>(null);
  const [state, setState] = useState<LoadState>("idle");
  const [error, setError] = useState("");
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);

  const user = getRasedAuthUser();
  const isAdmin = user?.role === "admin";

  const load = useCallback(async (nextFilters: ActivityMonitoringParams = filters) => {
    if (!isAdmin) return;
    setState((current) => (current === "ready" ? "idle" : "loading"));
    setError("");
    try {
      const response = await fetchActivityMonitoring(cleanFilters(nextFilters));
      setData(response);
      setLastRefresh(new Date().toISOString());
      setState("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر تحميل بيانات مراقبة النشاط");
      setState("error");
    }
  }, [filters, isAdmin]);

  useEffect(() => {
    void load(filters);
    const timer = window.setInterval(() => void load(filters), 30_000);
    return () => window.clearInterval(timer);
  }, [filters, load]);

  const eventTypes = useMemo(() => data?.event_types ?? [], [data]);
  const activeFilterCount = Object.values(cleanFilters(filters)).filter(Boolean).length;

  const applyFilters = () => {
    const next = cleanFilters(draft);
    setFilters(next);
  };

  const resetFilters = () => {
    const next = { date_from: sevenDaysAgo(), date_to: todayKey() };
    setDraft(next);
    setFilters(next);
  };

  if (!isAdmin) {
    return (
      <main className="monitoring-page" dir={lang === "ar" ? "rtl" : "ltr"}>
        <RasedHeader />
        <section className="monitoring-access-card">
          <span>صلاحية غير كافية</span>
          <h1>مراقبة النشاط متاحة لحسابات الإدارة فقط</h1>
          <p>سجّل الدخول بحساب إداري للوصول إلى حالة المستخدمين والمنافذ.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="monitoring-page" dir={lang === "ar" ? "rtl" : "ltr"}>
      <RasedHeader />
      <section className="monitoring-shell">
        <header className="monitoring-hero">
          <div>
            <span className="monitoring-eyebrow">مركز التحكم</span>
            <h1>مراقبة النشاط</h1>
            <p>رؤية تشغيلية لحالة المستخدمين، نشاط المنافذ، وآخر التفاعلات داخل راصد.</p>
          </div>
          <button type="button" className="monitoring-refresh" onClick={() => void load(filters)} disabled={state === "loading"}>
            {state === "loading" ? "جار التحديث" : "تحديث الآن"}
          </button>
        </header>

        <KpiStrip data={data} loading={state === "loading" && !data} />

        <section className="monitoring-filters" aria-label="فلاتر مراقبة النشاط">
          <label>
            من
            <input
              type="date"
              value={String(draft.date_from ?? "")}
              onChange={(event) => setDraft((prev) => ({ ...prev, date_from: event.target.value }))}
            />
          </label>
          <label>
            إلى
            <input
              type="date"
              value={String(draft.date_to ?? "")}
              onChange={(event) => setDraft((prev) => ({ ...prev, date_to: event.target.value }))}
            />
          </label>
          <label>
            المنفذ
            <select
              value={String(draft.port_cd ?? "")}
              onChange={(event) => setDraft((prev) => ({ ...prev, port_cd: event.target.value }))}
            >
              <option value="">كل المنافذ</option>
              {PORT_SEEDS.map((port) => (
                <option key={port.portCd} value={port.portCd}>{port.nameAr}</option>
              ))}
            </select>
          </label>
          <label>
            الدور
            <select
              value={String(draft.role ?? "")}
              onChange={(event) => setDraft((prev) => ({ ...prev, role: event.target.value }))}
            >
              <option value="">الكل</option>
              <option value="admin">إدارة</option>
              <option value="operator">مشغّل منفذ</option>
            </select>
          </label>
          <label>
            نوع الحدث
            <select
              value={String(draft.event_type ?? "")}
              onChange={(event) => setDraft((prev) => ({ ...prev, event_type: event.target.value }))}
            >
              <option value="">كل الأحداث</option>
              {eventTypes.map((event) => (
                <option key={event.event_type} value={event.event_type}>{event.event_label}</option>
              ))}
            </select>
          </label>
          <label>
            المستخدم
            <input
              type="search"
              placeholder="اسم أو بريد"
              value={String(draft.user ?? "")}
              onChange={(event) => setDraft((prev) => ({ ...prev, user: event.target.value }))}
            />
          </label>
          <div className="monitoring-filter-actions">
            <button type="button" onClick={applyFilters}>تطبيق الفلاتر</button>
            <button type="button" className="is-ghost" onClick={resetFilters}>إزالة التصفية</button>
          </div>
          <span className="monitoring-filter-count">{activeFilterCount} فلتر نشط</span>
        </section>

        {error ? <div className="monitoring-error" role="alert">{error}</div> : null}

        <section className="monitoring-grid">
          <section className="monitoring-card monitoring-insights">
            <CardTitle title="رؤى تشغيلية" subtitle={lastRefresh ? `آخر تحديث ${formatTime(lastRefresh)}` : "تُحدّث تلقائيًا"} />
            {state === "loading" && !data ? <SkeletonRows count={4} /> : (
              <div className="monitoring-insight-list">
                {(data?.insights ?? []).map((item, index) => (
                  <article key={`${item.title}-${index}`} className={`monitoring-insight is-${item.severity}`}>
                    <span>{item.title}</span>
                    <p>{item.body}</p>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="monitoring-card monitoring-feed">
            <CardTitle title="النشاط المباشر" subtitle="الأحدث أولًا" />
            {state === "loading" && !data ? <SkeletonRows count={7} /> : (
              <div className="monitoring-feed-list">
                {(data?.recent_events ?? []).length === 0 ? (
                  <EmptyState text="لا توجد أحداث ضمن الفلاتر الحالية" />
                ) : data?.recent_events.map((event) => (
                  <article key={event.id} className="monitoring-feed-item">
                    <time>{formatTime(event.occurred_at)}</time>
                    <div>
                      <strong>{event.event_label}</strong>
                      <span>
                        {userPrimary(event.user)}
                        {userSecondary(event.user) ? ` · ${userSecondary(event.user)}` : ""}
                        {" · "}
                        {portName(event.user.port_cd)}
                      </span>
                    </div>
                    <small>{event.page_path || event.module || "راصد"}</small>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="monitoring-card monitoring-users">
            <CardTitle title="نشاط المستخدمين" subtitle="آخر حالة وتفاعل" />
            <UsersTable users={data?.users ?? []} loading={state === "loading" && !data} />
          </section>

          <section className="monitoring-card monitoring-ports">
            <CardTitle title="حالة المنافذ" subtitle="اعتمادًا على آخر نشاط" />
            <PortCards ports={data?.ports ?? []} loading={state === "loading" && !data} />
          </section>

          <section className="monitoring-card monitoring-heatmap">
            <CardTitle title="كثافة النشاط بالساعة" subtitle="لفهم أوقات الاستخدام" />
            <Heatmap cells={data?.heatmap ?? []} />
          </section>
        </section>
      </section>
    </main>
  );
}

function CardTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="monitoring-card-title">
      <div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
    </header>
  );
}

function KpiStrip({ data, loading }: { data: ActivityMonitoringResponse | null; loading: boolean }) {
  const kpis = data?.kpis;
  const items = [
    ["المستخدمون النشطون", kpis?.users_online ?? 0],
    ["الجلسات النشطة", kpis?.active_sessions ?? 0],
    ["المستخدمون الخاملون", kpis?.idle_users ?? 0],
    ["غير المتصلين", kpis?.offline_users ?? 0],
    ["المنافذ النشطة", kpis?.ports_currently_active ?? 0],
    ["أحداث اليوم", kpis?.total_events_today ?? 0],
  ];
  return (
    <section className="monitoring-kpis" aria-label="مؤشرات النشاط">
      {items.map(([label, value]) => (
        <article key={label} className="monitoring-kpi">
          <span>{label}</span>
          <strong>{loading ? "..." : value}</strong>
        </article>
      ))}
    </section>
  );
}

function UsersTable({ users, loading }: { users: ActivityUserSummary[]; loading: boolean }) {
  if (loading) return <SkeletonRows count={8} />;
  if (users.length === 0) return <EmptyState text="لا توجد بيانات مستخدمين ضمن الفلاتر الحالية" />;
  return (
    <div className="monitoring-table-wrap">
      <table className="monitoring-table">
        <thead>
          <tr>
            <th>المستخدم</th>
            <th>المنفذ</th>
            <th>الحالة</th>
            <th>آخر نشاط</th>
            <th>صفحات</th>
            <th>أحداث اليوم</th>
            <th>مؤشر التفاعل</th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => {
            const primary = userPrimary(user);
            const secondary = userSecondary(user);
            return (
              <tr key={user.user_id}>
                <td>
                  <strong>{primary}</strong>
                  {secondary ? <span>{secondary}</span> : null}
                </td>
                <td>{portName(user.port_cd)}</td>
                <td>
                  <span className={`monitoring-status is-${user.status}`} title={STATUS_HINTS[user.status] ?? ""}>
                    {STATUS_LABELS[user.status] ?? user.status}
                  </span>
                </td>
                <td>{minutesLabel(user.minutes_since_last_activity)}</td>
                <td>{user.pages_visited}</td>
                <td>{user.events_today}</td>
                <td>
                  <span className={`monitoring-score ${scoreClass(user.interaction_score)}`}>
                    {user.interaction_score}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PortCards({ ports, loading }: { ports: ActivityPortSummary[]; loading: boolean }) {
  if (loading) return <SkeletonRows count={6} />;
  if (ports.length === 0) return <EmptyState text="لا يوجد نشاط منافذ ضمن الفلاتر الحالية" />;
  return (
    <div className="monitoring-port-grid">
      {ports.map((port) => (
        <article key={port.port_cd} className={`monitoring-port-card is-${port.health}`}>
          <div>
            <span>{portName(port.port_cd)}</span>
            <strong>{port.online_users}</strong>
          </div>
          <p>مستخدمون نشطون الآن</p>
          <footer>
            <span>{port.events_today} حدث اليوم</span>
            <span>{minutesLabel(port.minutes_since_last_activity)}</span>
          </footer>
        </article>
      ))}
    </div>
  );
}

function Heatmap({ cells }: { cells: ActivityMonitoringResponse["heatmap"] }) {
  const counts = new Map<string, number>();
  let max = 0;
  for (const cell of cells) {
    const key = `${Number(cell.weekday)}-${Number(cell.hour)}`;
    counts.set(key, cell.count);
    max = Math.max(max, cell.count);
  }
  return (
    <div className="monitoring-heatmap-grid" aria-label="كثافة النشاط حسب اليوم والساعة">
      {DAY_LABELS.map((day, weekday) => (
        <div key={day} className="monitoring-heatmap-row">
          <span>{day}</span>
          <div>
            {Array.from({ length: 24 }, (_, hour) => {
              const count = counts.get(`${weekday}-${hour}`) ?? 0;
              const opacity = max ? 0.12 + (count / max) * 0.88 : 0.08;
              return (
                <i
                  key={hour}
                  style={{ "--activity": String(opacity) } as CSSProperties}
                  title={`${day} ${hour}:00 · ${count} حدث`}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function SkeletonRows({ count }: { count: number }) {
  return (
    <div className="monitoring-skeletons" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => <span key={index} />)}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return <div className="monitoring-empty">{text}</div>;
}
