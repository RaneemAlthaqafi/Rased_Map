"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { PortSeed } from "../data/ports";
import {
  askQmoAssistant,
  type QmoAssistantEvidenceRow,
  type QmoAssistantResponse,
} from "@/lib/api/rased-api";

interface LauncherProps {
  port: PortSeed | null;
  lang: "ar" | "en";
  onOpen?: () => void;
}

interface PanelProps {
  port: PortSeed;
  selectedDate: string;
  lang: "ar" | "en";
  onClose: () => void;
}

type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  content: string;
  response?: QmoAssistantResponse;
};

const LABELS = {
  ar: {
    name: "مُعين",
    subtitle: "مساعد راصد الذكي لتوزيع الموارد",
    currentPort: "المنفذ الحالي",
    choosePort: "اختر منفذاً من الخريطة لتفعيل مُعين",
    ready: "جاهز",
    inactive: "غير مفعل",
    close: "إغلاق",
    aiDisclosure: "مساعد موارد تشغيلي مدعوم بتحليل QMO و Qwen عند تفعيله",
    inputPlaceholder: "اسأل عن الأولوية، النقص، المناوبة، أو الإجراء...",
    send: "إرسال",
    loading: "مُعين يحلل بيانات QMO للمنفذ المحدد...",
    unavailable: "مُعين غير متاح مؤقتا. حاول مرة أخرى لاحقا.",
    recommendation: "توصية تشغيلية",
    evidence: "الدليل من بيانات QMO",
    quickPrompts: ["رتّب الأولويات", "وين أكبر نقص؟", "قارن المناوبات", "ركّز على الشحن", "ركّز على الركاب"],
    initial: (portName: string) => `أنا مُعين، مربوط الآن ببيانات QMO لمنفذ ${portName} فقط. أقدر أتحاور معك عن الأولوية، النقص، المناوبات، الشحن، الركاب، والمسارات، وأعرض الدليل بنفس منطق جدول حالة الموارد بدون اختراع أرقام.`,
    cols: {
      port: "المنفذ",
      code: "الرمز",
      date: "التاريخ",
      direction: "الاتجاه",
      procedure: "الإجراء",
      laneType: "النوع",
      shift: "المناوبة",
      currentLanes: "مسارات حالية",
      recommendedLanes: "مسارات مقترحة",
      extraLanes: "مسارات إضافية",
      currentEmployees: "موظفون حاليون",
      recommendedEmployees: "موظفون مقترحون",
      extraEmployees: "موظفون إضافيون",
      status: "الحالة",
    },
  },
  en: {
    name: "Mu'een",
    subtitle: "RASID intelligent resource distribution assistant",
    currentPort: "Current port",
    choosePort: "Select a port from the map or table to enable Mu'een",
    ready: "Ready",
    inactive: "Inactive",
    close: "Close",
    aiDisclosure: "QMO-grounded assistant, Qwen-enhanced when the on-prem model is enabled",
    inputPlaceholder: "Ask about priorities, gaps, shifts, cargo, passengers...",
    send: "Send",
    loading: "Checking QMO evidence for the selected port...",
    unavailable: "Mu'een is temporarily unavailable. Please try again later.",
    recommendation: "Operational recommendation",
    evidence: "Evidence",
    quickPrompts: ["Rank priorities", "Where is the biggest gap?", "Compare shifts", "Focus on cargo", "Focus on passengers"],
    initial: (portName: string) => `I am Mu'een, connected only to trusted QMO data for ${portName}. Ask me about priorities, gaps, shifts, cargo, passengers, lanes, or staffing; I will answer with evidence from the Resource Status logic.`,
    cols: {
      port: "Port",
      code: "Code",
      date: "Date",
      direction: "Direction",
      procedure: "Procedure",
      laneType: "Type",
      shift: "Shift",
      currentLanes: "Current lanes",
      recommendedLanes: "Rec. lanes",
      extraLanes: "Extra lanes",
      currentEmployees: "Current staff",
      recommendedEmployees: "Rec. staff",
      extraEmployees: "Extra staff",
      status: "Status",
    },
  },
} as const;

function AssistantIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M7 8.5h10M7 12h6" />
      <path d="M5.5 4.5h13a2 2 0 0 1 2 2v8.7a2 2 0 0 1-2 2h-5.3L9 20.4v-3.2H5.5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2Z" />
      <path d="M16.8 11.8l1.1 1.1 2.1-2.4" />
    </svg>
  );
}

