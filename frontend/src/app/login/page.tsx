"use client";

import type { FormEvent } from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { PORT_SEEDS } from "@/features/rased/data/ports";
import { loginToRased } from "@/lib/auth/rased-auth";
import { useI18n } from "@/lib/i18n/context";

const RasedLoginHolographicMap = dynamic(
  () => import("./RasedLoginHolographicMap"),
  {
    ssr: false,
    loading: () => <div className="rased-login__holo3d rased-login__holo3d--loading" aria-hidden="true" />,
  }
);

const RASED_EMAIL_DOMAIN = "rasid.com";
const RASED_LOGO_SRC = `${process.env.NEXT_PUBLIC_RASED_BASE_PATH || ""}/logos/zatca-logo-no-text-dark.png`;
const RASED_BRAND_LOGO_SRC = `${process.env.NEXT_PUBLIC_RASED_BASE_PATH || ""}/logos/rased-logo-dark.png`;

const copy = {
  ar: {
    title: "حياك الله في منصَّة راصد",
    brand: "منصة راصد لهيئة الزكاة والضريبة والجمارك",
    brandAlt: "شعار هيئة الزكاة والضريبة والجمارك",
    email: "البريد الإلكتروني",
    emailPlaceholder: "admin",
    password: "رمز الدخول",
    passwordPlaceholder: "••••••••••",
    cta: "تسجيل",
    unlocking: "جارٍ التسجيل",
    showPw: "إظهار كلمة المرور",
    hidePw: "إخفاء كلمة المرور",
    arLabel: "العربية",
    enLabel: "English",
    a11ySwitcher: "محوّل اللغة",
    a11yMap: "شبكة المنافذ السعودية",
  },
  en: {
    title: "Welcome to Rased Platform",
    brand: "Rased Platform for Zakat, Tax and Customs Authority",
    brandAlt: "Zakat, Tax and Customs Authority logo",
    email: "Work email",
    emailPlaceholder: "admin",
    password: "Access code",
    passwordPlaceholder: "••••••••••",
    cta: "Sign in",
    unlocking: "Signing in",
    showPw: "Show password",
    hidePw: "Hide password",
    arLabel: "العربية",
    enLabel: "English",
    a11ySwitcher: "Language switcher",
    a11yMap: "Saudi border-port network",
  },
} as const;

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
      <path d="M3.5 7l8.5 6 8.5-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 1 1 8 0v2.5" strokeLinecap="round" />
      <circle cx="12" cy="15.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
      strokeLinecap="round"
    >
      <path d="M3 3l18 18" />
      <path d="M10.6 6.1A10 10 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3.3 3.9" />
      <path d="M6.4 7.6A16 16 0 0 0 2.5 12s3.5 6 9.5 6c1.5 0 2.9-.3 4.1-.8" />
      <path d="M9.5 9.7a3 3 0 0 0 4.2 4.2" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      aria-hidden="true"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12h13" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  );
}

function toRasedEmail(value: string) {
  const trimmed = value.trim().toLowerCase();
  const localPart = trimmed.includes("@") ? trimmed.split("@")[0] : trimmed;
  if (!localPart) return "";
  return `${localPart}@${RASED_EMAIL_DOMAIN}`;
}

