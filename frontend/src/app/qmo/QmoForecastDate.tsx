"use client";

import { useEffect, useId, useMemo, useState } from "react";

interface Props {
  lang: "ar" | "en";
  value: string;
  dates: string[];
  disabled: boolean;
  onChange: (date: string) => void;
}

export function QmoForecastDate({ lang, value, dates, disabled, onChange }: Props) {
  const id = useId();
  const [rejected, setRejected] = useState(false);
  const available = useMemo(() => [...new Set(dates)].sort(), [dates]);
  const isAr = lang === "ar";

  useEffect(() => { setRejected(false); }, [value, dates]);

  return <div className="qmo-field qmo-date-field">
    <label htmlFor={id}>{isAr ? "التاريخ" : "Date"}</label>
    <input
      id={id}
      type="date"
      dir="ltr"
      lang={lang}
      value={value}
      min={available[0]}
      max={available.at(-1)}
      disabled={disabled || available.length === 0}
      aria-describedby={rejected || available.length === 0 ? `${id}-message` : undefined}
      onClick={(event) => {
        try {
          event.currentTarget.showPicker?.();
        } catch {
          // Native keyboard entry remains available when the browser blocks the picker.
        }
      }}
      onChange={(event) => {
        const next = event.currentTarget.value;
        if (!available.includes(next)) {
          setRejected(true);
          return;
        }
        setRejected(false);
        onChange(next);
      }}
    />
    {available.length === 0 ? <span id={`${id}-message`} className="qmo-date-message">{isAr ? "لا توجد تواريخ توقع متاحة" : "No forecast dates available"}</span> : rejected && <span id={`${id}-message`} className="qmo-date-message is-error" role="alert">{isAr ? "لا توجد توقعات لهذا اليوم. لم يتغير التاريخ المحدد." : "No forecast is available for that day. The selected date is unchanged."}</span>}
  </div>;
}
