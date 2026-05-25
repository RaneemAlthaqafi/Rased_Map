"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { getRasedAuthUser } from "@/lib/auth/rased-auth";
import { useI18n, type Lang } from "@/lib/i18n/context";
import styles from "./RasedOnboarding.module.css";

export const RASED_ONBOARDING_REPLAY_EVENT = "rased:onboarding:replay";

const STORAGE_PREFIX = "rased.onboarding.v1";

type Localized = Record<Lang, string>;

type TourStep = {
  id: string;
  selector?: string;
  accent: string;
  title: Localized;
  body: Localized;
  objective: Localized;
  targetLabel: Localized;
  action?: "openPort";
  requiresPort?: boolean;
};

type Rect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

type CardPosition = {
  top: number;
  left: number;
  centered: boolean;
};

interface Props {
  hasSelectedPort: boolean;
  onOpenSamplePort?: () => void;
  onPrepareResourceStatus?: () => void;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: "welcome",
    selector: ".rased-header-brand",
    accent: "#4FBBBD",
    title: {
      ar: "مرحباً بك في غرفة عمليات راصد",
      en: "Welcome to Rased mission control",
    },
    body: {
      ar: "جولة قصيرة بأسلوب مهام: ابدأ بالصورة الوطنية، ثم افتح منفذاً واقرأ القرار التشغيلي بصرياً.",
      en: "A short mission path: start with the national picture, open a port, then read the operational decision visually.",
    },
    objective: {
      ar: "ابدأ من لوحة القيادة.",
      en: "Start from the command deck.",
    },
    targetLabel: {
      ar: "هوية النظام",
      en: "System identity",
    },
  },
  {
    id: "national",
    selector: ".rased-kpi-bar-metrics, .rased-kpi-bar",
    accent: "#0996D4",
    title: {
      ar: "منظور الازدحام الوطني",
      en: "National congestion view",
    },
    body: {
      ar: "هذه المؤشرات تلخص الحركة المتوقعة والمنافذ المزدحمة قبل الدخول في تفاصيل منفذ واحد.",
      en: "These metrics summarize predicted flow and congested ports before you dive into a single location.",
    },
    objective: {
      ar: "اقرأ الحالة العامة أولاً.",
      en: "Read the national status first.",
    },
    targetLabel: {
      ar: "المؤشرات الوطنية",
      en: "National KPIs",
    },
  },
  {
    id: "markers",
    selector: ".rased-port-wrap:not(.is-dimmed), .rased-port-wrap, .rased-map-wrap",
    accent: "#FABB33",
    title: {
      ar: "علامات المنافذ والألوان",
      en: "Port markers and colors",
    },
    body: {
      ar: "ألوان الحلقات تعكس مستوى الضغط؛ العلامات الأكثر سخونة تستحق متابعة أسرع.",
      en: "Marker rings carry congestion pressure; warmer signals deserve faster attention.",
    },
    objective: {
      ar: "ابحث عن الإشارة الأعلى ضغطاً.",
      en: "Find the highest-pressure signal.",
    },
    targetLabel: {
      ar: "علامات الخريطة",
      en: "Map markers",
    },
  },
  {
    id: "filters",
    selector: ".rased-kpi-bar-filters, .rased-daterange",
    accent: "#7C6CF2",
    title: {
      ar: "مرشحات التاريخ والوقت",
      en: "Date/time filters",
    },
    body: {
      ar: "غيّر اليوم أو الأسبوع أو الشهر، وحدد نطاقاً زمنياً عندما تحتاج مقارنة فترة تشغيلية محددة.",
      en: "Switch day, week, or month, and set a date range when a specific operating window matters.",
    },
    objective: {
      ar: "اضبط نافذة التحليل.",
      en: "Set the analysis window.",
    },
    targetLabel: {
      ar: "الفلاتر",
      en: "Filters",
    },
  },
  {
    id: "select-port",
    selector: ".rased-map-wrap",
    accent: "#4FBBBD",
    title: {
      ar: "اختيار منفذ",
      en: "Selecting a port",
    },
    body: {
      ar: "في هذه الجولة سنستخدم منفذ الرقعي كمثال تشغيلي: افتح المنفذ ثم اقرأ المؤشرات والتنبيهات والموارد من نفس المكان.",
      en: "This tour uses Al Raqi as the operational example: open the port, then read its indicators, alerts, and resources from one place.",
    },
    objective: {
      ar: "افتح منفذاً لبدء التحليل المحلي.",
      en: "Open a port to start local analysis.",
    },
    targetLabel: {
      ar: "الخريطة التفاعلية",
      en: "Interactive map",
    },
    action: "openPort",
    requiresPort: true,
  },
  {
    id: "panel-nav",
    selector: ".rased-panel-tabbar, .rased-panel",
    accent: "#34B27C",
    title: {
      ar: "التنقل داخل لوحة المنفذ",
      en: "Port panel navigation",
    },
    body: {
      ar: "بعد فتح المنفذ، استخدم هذه الأزرار للتبديل بين العام والقدوم والمغادرة والشحن بدون ضياع.",
      en: "After a port is open, use these buttons to switch between general, arrivals, departures, and cargo without losing context.",
    },
    objective: {
      ar: "ثبّت سياق العرض قبل قراءة التفاصيل.",
      en: "Keep the view context clear before reading details.",
    },
    targetLabel: {
      ar: "شريط التنقل",
      en: "Navigation bar",
    },
    action: "openPort",
    requiresPort: true,
  },
  {
    id: "resource-status",
    selector: ".rased-qmo-board, .rased-resource-status-button",
    accent: "#34B27C",
    title: {
      ar: "حالة الموارد",
      en: "Resource status",
    },
    body: {
      ar: "اضغط حالة الموارد لعرض جدول المناوبات، المسارات الحالية، المسارات المقترحة، ونقص الموظفين. من نفس المربع يفتح مُعين ليساعدك بسؤال مباشر عن منفذ الرقعي فقط.",
      en: "Open Resource Status to see shifts, current lanes, recommended lanes, and staffing gaps. Mu'een sits here too, answering only for the selected Al Raqi context.",
    },
    objective: {
      ar: "انزل لهذا الجزء عندما تريد قرار توزيع الموارد.",
      en: "Use this area when you need a resource-allocation decision.",
    },
    targetLabel: {
      ar: "حالة الموارد",
      en: "Resource status",
    },
    action: "openPort",
    requiresPort: true,
  },
  {
    id: "mueen-assistant",
    selector: ".rased-qmo-assistant-launcher",
    accent: "#0996D4",
    title: {
      ar: "مُعين داخل حالة الموارد",
      en: "Mu'een in Resource Status",
    },
    body: {
      ar: "مُعين هو مساعد راصد الذكي لتوزيع الموارد. يجيب فقط من بيانات QMO الخاصة بالمنفذ المفتوح، ويعرض الدليل بنفس منطق جدول حالة الموارد حتى تكون الأرقام قابلة للمراجعة.",
      en: "Mu'een is RASID's intelligent resource-distribution assistant. It answers only from the open port's QMO data and shows evidence using the same logic as the Resource Status table.",
    },
    objective: {
      ar: "استخدمه للسؤال عن الأولوية، النقص، المناوبات، الركاب، الشحن، أو سبب الحالة.",
      en: "Use it for priority, gaps, shifts, passengers, cargo, or why a row needs attention.",
    },
    targetLabel: {
      ar: "مُعين",
      en: "Mu'een",
    },
    action: "openPort",
    requiresPort: true,
  },
  {
    id: "logout",
    selector: ".rased-logout-btn",
    accent: "#D0DAE8",
    title: {
      ar: "زر تسجيل الخروج",
      en: "Logout button",
    },
    body: {
      ar: "أنهِ الجلسة من أعلى الصفحة. سنحفظ إكمال الجولة لهذا المستخدم فقط.",
      en: "End your session from the header. Tour completion is saved only for this user.",
    },
    objective: {
      ar: "أغلق الجلسة بأمان.",
      en: "Close the session safely.",
    },
    targetLabel: {
      ar: "تسجيل الخروج",
      en: "Sign out",
    },
  },
];

