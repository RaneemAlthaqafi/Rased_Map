"use client";

import { useEffect } from "react";
import type { PortSeed } from "../data/ports";
import { PortNameWithFlag } from "../lib/portFlags";
import { trafficGroupLabel, type TrafficGroup } from "../lib/trafficFilters";
import { QmoResourceTable } from "./QmoResourceTable";

interface Props {
  port: PortSeed;
  selectedDate: string;
  activeGroup?: TrafficGroup | null;
  lang: "ar" | "en";
  onClose: () => void;
}

export function QmoResourceDetailsPanel({
  port,
  selectedDate,
  activeGroup = null,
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
      className={`rased-context-panel rased-resource-details-panel rased-context-left-panel rased-day-panel-${isAr ? "ar" : "en"}`}
      dir={isAr ? "rtl" : "ltr"}
      role="dialog"
      aria-modal="false"
      aria-label={isAr ? "\u062d\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u0631\u062f" : "Resource status"}
    >
      <div className="rased-day-panel-glow" aria-hidden />

      <header className="rased-day-panel-head">
        <div className="rased-day-panel-eyebrow">
          <span>{isAr ? "\u062d\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u0631\u062f" : "Resource status"}</span>
          <span aria-hidden>·</span>
          <PortNameWithFlag port={port} lang={lang} className="is-inline" />
          <span aria-hidden>·</span>
          <span>{selectedDate}</span>
          {activeGroup ? (
            <>
              <span aria-hidden>·</span>
              <span className="rased-day-panel-filter-chip">{trafficGroupLabel(activeGroup, lang)}</span>
            </>
          ) : null}
        </div>
        <h2 className="rased-day-panel-title">
          <span className="rased-day-panel-day">
            {isAr ? "\u0627\u0644\u062e\u0637\u0629 \u0627\u0644\u0645\u0642\u062a\u0631\u062d\u0629 \u0644\u0644\u0645\u0633\u0627\u0631\u0627\u062a \u0648\u0627\u0644\u0645\u0648\u0638\u0641\u064a\u0646" : "Recommended lanes and staff"}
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
            activeGroup={activeGroup}
            lang={lang}
          />
        </div>
      </div>
    </aside>
  );
}
