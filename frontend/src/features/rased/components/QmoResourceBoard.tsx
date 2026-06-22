"use client";

import { useEffect, useState } from "react";
import type { PortSeed } from "../data/ports";
import {
  fetchQmoResourceBoard,
  type QmoResourceBoardResponse,
} from "@/lib/api/rased-api";
import { trafficGroupLabel, type TrafficGroup } from "../lib/trafficFilters";
import { QmoAssistantLauncher } from "./QmoAssistantLauncher";

interface Props {
  port: PortSeed;
  selectedDate: string;
  activeGroup?: TrafficGroup | null;
  lang: "ar" | "en";
  onOpenResourceStatus?: () => void;
  onOpenQmoAssistant?: () => void;
}

type ResourceState = "loading" | "ready" | "missing";

// Temporary switch: hide the Mu'een (مُعين) assistant launcher. Set to true to
// bring it back.
const MUEEN_ENABLED = false;

function latestFreshness(board: QmoResourceBoardResponse | null): string | null {
  if (!board?.sourceFreshness) return null;
  return Object.values(board.sourceFreshness)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1) ?? null;
}

function ResourceIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 9h18M8 9v11M14 9v11" />
      <path d="M6 14h2M11 14h2M17 14h1M6 17h2M11 17h2M17 17h1" />
    </svg>
  );
}

export function QmoResourceBoard({
  port,
  selectedDate,
  activeGroup = null,
  lang,
  onOpenResourceStatus,
  onOpenQmoAssistant,
}: Props) {
  const isAr = lang === "ar";
  const [resourceState, setResourceState] = useState<ResourceState>("loading");
  const [freshness, setFreshness] = useState<string | null>(null);
  // Expected waiting time (P90, minutes) straight from the QMO board — real data
  // only; shown when present, otherwise simply omitted (no invented values).
  const [waitMin, setWaitMin] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const portCd = Number(port.portCd);

    setResourceState("loading");
    setFreshness(null);
    setWaitMin(null);

    if (!Number.isFinite(portCd)) {
      setResourceState("missing");
      return;
    }

    fetchQmoResourceBoard({ port_cd: portCd, date: selectedDate })
      .then((board) => {
        if (cancelled) return;
        setResourceState(board.hasQmoData ? "ready" : "missing");
        setFreshness(latestFreshness(board));
        setWaitMin(typeof board.waitP90Min === "number" ? board.waitP90Min : null);
      })
      .catch(() => {
        if (cancelled) return;
        setResourceState("missing");
        setWaitMin(null);
      });

    return () => {
      cancelled = true;
    };
  }, [port.portCd, selectedDate]);

  const title = isAr ? "حالة الموارد" : "Resource Status";
  const activeFilterLabel = activeGroup ? trafficGroupLabel(activeGroup, lang) : null;
  const subtitle = isAr
    ? "\u062a\u0648\u0635\u064a\u0627\u062a \u0627\u0644\u0645\u0633\u0627\u0631\u0627\u062a \u0648\u0627\u0644\u0645\u0648\u0638\u0641\u064a\u0646 \u062d\u0633\u0628 \u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629"
    : "Lane and staffing recommendations by shift";
  const freshnessLabel = freshness
    ? (isAr ? `آخر تحديث ${freshness.slice(0, 16).replace("T", " ")}` : `Updated ${freshness.slice(0, 16).replace("T", " ")}`)
    : subtitle;

  return (
    <section
      className={`rased-qmo-board rased-resource-card is-${resourceState}`}
      aria-label={title}
    >
      <button
        type="button"
        className="rased-resource-status-button"
        onClick={onOpenResourceStatus}
      >
        <span className="rased-resource-status-icon">
          <ResourceIcon />
        </span>
        <span className="rased-resource-status-copy">
          <span className="rased-resource-eyebrow">
            {isAr ? "\u0625\u062f\u0627\u0631\u0629 \u0645\u0648\u0627\u0631\u062f \u0627\u0644\u0645\u0646\u0641\u0630" : "Port Resource Management"}
          </span>
          <strong>{title}</strong>
          {activeFilterLabel ? (
            <span className="rased-resource-filter-chip">{activeFilterLabel}</span>
          ) : null}
          {resourceState === "ready" && waitMin != null ? (
            <span className="rased-resource-wait">
              {isAr
                ? `زمن الانتظار المتوقّع · ${Math.round(waitMin)} دقيقة`
                : `Est. wait · ${Math.round(waitMin)} min`}
            </span>
          ) : null}
          <span>{freshnessLabel}</span>
        </span>
      </button>
      {MUEEN_ENABLED ? (
        <QmoAssistantLauncher port={port} lang={lang} onOpen={onOpenQmoAssistant} />
      ) : null}
    </section>
  );
}
