"use client";

import { useState } from "react";
import Link from "next/link";
import { clearRasedActivitySession, trackRasedActivity } from "@/lib/activity/rased-activity";
import { clearRasedAuth, redirectToRasedLogin } from "@/lib/auth/rased-auth";
import { useI18n } from "@/lib/i18n/context";

const RASED_BASE_PATH = (process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "").replace(/\/+$/, "");
const ZATCA_LOGO_HEADER = `${RASED_BASE_PATH}/logos/zatca-logo-no-text-header.png`;
const RASED_LOGO_LIGHT = `${RASED_BASE_PATH}/logos/rased-logo.png`;
const RASED_LOGO_DARK = `${RASED_BASE_PATH}/logos/rased-logo-dark.png`;

interface RasedHeaderProps {
  onBackToMap?: () => void;
}

export function RasedHeader({ onBackToMap }: RasedHeaderProps = {}) {
  const { lang, setLang } = useI18n();
  const [zatcaErr, setZatcaErr] = useState(false);
  const logoutLabel = lang === "ar" ? "تسجيل الخروج" : "Sign out";
  const backLabel = lang === "ar" ? "العودة للخريطة" : "Back to map";

  const handleLogout = () => {
    trackRasedActivity({
      event_type: "logout",
      page_path: typeof window !== "undefined" ? window.location.pathname : "",
      module: "auth",
      status: "requested",
    });
    clearRasedActivitySession();
    clearRasedAuth();
    redirectToRasedLogin();
  };

  return (
    <header className="rased-header">
      <div className="rased-header-inner">
        <div className="rased-header-brand">
          {!zatcaErr && (
            <div className="rased-header-logo-wrap">
              <img
                src={ZATCA_LOGO_HEADER}
                alt={lang === "ar" ? "هيئة الزكاة والضريبة والجمارك" : "Zakat, Tax and Customs Authority"}
                className="rased-header-logo rased-header-logo-zatca-symbol"
                onError={() => setZatcaErr(true)}
                draggable={false}
              />
            </div>
          )}
          <span className="rased-header-brand-sep" aria-hidden />
          <h1 className="rased-header-rasedlogo-wrap">
            <img
              src={RASED_LOGO_DARK}
              alt={lang === "ar" ? "راصد" : "Rased"}
              className="rased-header-rasedlogo rased-header-rasedlogo-dark"
              draggable={false}
            />
            <img
              src={RASED_LOGO_LIGHT}
              alt=""
              aria-hidden
              className="rased-header-rasedlogo rased-header-rasedlogo-light"
              draggable={false}
            />
          </h1>
        </div>

        <nav className="rased-header-nav">
          {onBackToMap ? (
            <button
              type="button"
              className="rased-header-back-map"
              onClick={onBackToMap}
              aria-label={backLabel}
              title={backLabel}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d={lang === "ar" ? "M5 12h14M13 6l6 6-6 6" : "M19 12H5M11 18l-6-6 6-6"} />
              </svg>
              <span>{backLabel}</span>
            </button>
          ) : null}
          <Link
            href="/qmo"
            className="rased-header-back-map"
            aria-label={lang === "ar" ? "تخطيط الطاقة التشغيلية" : "QMO resource planning"}
            title={lang === "ar" ? "تخطيط الطاقة التشغيلية" : "QMO resource planning"}
          >
            <span>{lang === "ar" ? "تخطيط الطاقة التشغيلية" : "QMO"}</span>
          </Link>
          <Link href="/roster" className="rased-header-back-map">
            <span>{lang === "ar" ? "جدول المناوبات" : "Shift roster"}</span>
          </Link>
          <div className="rased-lang-toggle">
            <button
              type="button"
              onClick={() => setLang("ar")}
              className={`rased-lang-btn ${lang === "ar" ? "is-active" : ""}`}
            >
              العربية
            </button>
            <button
              type="button"
              onClick={() => setLang("en")}
              className={`rased-lang-btn ${lang === "en" ? "is-active" : ""}`}
            >
              English
            </button>
          </div>
          <button
            type="button"
            className="rased-logout-btn"
            onClick={handleLogout}
            aria-label={logoutLabel}
            title={logoutLabel}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M10 5H6.8A1.8 1.8 0 0 0 5 6.8v10.4A1.8 1.8 0 0 0 6.8 19H10" />
              <path d="M15 8l4 4-4 4" />
              <path d="M9 12h10" />
            </svg>
            <span>{logoutLabel}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
