"use client";

import { useEffect } from "react";
import type { PortSeed } from "../data/ports";
import { QmoResourceTable } from "./QmoResourceTable";

interface Props {
  port: PortSeed;
  selectedDate: string;
  lang: "ar" | "en";
  onClose: () => void;
}

export function QmoResourceDetailsPanel({
  port,
  selectedDate,
  lang,
  onClose,
}: Props) {
  const isAr = lang === "ar";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside
      className={`rased-day-panel rased-resource-details-panel rased-day-panel-${isAr ? "ar" : "en"}`}
      dir={isAr ? "rtl" : "ltr"}
      role="dialog"
      aria-modal="false"
      aria-label={isAr ? "\u062d\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u0631\u062f" : "Resource status"}
    >
      <div className="rased-day-panel-glow" aria-hidden />

      <header className="rased-day-panel-head">
        <div className="rased-day-panel-eyebrow">
          {isAr ? "\u062d\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u0631\u062f" : "Resource status"} · {isAr ? port.nameAr : port.nameEn} · {selectedDate}
        </div>
        <h2 className="rased-day-panel-title">
          <span className="rased-day-panel-day">
            {isAr ? "\u0627\u0644\u062e\u0637\u0629 \u0627\u0644\u0645\u0642\u062a\u0631\u062d\u0629 \u0644\u0644\u0645\u0633\u0627\u0631\u0627\u062a \u0648\u0627\u0644\u0645\u0648\u0638\u0641\u064a\u0646" : "Recommended lanes and staff"}
          </span>
          <span className="rased-day-panel-date">
            {isAr ? "\u0645\u0639 \u0625\u0628\u0631\u0627\u0632 \u0627\u0644\u0641\u062c\u0648\u0627\u062a \u062d\u0633\u0628 \u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629" : "Gaps highlighted by shift"}
          </span>
        </h2>
        <button
          type="button"
          className="rased-day-panel-close"
          aria-label={isAr ? "\u0625\u063a\u0644\u0627\u0642" : "Close"}
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <div className="rased-day-panel-body rased-resource-details-body">
        <div className="rased-resource-table-shell rased-resource-details-table">
          <QmoResourceTable
            portCd={Number(port.portCd)}
            selectedDate={selectedDate}
            lang={lang}
          />
        </div>
      </div>
    </aside>
  );
}
