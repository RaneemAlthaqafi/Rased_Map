import { screen } from "@testing-library/react-native";
import React from "react";

import { renderWithProviders, setLang } from "@/test-utils";
import type { PortCardVM } from "@/domain/transforms";
import { PortListItem } from "../PortListItem";

const realCard: PortCardVM = {
  portCd: "31",
  nameAr: "البطحاء",
  nameEn: "Al-Batha",
  latitude: 24.14,
  longitude: 51.56,
  hasData: true,
  totalToday: 1500,
  predictedPassenger: 1000,
  predictedCargo: 500,
  actualPassenger: 1000,
  actualCargo: 500,
  isReal: true,
  todayDate: "2026-06-01",
  capacityUtilizationPct: 80,
  avgDaily: 1200,
  congestionScore: 70,
  congestionLevel: "high",
  dateMin: "2026-01-01",
  dateMax: "2026-06-01",
};

const noDataCard: PortCardVM = { ...realCard, portCd: "66", nameAr: "الوديعة", nameEn: "Al-Wadiah", hasData: false, totalToday: null, congestionLevel: null, congestionScore: null };

describe("PortListItem", () => {
  it("renders the Arabic port name in RTL (ar) mode", async () => {
    await setLang("ar");
    renderWithProviders(<PortListItem card={realCard} onPress={() => {}} />);
    expect(screen.getByText("البطحاء")).toBeTruthy();
    // congestion label present for a real card
    expect(screen.getByText("ازدحام عالٍ")).toBeTruthy();
  });

  it("renders the English name in en mode", async () => {
    await setLang("en");
    renderWithProviders(<PortListItem card={realCard} onPress={() => {}} />);
    expect(screen.getByText("Al-Batha")).toBeTruthy();
  });

  it("shows a no-data label instead of a fabricated value", async () => {
    await setLang("en");
    renderWithProviders(<PortListItem card={noDataCard} onPress={() => {}} />);
    expect(screen.getByText("No data available")).toBeTruthy();
  });
});
