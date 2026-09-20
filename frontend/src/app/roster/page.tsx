"use client";

import "../qmo/qmo.css";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { RasedAuthGate } from "@/lib/auth/RasedAuthGate";
import { getRasedAuthUser } from "@/lib/auth/rased-auth";
import { useI18n } from "@/lib/i18n/context";
import { fetchQmoRosterRules } from "@/lib/api/rased-api";
import { QmoShiftRosterTable } from "@/features/rased/components/QmoShiftRosterTable";

function RosterWorkspace() {
  const { lang, setLang } = useI18n();
  const router = useRouter();
  const search = useSearchParams();
  const requestedPort = search.get("port") ?? "";
  const user = useMemo(() => getRasedAuthUser(), []);
  const isAdmin = user?.role === "admin";
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [ports, setPorts] = useState<string[]>([]);
  const [port, setPort] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    // The roster endpoint scopes non-admins to their assigned port. No
    // QMO scenario or calculation is needed to access the roster.
    fetchQmoRosterRules().then(rows => {
      if (cancelled) return;
      const available = [...new Set(rows.map(row => row.portName))].sort();
      setPorts(available);
      setPort(available.includes(requestedPort) ? requestedPort : available[0] ?? "");
    }).catch(err => {
      if (!cancelled) { setError(err instanceof Error ? err.message : String(err)); setPorts([]); setPort(""); }
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [requestedPort, retry]);

  return <main className="qmo-page roster-page" dir={lang === "ar" ? "rtl" : "ltr"}>
    <header className="qmo-header">
      <div className="qmo-title-block">
        <h1>{t("جدول المناوبات", "Shift roster")}</h1>
        <p>{t("جدولة الموظفين وأيام الراحة لكل منفذ، بناءً على بيانات الموظفين المعتمدة.", "Schedule employees and rest days for each port using uploaded employee staffing.")}</p>
      </div>
      <nav className="qmo-nav" aria-label={t("التنقل", "Navigation")}>
        <Link className="qmo-back-link" href="/rased">{t("الخريطة", "Map")}</Link>
        <Link className="qmo-back-link" href="/qmo">{lang === "ar" ? "تخطيط الطاقة التشغيلية" : "QMO"}</Link>
        {isAdmin && <Link className="qmo-back-link" href="/admin#qmo-resources">{t("ملفات الموظفين", "Employee uploads")}</Link>}
        <div className="qmo-language">
          <button type="button" className={lang === "ar" ? "is-active" : ""} onClick={() => setLang("ar")}>العربية</button>
          <button type="button" className={lang === "en" ? "is-active" : ""} onClick={() => setLang("en")}>English</button>
        </div>
      </nav>
    </header>

    {loading && <section className="qmo-state" role="status">{t("جارٍ تحميل المنافذ...", "Loading ports...")}</section>}
    {error && <section className="qmo-feedback is-error" role="alert"><p>{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>{t("إعادة المحاولة", "Retry")}</button></section>}
    {!loading && !error && ports.length === 0 && <section className="qmo-state qmo-empty-state">
      <h2>{t("لا توجد بيانات موظفين لجدولة المناوبات", "No employee staffing to schedule")}</h2>
      <p>{isAdmin ? t("ارفع ملف الموظفين، بما فيه إجمالي الموظفين، للبدء.", "Upload the employee CSV, including Total Employees, to get started.") : t("اطلب من المشرف رفع بيانات الموظفين لمنفذك.", "Ask your administrator to upload employee staffing for your port.")}</p>
      {isAdmin && <Link href="/admin#qmo-resources">{t("رفع ملف الموظفين", "Upload employee CSV")}</Link>}
    </section>}
    {!loading && !error && port && <>
      <section className="qmo-context">
        <div className="qmo-context-copy"><h2>{t("المنفذ", "Port")}</h2><p>{t("يُحفظ الجدول لهذا المنفذ والشهر المحدد فقط.", "The roster is saved for this port and the selected month.")}</p></div>
        <label className="qmo-field qmo-port-field">
          <span>{t("المنفذ المحدد", "Selected port")}</span>
          {isAdmin ? <select aria-label={t("المنفذ المحدد", "Selected port")} value={port} onChange={event => router.replace(`/roster?port=${encodeURIComponent(event.target.value)}`, { scroll: false })}>{ports.map(name => <option key={name} value={name}>{name}</option>)}</select> : <strong>{port}</strong>}
        </label>
      </section>
      <section className="qmo-roster-section"><QmoShiftRosterTable key={port} portName={port} lang={lang} canGenerate canEditSettings={isAdmin} /></section>
    </>}
  </main>;
}

export default function RosterPage() {
  return <RasedAuthGate><Suspense fallback={<main className="qmo-page" aria-busy="true" />}><RosterWorkspace /></Suspense></RasedAuthGate>;
}
