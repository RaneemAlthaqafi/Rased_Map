"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { uploadQmoResources, type ResourceUploadResult } from "@/lib/api/rased-api";
import { useI18n } from "@/lib/i18n/context";

export default function ResourceUpload() {
  const { lang } = useI18n();
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [port, setPort] = useState<File | null>(null);
  const [employee, setEmployee] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResourceUploadResult | null>(null);

  function downloadEmployeeTemplate() {
    const csv = "\uFEFFPort Name,Lane Type (Trucks / Passenger Vehicles),Employee Roles,Shift 1,Shift 2,Shift 3,Total Employees,Productivity per Hour\nAl Raqee,Passenger,Inspector,10,7,6,42,30\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "real_employee_template.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (!port && !employee)) return;
    setError(null);
    setResult(null);
    if ([port, employee].some(file => file && !file.name.toLowerCase().endsWith(".csv"))) {
      setError(t("اختر ملفات بصيغة CSV فقط.", "Please select CSV files."));
      return;
    }
    if ([port, employee].some(file => file && file.size > 10 * 1024 * 1024)) {
      setError(t("يجب ألا يتجاوز حجم كل ملف 10 ميجابايت.", "Each file must be 10 MB or smaller."));
      return;
    }
    setBusy(true);
    try {
      setResult(await uploadQmoResources(port, employee));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rased-admin-qmo-resources" id="qmo-resources" dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="rased-admin-qmo-heading">
        <h3>{t("إعدادات السعة والموظفين", "Port Capacity & Employee Defaults")}</h3>
        <span dir="ltr">CSV · 10 MB</span>
      </div>
      <form onSubmit={submit} aria-busy={busy}>
        <div className="rased-admin-qmo-files">
          {[
            { id: "real-port", label: t("سعة المنفذ وأوقات المعالجة", "Port capacity and processing times"), filename: "real_port.csv", file: port, setFile: setPort },
            { id: "real-employee", label: t("مناوبات الموظفين (جدول المناوبات)", "Employee shift roster"), filename: "real_employee.csv", file: employee, setFile: setEmployee },
          ].map(field => (
            <div className="rased-admin-qmo-file" key={field.id}>
              <label htmlFor={field.id}>{field.label}</label>
              <code dir="ltr">{field.filename}</code>
              <div className={`rased-admin-qmo-picker${busy ? " is-disabled" : ""}`}>
                <input id={field.id} type="file" accept=".csv" disabled={busy}
                  aria-describedby="qmo-upload-warning"
                  onChange={event => { field.setFile(event.target.files?.[0] ?? null); setResult(null); setError(null); }} />
                <span className="rased-admin-qmo-choose" aria-hidden="true">{t("اختيار ملف", "Choose file")}</span>
                <span className="rased-admin-qmo-filename" dir="auto">{field.file?.name ?? t("لم يُحدد ملف", "No file selected")}</span>
              </div>
            </div>
          ))}
        </div>
        <p className="rased-admin-qmo-warning" id="qmo-upload-warning">
          {t(
            "كل ملف يستبدل بيانات المنافذ المذكورة فيه فقط؛ المنافذ الأخرى تبقى كما هي. أدرج جميع صفوف المنفذ التي تريد الاحتفاظ بها.",
            "Each file replaces data only for the ports listed in it; other ports remain unchanged. Include every row you want to retain for those ports.",
          )}
        </p>
        <div className="rased-admin-qmo-actions">
          <button className="rased-admin-diag-btn rased-admin-qmo-submit" type="submit" disabled={busy || (!port && !employee)}>
            {busy ? t("جارٍ الرفع...", "Uploading...") : t("رفع واستبدال البيانات", "Upload & overwrite defaults")}
          </button>
          <span>{t("يمكن رفع ملف واحد أو الملفين معًا", "Upload either file or both together")}</span>
        </div>
      </form>
      <details className="rased-admin-qmo-details">
        <summary>{t("متطلبات الملفات", "File requirements")}</summary>
        <p>{t("استخدم أسماء المنافذ والأدوار نفسها في بيانات QMO. أعداد المسارات والموظفين أعداد صحيحة غير سالبة، وزمن المعالجة والمسارات لكل موظف أكبر من صفر.", "Use the same port names and roles as your QMO data. Lane and staff counts must be nonnegative whole numbers; processing time and lanes per employee must be positive.")}</p>
        <p>{t("السيناريوهات الجديدة تستخدم هذه القيم. السيناريوهات السابقة تحتفظ بإعداداتها.", "New scenarios use these values. Existing custom scenarios retain their settings.")}</p>
        <h4 dir="ltr">real_port.csv</h4>
        <code dir="ltr">Port Name, Lane Type (Trucks / Passenger Vehicles), Journey Direction, Type/Track, Stage in correct order, % of vehicles to complete this stage (% of total), Number of Lanes, Time Spent on Process (seconds), Maximum Acceptable Wait Time (Minutes), Lanes/Vehicles  handled per employee, Employee Roles</code>
        <h4 dir="ltr">real_employee.csv</h4>
        <button type="button" onClick={downloadEmployeeTemplate}>{t("تنزيل نموذج الموظفين CSV", "Download employee CSV template")}</button>
        <p>{t("الورديات هي الحد الأدنى المطلوب يوميًا. إجمالي الموظفين يشمل الراحة ويجب ألا يقل عن مجموع الورديات. نوع المسار: Passenger أو Cargo. الإنتاجية أكبر من صفر. لا تكرر المنفذ ونوع المسار والدور.", "Shifts are minimum daily coverage. Total Employees includes staff on rest and must be at least the sum of the shifts. Lane type: Passenger or Cargo. Productivity must be positive. Each port/lane/role must be unique.")}</p>
        <code dir="ltr">Port Name, Lane Type (Trucks / Passenger Vehicles), Employee Roles, Shift 1, Shift 2, Shift 3, Total Employees, Productivity per Hour</code>
        <p>{t("يجب أن يطابق كل دور وظيفي دورًا معرَّفًا في ملف سعة المنفذ لنفس المنفذ.", "Each role must match a role already configured in the port capacity file for that same port.")}</p>
      </details>
      {error && <div className="rased-admin-alert is-error" role="alert"><strong>{t("تعذّر رفع الملفات", "Upload failed")}</strong><p dir="auto">{error}</p></div>}
      {result && <div className="rased-admin-alert is-success" role="status">
        <strong>{t("تم تحديث الإعدادات لعدد", "Defaults updated for")} {result.ports.length} {t("منفذ", "ports")}</strong>
        {result.port_config_rows !== null && <p>{t("صفوف السعة المستوردة:", "Port configuration rows imported:")} {result.port_config_rows.toLocaleString()}</p>}
        {result.employee_rows !== null && <p>{t("صفوف الموظفين المستوردة:", "Employee rows imported:")} {result.employee_rows.toLocaleString()}</p>}
        <p>{t("أعد حساب الإعداد الأساسي لتحديث النتائج.", "Recalculate the baseline to refresh results.")} <bdi>#{result.baseline_id}</bdi></p>
        <Link href="/qmo" className="rased-admin-qmo-result-link">{t("فتح QMO لإعادة الحساب", "Open QMO to recalculate")}</Link>
        <Link href="/roster" className="rased-admin-qmo-result-link">{t("فتح جدول المناوبات", "Open shift roster")}</Link>
      </div>}
    </div>
  );
}
