import { formatCompact, formatDateFull, formatNum, formatPercent } from "../format";

describe("number formatting", () => {
  it("formats integers in en-US with grouping", () => {
    expect(formatNum(12345, "en")).toBe("12,345");
  });

  it("returns an em dash for non-finite values", () => {
    expect(formatNum(null, "en")).toBe("—");
    expect(formatCompact(undefined, "ar")).toBe("—");
  });

  it("appends the right percent sign per language", () => {
    expect(formatPercent(87, "en")).toBe("87%");
    expect(formatPercent(87, "ar").endsWith("٪")).toBe(true);
  });
});

describe("date formatting", () => {
  it("renders a 4-digit Gregorian year in English", () => {
    const out = formatDateFull("2026-06-01", "en");
    expect(out).toMatch(/2026/);
  });

  it("renders a 4-digit year in Arabic (forced Gregorian calendar)", () => {
    const out = formatDateFull("2026-06-01", "ar");
    // ar-SA-u-ca-gregory yields the Gregorian 2026 (in Arabic-Indic digits).
    expect(out).toMatch(/(٢٠٢٦|2026)/);
  });
});