function makeInitialMessage(labels: typeof LABELS.ar | typeof LABELS.en, portName: string): ChatMessage {
  return {
    id: `assistant-initial-${portName}`,
    role: "assistant",
    content: labels.initial(portName),
  };
}

function formatCell(value: string | number | null | undefined, lang: "ar" | "en"): string {
  if (value == null || value === "") return "—";
  if (typeof value === "number") {
    return new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en-US", {
      maximumFractionDigits: 0,
    }).format(value);
  }
  return value;
}

function evidenceLaneKind(row: QmoAssistantEvidenceRow): "cargo" | "passenger" | null {
  const text = `${row.laneType ?? ""} ${row.procedure ?? ""}`.toLowerCase();
  if (text.includes("cargo") || text.includes("truck") || text.includes("شحن")) return "cargo";
  if (text.includes("passenger") || text.includes("vehicle") || text.includes("ركاب")) return "passenger";
  return null;
}

function evidenceDirectionKind(row: QmoAssistantEvidenceRow): "arrival" | "departure" | null {
  const text = `${row.direction ?? ""}`.toLowerCase();
  if (text.includes("depart") || text.includes("out") || text.includes("export") || text.includes("مغادرة") || text.includes("تصدير")) {
    return "departure";
  }
  if (text.includes("arrival") || text.includes("in") || text.includes("import") || text.includes("قدوم") || text.includes("استيراد")) {
    return "arrival";
  }
  return null;
}

function evidenceLaneTypeLabel(row: QmoAssistantEvidenceRow, lang: "ar" | "en"): string {
  const kind = evidenceLaneKind(row);
  if (kind === "cargo") return lang === "ar" ? "شحن" : "Cargo";
  if (kind === "passenger") return lang === "ar" ? "ركاب" : "Passenger";
  return formatCell(row.laneType, lang);
}

function evidenceDirectionLabel(row: QmoAssistantEvidenceRow, lang: "ar" | "en"): string {
  const direction = evidenceDirectionKind(row);
  const lane = evidenceLaneKind(row);
  if (!direction) return formatCell(row.direction, lang);
  if (lane === "cargo") {
    if (lang === "ar") return direction === "arrival" ? "استيراد" : "تصدير";
    return direction === "arrival" ? "Import" : "Export";
  }
  if (lang === "ar") return direction === "arrival" ? "قدوم" : "مغادرة";
  return direction === "arrival" ? "Arrival" : "Departure";
}

function gapCell(value: number | null | undefined, gap: number | null | undefined, lang: "ar" | "en") {
  return (
    <span className="rased-qmo-assistant-metric">
      <strong>{formatCell(value, lang)}</strong>
      {gap && gap > 0 ? <small>+{formatCell(gap, lang)}</small> : null}
    </span>
  );
}

