"use client";

import { LangProvider, useI18n } from "@/lib/i18n/context";

function DirWrapper({ children }: { children: React.ReactNode }) {
  const { lang } = useI18n();
  const dir = lang === "ar" ? "rtl" : "ltr";
  return (
    <div dir={dir} lang={lang} className="min-h-screen">
      {children}
    </div>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <LangProvider>
      <DirWrapper>{children}</DirWrapper>
    </LangProvider>
  );
}