export default function LoginPage() {
  const router = useRouter();
  const { lang, setLang } = useI18n();
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = copy[lang];
  const loginError =
    lang === "ar"
      ? "تعذر تسجيل الدخول. تأكد من البريد ورمز الدخول."
      : "Sign-in failed. Check your email and access code.";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isUnlocking) return;
    setError(null);
    setIsUnlocking(true);
    const form = new FormData(event.currentTarget);
    const email = toRasedEmail(String(form.get("email") ?? ""));
    const password = String(form.get("password") ?? "");
    if (!email) {
      setError(loginError);
      setIsUnlocking(false);
      return;
    }
    try {
      await loginToRased(email, password);
      window.setTimeout(() => router.push("/rased"), 420);
    } catch {
      setError(loginError);
      setIsUnlocking(false);
    }
  }

  return (
    <main className={`rased-login rased-login--${lang}`} dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="rased-login__aurora" aria-hidden="true" />
      <div className="rased-login__mesh" aria-hidden="true" />
      <div className="rased-login__grain" aria-hidden="true" />
      <div className="rased-login__authLight" aria-hidden="true" />

      <section className="rased-login__stage" aria-label="Rased">
        <div className="rased-login__brandRail">
          <div className="rased-login__brand" aria-label={t.brand}>
            <img
              className="rased-login__brandLogo"
              src={RASED_LOGO_SRC}
              alt={t.brandAlt}
              width={519}
              height={789}
            />
            <span className="rased-login__brandDivider" aria-hidden="true" />
            <p className="rased-login__brandText">{t.brand}</p>
            <span className="rased-login__brandDivider" aria-hidden="true" />
            <img
              className="rased-login__rasedLogo"
              src={RASED_BRAND_LOGO_SRC}
              alt="راصد"
              width={800}
              height={256}
            />
          </div>
        </div>

        <aside className="rased-login__mission" aria-label={t.a11yMap}>
          <div className="rased-login__mapCard">
            <RasedLoginHolographicMap ports={PORT_SEEDS} />
            <span className="rased-login__reticle rased-login__reticle--tl" aria-hidden="true" />
            <span className="rased-login__reticle rased-login__reticle--tr" aria-hidden="true" />
            <span className="rased-login__reticle rased-login__reticle--bl" aria-hidden="true" />
            <span className="rased-login__reticle rased-login__reticle--br" aria-hidden="true" />
          </div>
        </aside>

        <section className="rased-login__auth">
          <form
            className={`rased-login__card ${isUnlocking ? "is-unlocking" : ""}`}
            onSubmit={handleSubmit}
            aria-busy={isUnlocking ? "true" : "false"}
          >
            <div className="rased-login__cardGlow" aria-hidden="true" />

            <header className="rased-login__cardHeader">
              <div className="rased-login__lang" role="group" aria-label={t.a11ySwitcher}>
                <button
                  type="button"
                  className={lang === "ar" ? "is-active" : ""}
                  onClick={() => setLang("ar")}
                  aria-pressed={lang === "ar" ? "true" : "false"}
                >
                  {t.arLabel}
                </button>
                <button
                  type="button"
                  className={lang === "en" ? "is-active" : ""}
                  onClick={() => setLang("en")}
                  aria-pressed={lang === "en" ? "true" : "false"}
                >
                  {t.enLabel}
                </button>
              </div>
            </header>

            <div className="rased-login__cardBody">
              <h1>{t.title}</h1>

              <div className="rased-login__fields">
                <label>
                  <span>{t.email}</span>
                  <div className="rased-login__fieldShell rased-login__emailShell">
                    <span className="rased-login__fieldIcon" aria-hidden="true">
                      <MailIcon />
                    </span>
                    <input
                      type="text"
                      name="email"
                      inputMode="email"
                      autoComplete="email"
                      required
                      placeholder={t.emailPlaceholder}
                      defaultValue="admin"
                      dir="ltr"
                    />
                    <span className="rased-login__emailDomain" aria-hidden="true">
                      @{RASED_EMAIL_DOMAIN}
                    </span>
                  </div>
                </label>

                <label>
                  <span>{t.password}</span>
                  <div className="rased-login__fieldShell">
                    <span className="rased-login__fieldIcon" aria-hidden="true">
                      <LockIcon />
                    </span>
                    <input
                      type={showPassword ? "text" : "password"}
                      name="password"
                      autoComplete="current-password"
                      required
                      placeholder={t.passwordPlaceholder}
                      dir={lang === "ar" ? "rtl" : "ltr"}
                    />
                    <button
                      type="button"
                      className="rased-login__togglePw"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? t.hidePw : t.showPw}
                      aria-pressed={showPassword ? "true" : "false"}
                    >
                      {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                    </button>
                  </div>
                </label>
              </div>

              {error ? (
                <p className="rased-login__error" role="alert">
                  {error}
                </p>
              ) : null}

              <button className="rased-login__submit" type="submit" disabled={isUnlocking}>
                <span>
                  {isUnlocking ? (
                    <>
                      <span className="rased-login__submitSpinner" aria-hidden="true" />
                      {t.unlocking}
                    </>
                  ) : (
                    <>
                      {t.cta}
                      <ArrowIcon />
                    </>
                  )}
                </span>
              </button>
            </div>
          </form>
        </section>
      </section>
    </main>
  );
}
