"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";

const ZATCA_LOGO = "/logos/zatca-logo.png";

export function RasedHeader() {
  const { lang, setLang } = useI18n();
  const [zatcaErr, setZatcaErr] = useState(false);

  return (
    <header className="rased-header">
      <div className="rased-header-inner">
        <div className="rased-header-brand">
          {!zatcaErr && (
            <div className="rased-header-logo-wrap">
              <img
                src={ZATCA_LOGO}
                alt="ZATCA"
                className="rased-header-logo"
                onError={() => setZatcaErr(true)}
                draggable={false}
              />
            </div>
          )}
          <div className="rased-header-titles">
            <h1 className="rased-header-title">
              {lang === "ar"
                ? "راصد · معلومات حركة المنافذ"
                : "Rased · Border Port Traffic Intelligence"}
            </h1>
            <span className="rased-header-subtitle">
              {lang === "ar"
                ? "مراقبة تشغيلية للحركة والركاب والتنبؤ بالازدحام"
                : "Operational traffic · passenger · congestion forecasting"}
            </span>
          </div>
        </div>

        <nav className="rased-header-nav">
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
        </nav>
      </div>
    </header>
  );
}
