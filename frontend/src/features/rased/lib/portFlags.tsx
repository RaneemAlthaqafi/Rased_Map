import type { PortSeed } from "../data/ports";

type PortCountryMeta = {
  iso: string;
  nameEn: string;
};

const FALLBACK_COUNTRY: PortCountryMeta = { iso: "SA", nameEn: "Saudi Arabia" };

const COUNTRY_BY_REGION_HINT: Array<[needle: string, meta: PortCountryMeta]> = [
  ["kuwait", { iso: "KW", nameEn: "Kuwait" }],
  ["bahrain", { iso: "BH", nameEn: "Bahrain" }],
  ["qatar", { iso: "QA", nameEn: "Qatar" }],
  ["uae", { iso: "AE", nameEn: "United Arab Emirates" }],
  ["oman", { iso: "OM", nameEn: "Oman" }],
  ["yemen", { iso: "YE", nameEn: "Yemen" }],
  ["iraq", { iso: "IQ", nameEn: "Iraq" }],
  ["jordan", { iso: "JO", nameEn: "Jordan" }],
];

function flagEmoji(iso: string): string {
  const code = iso.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(
    ...Array.from(code).map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65),
  );
}

export function getPortCountryMeta(port: PortSeed): PortCountryMeta & { flag: string } {
  const hint = port.regionHintEn.toLowerCase();
  const meta = COUNTRY_BY_REGION_HINT.find(([needle]) => hint.includes(needle))?.[1] ?? FALLBACK_COUNTRY;
  return { ...meta, flag: flagEmoji(meta.iso) };
}

export function PortFlag({ port, className = "" }: { port: PortSeed; className?: string }) {
  const country = getPortCountryMeta(port);
  return (
    <span
      className={`rased-port-flag ${className}`.trim()}
      title={country.nameEn}
      aria-label={country.nameEn}
    >
      <span aria-hidden>{country.flag}</span>
    </span>
  );
}

export function PortNameWithFlag({
  port,
  lang,
  className = "",
}: {
  port: PortSeed;
  lang: "ar" | "en";
  className?: string;
}) {
  return (
    <span className={`rased-port-name-with-flag ${className}`.trim()}>
      <PortFlag port={port} />
      <span>{lang === "ar" ? port.nameAr : port.nameEn}</span>
    </span>
  );
}
