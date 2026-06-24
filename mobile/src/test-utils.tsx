import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderOptions } from "@testing-library/react-native";
import React from "react";
import { I18nextProvider } from "react-i18next";

import i18n from "@/i18n";
import { ThemeProvider } from "@/theme/ThemeProvider";

/** Render a component inside the app's Theme + i18n + Query providers. */
export function renderWithProviders(ui: React.ReactElement, options?: RenderOptions) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>{ui}</ThemeProvider>
      </I18nextProvider>
    </QueryClientProvider>,
    options,
  );
}

export async function setLang(lang: "ar" | "en") {
  await i18n.changeLanguage(lang);
}