function completionKey(): string {
  const user = getRasedAuthUser();
  const identity = user?.id || user?.email || "anonymous";
  return `${STORAGE_PREFIX}.${encodeURIComponent(identity)}`;
}

function hasStoredCompletion(key: string): boolean {
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function storeCompletion(key: string, skipped: boolean): void {
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({
        completedAt: new Date().toISOString(),
        skipped,
        version: 1,
      }),
    );
  } catch {
    // Storage can be unavailable in hardened browsers. The tour should still close.
  }
}

function visibleElement(selector?: string): HTMLElement | null {
  if (!selector || typeof document === "undefined") return null;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
  return nodes.find((node) => {
    const rect = node.getBoundingClientRect();
    const style = window.getComputedStyle(node);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  }) ?? null;
}

function elementRect(node: HTMLElement): Rect {
  const rect = node.getBoundingClientRect();
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
}

function rectArea(rect: Rect): number {
  return Math.max(0, rect.width) * Math.max(0, rect.height);
}

function overlapArea(a: Rect, b: Rect): number {
  const overlapX = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
  const overlapY = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  return overlapX * overlapY;
}

function avoidanceRects(target: HTMLElement | null): Rect[] {
  if (typeof document === "undefined") return [];
  const selectors = [
    ".rased-panel-tabbar",
    ".rased-strip",
    ".rased-header",
    ".rased-kpi-bar",
  ];
  return selectors.flatMap((selector) =>
    Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter((node) => node !== target)
      .filter((node) => {
        const rect = node.getBoundingClientRect();
        const style = window.getComputedStyle(node);
        return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
      })
      .map(elementRect),
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function scrollTourTargetIntoView(target: HTMLElement | null, stepId: string): void {
  if (!target) return;

  const behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth";
  const isResourceStep = stepId === "resource-status" || stepId === "mueen-assistant";
  const panelBody = isResourceStep
    ? target.closest(".rased-panel")?.querySelector<HTMLElement>(".rased-panel-body")
    : null;

  if (panelBody) {
    const targetRect = target.getBoundingClientRect();
    const bodyRect = panelBody.getBoundingClientRect();
    const nextTop =
      panelBody.scrollTop +
      targetRect.top -
      bodyRect.top -
      Math.max(18, panelBody.clientHeight * 0.28);

    panelBody.scrollTo({
      top: Math.max(0, nextTop),
      behavior,
    });
  }

  target.scrollIntoView({
    block: isResourceStep ? "center" : "nearest",
    inline: "nearest",
    behavior,
  });
}

export function RasedOnboarding({ hasSelectedPort, onOpenSamplePort, onPrepareResourceStatus }: Props) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [storageKey, setStorageKey] = useState<string | null>(null);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [cardPosition, setCardPosition] = useState<CardPosition>({
    top: 0,
    left: 0,
    centered: true,
  });

  const currentStep = TOUR_STEPS[stepIndex];
  const totalSteps = TOUR_STEPS.length;
  const progress = Math.round(((stepIndex + 1) / totalSteps) * 100);

  const launch = useCallback((index = 0) => {
    setStepIndex(index);
    setOpen(true);
  }, []);

  useEffect(() => {
    const key = completionKey();
    const alreadyCompleted = hasStoredCompletion(key);
    const params = new URLSearchParams(window.location.search);
    const replayRequested =
      params.get("tour") === "rased" ||
      params.get("onboarding") === "rased" ||
      params.get("rasedTour") === "1";

    setStorageKey(key);
    setCompleted(alreadyCompleted);
    setReady(true);

    if (!alreadyCompleted || replayRequested) {
      launch(0);
    }
  }, [launch]);

  useEffect(() => {
    const handleReplay = () => launch(0);
    window.addEventListener(RASED_ONBOARDING_REPLAY_EVENT, handleReplay);
    return () => window.removeEventListener(RASED_ONBOARDING_REPLAY_EVENT, handleReplay);
  }, [launch]);

  const finish = useCallback(
    (skipped: boolean) => {
      if (storageKey) {
        storeCompletion(storageKey, skipped);
      }
      setCompleted(true);
      setOpen(false);
      setTargetRect(null);
    },
    [storageKey],
  );

  const measure = useCallback(() => {
    if (!open || typeof window === "undefined") return;

    const target = visibleElement(currentStep.selector);
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 18;
    const avoidRects = avoidanceRects(target);
    const bottomReservedRect = avoidRects
      .filter((rect) => rect.top > viewportH * 0.58)
      .sort((a, b) => a.top - b.top)[0];
    const bottomReserve = bottomReservedRect
      ? Math.max(62, viewportH - bottomReservedRect.top + 14)
      : 76;
    const cardWidth = Math.min(320, viewportW - margin * 2);
    const measuredHeight = cardRef.current?.getBoundingClientRect().height ?? 280;
    const availableHeight = Math.max(180, viewportH - margin - bottomReserve);
    const cardHeight = Math.min(measuredHeight, availableHeight);
    const maxTop = Math.max(margin, viewportH - cardHeight - bottomReserve);
    const maxLeft = Math.max(margin, viewportW - cardWidth - margin);

    if (!target) {
      setTargetRect(null);
      setCardPosition({
        top: clamp(Math.round((viewportH - cardHeight) / 2), margin, maxTop),
        left: Math.max(margin, Math.round((viewportW - cardWidth) / 2)),
        centered: true,
      });
      return;
    }

    const rect = elementRect(target);
    const padded: Rect = {
      top: clamp(rect.top - 8, 8, viewportH - 24),
      left: clamp(rect.left - 8, 8, viewportW - 24),
      width: clamp(rect.width + 16, 32, viewportW - 16),
      height: clamp(rect.height + 16, 32, viewportH - 16),
    };

    const rectBottom = rect.top + rect.height;
    const rectRight = rect.left + rect.width;
    const candidates = [
      { top: rectBottom + margin, left: isAr ? rectRight - cardWidth : rect.left },
      { top: rect.top - cardHeight - margin, left: isAr ? rectRight - cardWidth : rect.left },
      { top: rect.top, left: isAr ? rect.left - cardWidth - margin : rectRight + margin },
      { top: rect.top, left: isAr ? rectRight + margin : rect.left - cardWidth - margin },
      { top: margin, left: isAr ? margin : viewportW - cardWidth - margin },
    ].map((candidate) => ({
      top: clamp(candidate.top, margin, maxTop),
      left: clamp(candidate.left, margin, maxLeft),
    }));

    const overlapScore = (candidate: { top: number; left: number }) => {
      const cardRect = { top: candidate.top, left: candidate.left, width: cardWidth, height: cardHeight };
      const targetOverlap = overlapArea(cardRect, rect) * 6;
      const blockedOverlap = avoidRects.reduce((score, avoidRect) => {
        const severity = rectArea(avoidRect) > 0 ? 4 : 0;
        return score + overlapArea(cardRect, avoidRect) * severity;
      }, 0);
      const edgePenalty =
        (candidate.top <= margin + 1 ? 800 : 0) +
        (candidate.top + cardHeight >= viewportH - bottomReserve - 1 ? 900 : 0) +
        (candidate.left <= margin + 1 || candidate.left + cardWidth >= viewportW - margin - 1 ? 250 : 0);
      return targetOverlap + blockedOverlap + edgePenalty;
    };
    const best = candidates.reduce((bestCandidate, candidate) =>
      overlapScore(candidate) < overlapScore(bestCandidate) ? candidate : bestCandidate,
    candidates[0]);

    setTargetRect(padded);
    setCardPosition({
      top: Math.round(best.top),
      left: Math.round(best.left),
      centered: false,
    });
  }, [currentStep.selector, isAr, open]);

  useEffect(() => {
    if (!open) return;
    measure();
    const interval = window.setInterval(measure, 300);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure, open]);

  useEffect(() => {
    if (!open) return;
    const isResourceStep = currentStep.id === "resource-status" || currentStep.id === "mueen-assistant";
    if (isResourceStep) {
      onPrepareResourceStatus?.();
    }

    const delays = isResourceStep ? [40, 220, 520] : [0];
    const timers = delays.map((delay) =>
      window.setTimeout(() => {
        const target = visibleElement(currentStep.selector);
        scrollTourTargetIntoView(target, currentStep.id);
        measure();
      }, delay),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [currentStep.id, currentStep.selector, measure, onPrepareResourceStatus, open, stepIndex]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [finish, open]);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => dialogRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [open, stepIndex]);

  const canGoBack = stepIndex > 0;
  const canAdvance = stepIndex < totalSteps - 1;
  const needsPort =
    currentStep.requiresPort &&
    !hasSelectedPort &&
    typeof onOpenSamplePort === "function";

  const cardStyle = useMemo<CSSProperties>(
    () => ({
      "--accent": currentStep.accent,
      top: cardPosition.top,
      left: cardPosition.left,
      maxWidth: "min(320px, calc(100vw - 36px))",
    } as CSSProperties),
    [cardPosition.left, cardPosition.top, currentStep.accent],
  );

  const spotlightStyle = useMemo<CSSProperties | undefined>(() => {
    if (!targetRect) return undefined;
    return {
      top: targetRect.top,
      left: targetRect.left,
      width: targetRect.width,
      height: targetRect.height,
      "--accent": currentStep.accent,
    } as CSSProperties;
  }, [currentStep.accent, targetRect]);

  if (!ready) return null;

  return (
    <>
      {open && (
        <div className={styles.layer} dir={isAr ? "rtl" : "ltr"}>
          {targetRect && <div className={styles.spotlight} style={spotlightStyle} aria-hidden="true" />}
          <div
            ref={(node) => {
              dialogRef.current = node;
              cardRef.current = node;
            }}
            className={`${styles.card} ${cardPosition.centered ? styles.cardCentered : ""}`}
            style={cardStyle}
            role="dialog"
            aria-modal="false"
            aria-labelledby="rased-onboarding-title"
            aria-describedby="rased-onboarding-body"
            tabIndex={-1}
          >
            <div className={styles.cardGlow} aria-hidden="true" />
            <div className={styles.topRow}>
              <div className={styles.badge}>
                <span>{isAr ? "مهمة" : "Mission"}</span>
                <strong>{String(stepIndex + 1).padStart(2, "0")}</strong>
              </div>
              <div className={styles.score} aria-label={`${progress}%`}>
                <span>{progress}</span>
                <small>%</small>
              </div>
            </div>

            <div className={styles.visual} aria-hidden="true">
              <div className={styles.orbit}>
                <span />
                <span />
                <span />
              </div>
              <div className={styles.route}>
                {TOUR_STEPS.map((step, index) => (
                  <span
                    key={step.id}
                    className={[
                      styles.routeNode,
                      index < stepIndex ? styles.routeNodeDone : "",
                      index === stepIndex ? styles.routeNodeActive : "",
                    ].filter(Boolean).join(" ")}
                  />
                ))}
              </div>
            </div>

            <p className={styles.targetLabel}>{currentStep.targetLabel[lang]}</p>
            <h2 id="rased-onboarding-title" className={styles.title}>
              {currentStep.title[lang]}
            </h2>
            <p id="rased-onboarding-body" className={styles.body}>
              {currentStep.body[lang]}
            </p>

            <div className={styles.objective}>
              <span className={styles.objectiveMark} aria-hidden="true" />
              <span>{currentStep.objective[lang]}</span>
            </div>

            {needsPort && (
              <button
                type="button"
                className={styles.action}
                onClick={onOpenSamplePort}
              >
                {isAr ? "فتح منفذ تجريبي" : "Open sample port"}
              </button>
            )}

            <div className={styles.progress} aria-hidden="true">
              <span style={{ width: `${progress}%` }} />
            </div>

            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => finish(true)}
              >
                {isAr ? "تخطي" : "Skip"}
              </button>
              <div className={styles.stepActions}>
                <button
                  type="button"
                  className={styles.ghost}
                  onClick={() => setStepIndex((value) => Math.max(0, value - 1))}
                  disabled={!canGoBack}
                >
                  {isAr ? "السابق" : "Back"}
                </button>
                <button
                  type="button"
                  className={styles.primary}
                  onClick={() => {
                    if (needsPort) {
                      onOpenSamplePort?.();
                      window.setTimeout(measure, 140);
                      return;
                    }
                    if (canAdvance) {
                      setStepIndex((value) => Math.min(totalSteps - 1, value + 1));
                    } else {
                      finish(false);
                    }
                  }}
                >
                  {needsPort
                    ? (isAr ? "فتح منفذ تجريبي" : "Open sample port")
                    : canAdvance ? (isAr ? "التالي" : "Next") : (isAr ? "إنهاء" : "Finish")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </>
  );
}
