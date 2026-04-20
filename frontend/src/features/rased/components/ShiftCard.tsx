"use client";

import type { ShiftSummary } from "../types";
import { formatNum } from "../lib/format";

interface Props {
  shift: ShiftSummary;
  lang: "ar" | "en";
}

const STATUS_COLOR: Record<ShiftSummary["statusColor"], { bar: string; chip: string }> = {
  green: { bar: "#4FBBBD", chip: "rgba(79,187,189,0.18)" },
  amber: { bar: "#FABB33", chip: "rgba(250,187,51,0.18)" },
  red: { bar: "#E84A41", chip: "rgba(232,74,65,0.18)" },
};

/** Icon-only, compact shift card — visual over verbose labels. */
export function ShiftCard({ shift, lang }: Props) {
  const c = STATUS_COLOR[shift.statusColor];
  const isAr = lang === "ar";

  const icons = [
    {
      val: shift.totalEmployees,
      titleAr: "موظفون", titleEn: "Staff",
      svg: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9" cy="8" r="3.2" />
          <path d="M3 19c0-3 2.7-5 6-5s6 2 6 5" />
          <circle cx="17" cy="9" r="2.2" />
          <path d="M15.5 13.5c2.6 0 5 1.6 5 4" />
        </svg>
      ),
    },
    {
      val: shift.activeLanes,
      titleAr: "مسارات", titleEn: "Lanes",
      svg: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <path d="M7 3v18M12 3v18M17 3v18" strokeDasharray="3 3" />
        </svg>
      ),
    },
    {
      val: shift.checkpointAllocation,
      titleAr: "نقاط تفتيش", titleEn: "Checkpoints",
      svg: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20v-8l8-6 8 6v8" />
          <path d="M9 20v-6h6v6" />
        </svg>
      ),
    },
    {
      val: shift.xrayAllocation,
      titleAr: "أشعة", titleEn: "X-ray",
      svg: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="8" />
          <path d="M12 4v16M4 12h16" strokeDasharray="2 3" />
        </svg>
      ),
    },
  ];

  return (
    <div className="rased-shift-card-v2" style={{ borderColor: c.bar }}>
      <div className="rased-shift-head-v2">
        <div className="rased-shift-title-row">
          <span className="rased-shift-status-dot" style={{ background: c.bar, boxShadow: `0 0 6px ${c.bar}` }} />
          <span className="rased-shift-title">{isAr ? shift.shiftName : shift.shiftNameEn}</span>
        </div>
        <span className="rased-shift-time">{shift.startTime}–{shift.endTime}</span>
      </div>

      <div className="rased-shift-icons">
        {icons.map((ic, i) => (
          <div key={i} className="rased-shift-icon-cell" title={isAr ? ic.titleAr : ic.titleEn}>
            <span className="rased-shift-icon-svg" aria-hidden>{ic.svg}</span>
            <span className="rased-shift-icon-val">{formatNum(ic.val, lang)}</span>
          </div>
        ))}
      </div>

      <div className="rased-shift-load-bar-v2" aria-label={isAr ? "الحمل التشغيلي" : "Load"}>
        <div
          className="rased-shift-load-fill-v2"
          style={{ width: `${Math.min(100, shift.operationalLoad)}%`, background: c.bar }}
        />
        <span className="rased-shift-load-txt">
          {shift.operationalLoad}%
          <span className="rased-shift-util-sep">·</span>
          <span className="rased-shift-util-val">{shift.utilizationPercent}%</span>
        </span>
      </div>
    </div>
  );
}
