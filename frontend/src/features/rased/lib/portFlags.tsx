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

export function getPortCountryMeta(port: PortSeed): PortCountryMeta {
  const hint = port.regionHintEn.toLowerCase();
  return COUNTRY_BY_REGION_HINT.find(([needle]) => hint.includes(needle))?.[1] ?? FALLBACK_COUNTRY;
}

function Serration({ fill, points = 5 }: { fill: string; points?: number }) {
  const step = 36 / points;
  const d = Array.from({ length: points }, (_, index) => {
    const y0 = index * step;
    const y1 = y0 + step / 2;
    const y2 = y0 + step;
    return `L0 ${y0} L11 ${y1} L0 ${y2}`;
  }).join(" ");
  return <path d={`M0 0 ${d} L0 36 Z`} fill={fill} />;
}

function GulfFlagIcon({ iso }: { iso: string }) {
  const code = iso.toUpperCase();
  if (code === "KW") {
    return (
      <svg className="rased-flag-icon" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="12" fill="#007A3D" />
        <rect y="12" width="36" height="12" fill="#FFFFFF" />
        <rect y="24" width="36" height="12" fill="#CE1126" />
        <polygon points="0,0 13,9 13,27 0,36" fill="#111111" />
      </svg>
    );
  }
  if (code === "BH") {
    return (
      <svg className="rased-flag-icon" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="36" fill="#CE1126" />
        <Serration fill="#FFFFFF" points={5} />
      </svg>
    );
  }
  if (code === "QA") {
    return (
      <svg className="rased-flag-icon" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="36" fill="#8A1538" />
        <Serration fill="#FFFFFF" points={9} />
      </svg>
    );
  }
  if (code === "AE") {
    return (
      <svg className="rased-flag-icon" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="12" fill="#009739" />
        <rect y="12" width="36" height="12" fill="#FFFFFF" />
        <rect y="24" width="36" height="12" fill="#000000" />
        <rect width="12" height="36" fill="#EF3340" />
      </svg>
    );
  }
  if (code === "OM") {
    return (
      <svg className="rased-flag-icon" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="12" fill="#FFFFFF" />
        <rect y="12" width="36" height="12" fill="#DB161B" />
        <rect y="24" width="36" height="12" fill="#00843D" />
        <rect width="13" height="36" fill="#DB161B" />
      </svg>
    );
  }
  if (code === "YE") {
    return (
      <svg className="rased-flag-icon" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="12" fill="#CE1126" />
        <rect y="12" width="36" height="12" fill="#FFFFFF" />
        <rect y="24" width="36" height="12" fill="#000000" />
      </svg>
    );
  }
  if (code === "IQ") {
    return (
      <svg className="rased-flag-icon" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="12" fill="#CE1126" />
        <rect y="12" width="36" height="12" fill="#FFFFFF" />
        <rect y="24" width="36" height="12" fill="#000000" />
        <rect x="13" y="16" width="10" height="4" rx="1" fill="#007A3D" />
      </svg>
    );
  }
  if (code === "JO") {
    return (
      <svg className="rased-flag-icon" viewBox="0 0 36 36" aria-hidden="true">
        <rect width="36" height="12" fill="#000000" />
        <rect y="12" width="36" height="12" fill="#FFFFFF" />
        <rect y="24" width="36" height="12" fill="#007A3D" />
        <polygon points="0,0 18,18 0,36" fill="#CE1126" />
        <circle cx="7" cy="18" r="1.5" fill="#FFFFFF" />
      </svg>
    );
  }
  return (
    <svg className="rased-flag-icon" viewBox="0 0 36 36" aria-hidden="true">
      <rect width="36" height="36" fill="#006C35" />
      <path d="M8 23h20" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M11 16h14" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" opacity="0.92" />
    </svg>
  );
}

export function PortFlag({ port, className = "" }: { port: PortSeed; className?: string }) {
  const country = getPortCountryMeta(port);
  return (
    <span
      className={`rased-port-flag ${className}`.trim()}
      title={country.nameEn}
      aria-label={country.nameEn}
    >
      <GulfFlagIcon iso={country.iso} />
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
