"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";

// Two ZATCA marks: a light-background one for the dashboard's light theme,
// and the dark-background variant for the dark theme. Both are rendered into
// the DOM and CSS hides the wrong one based on the shell theme class.
const ZATCA_LOGO_LIGHT = "/logos/zatca-logo.png";
const ZATCA_LOGO_DARK  = "/logos/zatca-logo-dark.png";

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
                src={ZATCA_LOGO_DARK}
                alt="ZATCA"
                className="rased-header-logo rased-header-logo-dark"
                onError={() => setZatcaErr(true)}
                draggable={false}
              />
              <img
                src={ZATCA_LOGO_LIGHT}
                alt=""
                aria-hidden
                className="rased-header-logo rased-header-logo-light"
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