function EvidenceTable({
  rows,
  lang,
}: {
  rows: QmoAssistantEvidenceRow[];
  lang: "ar" | "en";
}) {
  if (rows.length === 0) return null;
  const labels = LABELS[lang].cols;
  return (
    <div className="rased-qmo-assistant-evidence">
      <div className="rased-qmo-assistant-evidence-title">{LABELS[lang].evidence}</div>
      <div className="rased-qmo-assistant-evidence-scroll">
        <table>
          <thead>
            <tr>
              <th>{labels.laneType}</th>
              <th>{labels.direction}</th>
              <th>{labels.procedure}</th>
              <th>{labels.shift}</th>
              <th>{labels.recommendedLanes}</th>
              <th>{labels.recommendedEmployees}</th>
              <th>{labels.status}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.portCode}-${row.date}-${row.procedure ?? "row"}-${row.shift ?? ""}-${index}`}>
                <td>{evidenceLaneTypeLabel(row, lang)}</td>
                <td>{evidenceDirectionLabel(row, lang)}</td>
                <td>{formatCell(row.procedure, lang)}</td>
                <td>{formatCell(row.shift, lang)}</td>
                <td>{gapCell(row.recommendedLanes, row.extraLanesNeeded, lang)}</td>
                <td>{gapCell(row.recommendedEmployees, row.extraEmployeesNeeded, lang)}</td>
                <td>
                  <span className={`rased-qmo-assistant-status is-${row.attentionFlag ?? row.status ?? "stable"}`}>
                    {formatCell(row.status, lang)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function QmoAssistantLauncher({ port, lang, onOpen }: LauncherProps) {
  const labels = LABELS[lang];
  const isAr = lang === "ar";
  const portCode = port ? Number(port.portCd) : NaN;
  const active = Boolean(port && Number.isFinite(portCode));
  const portName = useMemo(() => {
    if (!port) return "";
    return isAr ? port.nameAr : port.nameEn;
  }, [isAr, port]);

  return (
    <button
      type="button"
      className={`rased-qmo-assistant-launcher ${active ? "is-active" : "is-inactive"}`}
      disabled={!active}
      onClick={onOpen}
      aria-label={labels.name}
    >
      <span className="rased-qmo-assistant-launcher-icon">
        <AssistantIcon />
      </span>
      <span className="rased-qmo-assistant-launcher-copy">
        <strong>{labels.name}</strong>
        <span>{labels.subtitle}</span>
        <small>{active ? `${labels.currentPort}: ${portName}` : labels.choosePort}</small>
      </span>
    </button>
  );
}

export function QmoAssistantPanel({
  port,
  selectedDate,
  lang,
  onClose,
}: PanelProps) {
  const labels = LABELS[lang];
  const isAr = lang === "ar";
  const portCode = Number(port.portCd);
  const portName = isAr ? port.nameAr : port.nameEn;
  const active = Number.isFinite(portCode);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    portName ? [makeInitialMessage(labels, portName)] : [],
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages(portName ? [makeInitialMessage(labels, portName)] : []);
    setInput("");
    setSending(false);
  }, [labels, portName, portCode, selectedDate]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, sending]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submitText(rawText: string) {
    const text = rawText.trim();
    if (!text || !active || sending) return;

    const history = messages
      .slice(-8)
      .map((message) => ({
        role: message.role,
        content: message.content,
      }));

    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
    };
    setMessages((current) => [...current, userMessage]);
    setInput("");
    setSending(true);

    try {
      const response = await askQmoAssistant({
        selected_port_code: portCode,
        date: selectedDate,
        message: text,
        language: lang,
        history,
      });
      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: response.answer,
          response,
        },
      ]);
    } catch {
      setMessages((current) => [
        ...current,
        {
          id: `assistant-error-${Date.now()}`,
          role: "assistant",
          content: labels.unavailable,
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitText(input);
  }

  return (
    <aside
      className={`rased-day-panel rased-qmo-assistant-panel rased-day-panel-${isAr ? "ar" : "en"}`}
      dir={isAr ? "rtl" : "ltr"}
      role="dialog"
      aria-modal="false"
      aria-label={labels.name}
    >
      <div className="rased-day-panel-glow" aria-hidden />

      <header className="rased-day-panel-head rased-qmo-assistant-panel-head">
        <div className="rased-qmo-assistant-title">
          <strong>{labels.name}</strong>
          <span>{labels.subtitle}</span>
          <small>{labels.aiDisclosure}</small>
        </div>
        <button
          type="button"
          className="rased-day-panel-close"
          onClick={onClose}
          aria-label={labels.close}
        >
          ×
        </button>
      </header>

      <div className="rased-day-panel-body rased-qmo-assistant-panel-body">
        <div className="rased-qmo-assistant-thread">
          {messages.map((message) => (
            <article key={message.id} className={`rased-qmo-assistant-message is-${message.role}`}>
              <div className="rased-qmo-assistant-bubble">
                <p>{message.content}</p>
                {message.response?.usedNumbers ? (
                  <EvidenceTable rows={message.response.evidence} lang={lang} />
                ) : null}
                {message.response?.recommendation ? (
                  <div className="rased-qmo-assistant-recommendation">
                    <span>{labels.recommendation}</span>
                    <strong>{message.response.recommendation}</strong>
                  </div>
                ) : null}
              </div>
            </article>
          ))}
          {sending ? (
            <article className="rased-qmo-assistant-message is-assistant">
              <div className="rased-qmo-assistant-bubble is-loading">
                <span className="rased-qmo-assistant-typing" aria-hidden />
                <p>{labels.loading}</p>
              </div>
            </article>
          ) : null}
          <div ref={endRef} />
        </div>

        <div className="rased-qmo-assistant-prompts" aria-label={isAr ? "أسئلة مقترحة" : "Suggested prompts"}>
          {labels.quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => submitText(prompt)}
              disabled={!active || sending}
            >
              {prompt}
            </button>
          ))}
        </div>

        <form className="rased-qmo-assistant-composer" onSubmit={sendMessage}>
          <input
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={labels.inputPlaceholder}
            disabled={!active || sending}
          />
          <button type="submit" disabled={!input.trim() || !active || sending}>
            {labels.send}
          </button>
        </form>
      </div>
    </aside>
  );
}
