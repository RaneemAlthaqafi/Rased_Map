"use client";

import { useState } from "react";
import { clearRasedAuth, redirectToRasedLogin } from "@/lib/auth/rased-auth";
import { useI18n } from "@/lib/i18n/context";

// Two ZATCA marks: a light-background one for the dashboard's light theme,
// and the dark-background variant for the dark theme. Both are rendered into
// the DOM and CSS hides the wrong one based on the shell theme class.
const RASED_BASE_PATH = (process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "").replace(/\/+$/, "");
const ZATCA_LOGO_LIGHT = `${RASED_BASE_PATH}/logos/zatca-logo.png`;
const ZATCA_LOGO_DARK  = `${RASED_BASE_PATH}/logos/zatca-logo-dark.png`;
// Rased brand mark — replaces the old title text. Dark variant (light teal) for
// the dark theme, original (darker) for the light theme.
const RASED_LOGO_LIGHT = `${RASED_BASE_PATH}/logos/rased-logo.png`;
const RASED_LOGO_DARK  = `${RASED_BASE_PATH}/logos/rased-logo-dark.png`;

export function RasedHeader() {
  const { lang, setLang } = useI18n();
  const [zatcaErr, setZatcaErr] = useState(false);
  const logoutLabel = lang === "ar" ? "\u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u062e\u0631\u0648\u062c" : "Sign out";

  const handleLogout = () => {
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
          <span className="rased-header-brand-sep" aria-hidden />
          <h1 className="rased-header-rasedlogo-wrap">
            <img
              src={RASED_LOGO_DARK}
              alt={lang === "ar" ? "راصد · معلومات حركة المنافذ" : "Rased · Border Port Traffic Intelligence"}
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
