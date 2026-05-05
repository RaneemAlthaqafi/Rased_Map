<style>
  @page { size: A4; margin: 22mm 18mm; }
  body, html {
    font-family: "Inter", "Segoe UI", Arial, sans-serif;
    direction: ltr; text-align: left;
    color: #0d1b2a; line-height: 1.7;
    background: #ffffff;
  }
  h1, h2, h3, h4 { color: #04252a; font-weight: 700; }
  h1 {
    font-size: 28pt; margin: 0 0 6pt;
    border-bottom: 3px solid #007C8A; padding-bottom: 8pt;
  }
  h2 {
    font-size: 17pt; margin: 22pt 0 8pt;
    color: #007C8A;
    border-left: 4px solid #007C8A; padding-left: 10pt;
  }
  h3 { font-size: 13pt; margin: 14pt 0 4pt; color: #045a66; }
  p, li { font-size: 11pt; }
  ul, ol { padding-left: 22pt; }
  li { margin-bottom: 4pt; }
  strong { color: #04252a; }

  .cover {
    text-align: center; padding: 20pt 0 26pt;
    border-bottom: 2px solid #007C8A;
    margin-bottom: 18pt;
  }
  .cover h1 { border: 0; font-size: 34pt; margin: 6pt 0; }
  .cover .sub { font-size: 12pt; color: #334868; }
  .cover-logo { display: block; max-width: 220pt; height: auto; margin: 0 auto 14pt; }

  .meta {
    background: #f0f7f8;
    border: 1px solid #c2dee1;
    border-radius: 8px;
    padding: 10pt 14pt; margin: 14pt 0;
    font-size: 10.5pt; color: #04252a;
  }
  .meta strong { color: #007C8A; }

  .callout {
    background: #f0f7f8;
    border-left: 4px solid #007C8A;
    padding: 10pt 14pt; margin: 10pt 0;
    border-radius: 4pt; font-size: 11pt;
  }

  table {
    width: 100%; border-collapse: collapse; margin: 8pt 0 12pt;
    font-size: 10.5pt;
  }
  th, td {
    border: 1px solid #c2dee1; padding: 6pt 9pt; text-align: left;
  }
  th { background: #007C8A; color: #ffffff; font-weight: 600; }
  tr:nth-child(even) td { background: #f7fbfb; }

  hr { border: 0; border-top: 1px solid #c2dee1; margin: 18pt 0; }
  code {
    background: #f0f7f8; padding: 1pt 5pt; border-radius: 3pt;
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
    font-size: 9.5pt; color: #045a66;
  }

  /* ── Color swatch grid ──────────────────────────────────────── */
  .swatches { display: flex; flex-wrap: wrap; gap: 10pt; align-items: stretch; margin: 12pt 0; }
  .swatch {
    flex: 0 0 calc(33.333% - 7pt);
    box-sizing: border-box;
    border-radius: 10pt;
    padding: 14pt 12pt 12pt;
    color: #ffffff;
    page-break-inside: avoid;
    box-shadow: 0 2px 4px rgba(0,0,0,0.05);
  }
  .swatch.is-light { color: #04252a; }
  .swatch-name { font-size: 11.5pt; font-weight: 800; margin: 0; }
  .swatch-hex {
    display: inline-block;
    margin: 4pt 0 6pt;
    padding: 2pt 8pt;
    border-radius: 999px;
    background: rgba(255,255,255,0.18);
    font-family: ui-monospace, Consolas, monospace;
    font-size: 9pt; font-weight: 700;
    letter-spacing: 0.5pt;
  }
  .swatch.is-light .swatch-hex { background: rgba(0,0,0,0.06); }
  .swatch-role { font-size: 9.5pt; opacity: 0.92; line-height: 1.5; margin: 0; }

  /* ── Direction-color chips (mirrors product palette) ────────── */
  .palette { display: flex; flex-wrap: wrap; gap: 8pt; align-items: stretch; margin: 10pt 0 14pt; }
  .palette-chip {
    flex: 0 0 calc(25% - 6pt);
    box-sizing: border-box;
    border-radius: 10pt; padding: 10pt 12pt;
    color: #ffffff; text-align: center;
    page-break-inside: avoid;
  }
  .palette-name { font-size: 11pt; font-weight: 800; }
  .palette-hex { font-size: 9pt; opacity: 0.85; font-family: ui-monospace, Consolas, monospace; }
  .palette-arrival   { background: #F08C3A; }
  .palette-departure { background: #5DADE2; }
  .palette-import    { background: #FABB33; color: #4a3500; }
  .palette-export    { background: #4FCC8A; color: #06381e; }

  /* ── Signal-level chips ──────────────────────────────────────── */
  .signals { display: flex; flex-wrap: wrap; gap: 8pt; margin: 10pt 0 14pt; }
  .signal {
    flex: 0 0 calc(25% - 6pt);
    box-sizing: border-box;
    border-radius: 10pt; padding: 10pt 12pt;
    text-align: center;
    color: #ffffff;
    page-break-inside: avoid;
  }
  .signal-name { font-size: 10.5pt; font-weight: 800; }
  .signal-hex { font-size: 9pt; opacity: 0.85; font-family: ui-monospace, Consolas, monospace; }
  .signal-severe   { background: #E84A41; }
  .signal-high     { background: #FABB33; color: #4a3500; }
  .signal-moderate { background: #0996D4; }
  .signal-low      { background: #4FBBBD; }

  /* ── Type specimens ──────────────────────────────────────────── */
  .type {
    background: #f7fbfb; border: 1px solid #c2dee1; border-radius: 10pt;
    padding: 12pt 14pt; margin: 10pt 0;
  }
  .type-meta {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 9pt; color: #5a7090; margin: 0 0 6pt;
    letter-spacing: 0.4pt;
  }
  .type-display { font-size: 24pt; font-weight: 700; color: #04252a; margin: 0; }
  .type-h2      { font-size: 17pt; font-weight: 700; color: #007C8A; margin: 0; }
  .type-h3      { font-size: 13pt; font-weight: 600; color: #045a66; margin: 0; }
  .type-body    { font-size: 11pt; color: #0d1b2a; margin: 0; line-height: 1.7; }
  .type-meta-l  { font-size: 9.5pt; color: #5a7090; margin: 0; letter-spacing: 0.3pt; }

  /* ── Component sample blocks ─────────────────────────────────── */
  .sample {
    background: linear-gradient(180deg, #04252a 0%, #082a31 100%);
    color: #f4f7fd;
    border-radius: 12pt;
    padding: 14pt 16pt; margin: 12pt 0;
    page-break-inside: avoid;
    box-shadow: 0 4px 12px rgba(0,0,0,0.18);
  }
  .sample-card {
    background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 10pt;
    padding: 9pt 11pt; margin-bottom: 8pt;
  }
  .sample-card:last-child { margin-bottom: 0; }
  .sample-key { font-size: 9pt; color: #9bb5cc; letter-spacing: 0.4pt; text-transform: uppercase; }
  .sample-val { font-size: 18pt; font-weight: 800; color: #4FBBBD; }
  .sample-pill {
    display: inline-block;
    margin-inline-start: 6pt;
    padding: 1pt 8pt;
    border-radius: 999px;
    background: rgba(79, 204, 138, 0.18);
    color: #4FCC8A;
    font-size: 9pt; font-weight: 700;
  }
  .sample-note {
    font-size: 9.5pt; color: #9bb5cc; margin-top: 8pt; font-style: italic;
  }

  /* ── Spacing scale ───────────────────────────────────────────── */
  .scale { display: flex; flex-wrap: wrap; gap: 14pt; align-items: flex-end; margin: 12pt 0; }
  .scale-step { text-align: center; }
  .scale-bar {
    background: #007C8A; border-radius: 3pt;
    margin: 0 auto 4pt;
    width: 18pt;
  }
  .scale-lbl {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 9pt; color: #5a7090;
  }
</style>

<div class="cover">

<img class="cover-logo" src="assets/zatca-logo.png" alt="Zakat, Tax and Customs Authority" />

# Rased · Brand Guidelines

<div class="sub">Color, theme and typography rules for the Ports Movement Information Platform</div>

</div>

<div class="meta">
<strong>Document:</strong> Visual identity guide for the Rased platform <br>
<strong>Version:</strong> 1.0 — April 2026
</div>

## 1. Origin and identity

Rased takes its visual cue from the Zakat, Tax and Customs Authority (ZATCA): teal as its depth and deep navy as its anchor. On top of these, it builds a dark theme that suits operations rooms and large situational displays, while still reading comfortably during the day on office monitors.

<div class="callout">
The short philosophy: a calm background, bright numbers in the foreground, and four distinct hues — each carrying a fixed meaning for one of the four traffic categories — so that a viewer recognises the direction at a glance, without having to read the labels.
</div>

---

## 2. Core colors

The base palette is five colors. Every surface and every text style is built on top of them.

<div class="swatches">

<div class="swatch" style="background: #007C8A;">
  <p class="swatch-name">ZATCA Teal</p>
  <span class="swatch-hex">#007C8A</span>
  <p class="swatch-role">The primary color. Used for headers, buttons, card borders and the filter bar.</p>
</div>

<div class="swatch" style="background: #04252a;">
  <p class="swatch-name">Deep Navy</p>
  <span class="swatch-hex">#04252a</span>
  <p class="swatch-role">Dark UI backgrounds, screen titles and the base canvas of side panels.</p>
</div>

<div class="swatch" style="background: #4FBBBD;">
  <p class="swatch-name">Mid-teal</p>
  <span class="swatch-hex">#4FBBBD</span>
  <p class="swatch-role">Highlights actual values, positive status indicators and focus rings on hover.</p>
</div>

<div class="swatch is-light" style="background: #f0f7f8;">
  <p class="swatch-name">Mist</p>
  <span class="swatch-hex">#f0f7f8</span>
  <p class="swatch-role">Card surfaces in the light theme, alert backgrounds and soft hover zones.</p>
</div>

<div class="swatch is-light" style="background: #f4f7fd;">
  <p class="swatch-name">Foreground</p>
  <span class="swatch-hex">#f4f7fd</span>
  <p class="swatch-role">Primary text color over dark backgrounds. A tone that softens pure white.</p>
</div>

<div class="swatch is-light" style="background: #ffffff; border: 1px solid #c2dee1;">
  <p class="swatch-name">Plate</p>
  <span class="swatch-hex">#ffffff</span>
  <p class="swatch-role">The glass-card surface in the light theme, with a touch of transparency that lets the background show.</p>
</div>

</div>

### Supporting text colors

| Usage | Color | Hex |
|---|---|---|
| Primary text on light | Deep navy | `#0d1b2a` |
| Secondary text on light | Slate-blue | `#5a7090` |
| Secondary text on dark | Misty light | `#9bb5cc` |
| Muted text | Faded light | `#7a90a8` |
| Soft dividers and borders | Light teal | `#c2dee1` |

---

## 3. The four-direction palette

Each traffic category has a dedicated color that stays fixed everywhere on the platform: on the map, in the charts, on cards and on tab indicators. The rule: inbound directions are warm; outbound directions are cool.

<div class="palette">
  <div class="palette-chip palette-arrival">
    <div class="palette-name">Arrivals</div>
    <div class="palette-hex">#F08C3A</div>
  </div>
  <div class="palette-chip palette-departure">
    <div class="palette-name">Departures</div>
    <div class="palette-hex">#5DADE2</div>
  </div>
  <div class="palette-chip palette-import">
    <div class="palette-name">Imports</div>
    <div class="palette-hex">#FABB33</div>
  </div>
  <div class="palette-chip palette-export">
    <div class="palette-name">Exports</div>
    <div class="palette-hex">#4FCC8A</div>
  </div>
</div>

| Direction | Color | Hex | Rationale |
|---|---|---|---|
| **Passenger arrivals** | Warm orange | `#F08C3A` | Inbound traffic → warm tone |
| **Passenger departures** | Cool sky blue | `#5DADE2` | Outbound traffic → cool tone |
| **Cargo imports** | Warm honey | `#FABB33` | Inbound (cargo) → warm |
| **Cargo exports** | Cool mint | `#4FCC8A` | Outbound (cargo) → cool |

---

## 4. Status and signal colors

Used for congestion classification, "forecast accuracy" cards and alert borders.

<div class="signals">
  <div class="signal signal-severe">
    <div class="signal-name">Severe</div>
    <div class="signal-hex">#E84A41</div>
  </div>
  <div class="signal signal-high">
    <div class="signal-name">High</div>
    <div class="signal-hex">#FABB33</div>
  </div>
  <div class="signal signal-moderate">
    <div class="signal-name">Moderate</div>
    <div class="signal-hex">#0996D4</div>
  </div>
  <div class="signal signal-low">
    <div class="signal-name">Low</div>
    <div class="signal-hex">#4FBBBD</div>
  </div>
</div>

For "forecast accuracy", the gradient is applied smoothly:
- **Accuracy ≥ 95%** dark green `#1f9d6b`
- **85% – 94%** green `#4FCC8A`
- **70% – 84%** honey `#E4A93C`
- **55% – 69%** orange `#E58236`
- **Below 55%** red `#E84A41`

<div class="callout">
Never mix direction colors with status colors. Red, for example, is reserved for "Severe" and is not used for imports or exports, even if a third chart calls for a different hue.
</div>

---

## 5. Dark and light themes

### Dark theme (default)

A deep navy background that fades into a soft blue-teal, carrying semi-transparent cards with glassy borders.

```css
background:
  radial-gradient(1200px 700px at 60% -10%, rgba(0, 124, 138, 0.18), transparent 60%),
  radial-gradient(900px 600px at 10% 110%, rgba(0, 124, 138, 0.14), transparent 60%),
  linear-gradient(180deg, #04252a 0%, #06303a 100%);
```

### Light theme

A white background with hints of pale teal. Cards sit on a white surface at 65–78% opacity over the background.

```css
background: linear-gradient(180deg, #ffffff 0%, #f0f6fc 100%);
```

In both themes, cards keep the same opacity ratios (4–7% over dark, 55–70% over light), so the structure does not break when the user toggles between the two.

---

## 6. Typography

Two primary typefaces: **IBM Plex Sans Arabic** for Arabic copy, and **Inter** for Latin copy. They are loaded from Google Fonts during the build, and exposed through a pair of CSS variables:

```css
--font-plex: var(--font-plex-ar), var(--font-inter), "Segoe UI", system-ui, sans-serif;
```

### Type scale

<div class="type">
  <p class="type-meta">Screen title · 28pt / 700</p>
  <p class="type-display">Rased · Ports Movement Information</p>
</div>

<div class="type">
  <p class="type-meta">Section heading · 17pt / 700 · #007C8A</p>
  <p class="type-h2">Current System Architecture</p>
</div>

<div class="type">
  <p class="type-meta">Sub-heading · 13pt / 600 · #045a66</p>
  <p class="type-h3">Data Processing</p>
</div>

<div class="type">
  <p class="type-meta">Body copy · 11pt / 400 · #0d1b2a</p>
  <p class="type-body">Body text is set at this size over light backgrounds, with a comfortable line-height that supports continuous reading without fatigue.</p>
</div>

<div class="type">
  <p class="type-meta">Meta label · 9.5pt / 500 · #5a7090</p>
  <p class="type-meta-l">Peak: 2:00 PM · Port: Al Khafji</p>
</div>

### Fixed rules

- Numerals always render with `font-feature-settings: "tnum" 1`, so digit columns align.
- Headings get heavier (700–800), not larger, to avoid crowding on screen.
- Text on dark backgrounds rarely exceeds 700 weight, except for the most prominent figures.
- Line-height is `1.65–1.75` for Arabic copy and `1.55–1.65` for the matching Latin copy.

---

## 7. Sample components

### Metric card on a dark theme

<div class="sample">

<div class="sample-card">
<div class="sample-key">Forecast for today</div>
<div class="sample-val">5,717<span class="sample-pill">92.4% accuracy</span></div>
</div>

<div class="sample-card">
<div class="sample-key">Actual so far</div>
<div class="sample-val" style="color:#4FBBBD;">5,302</div>
</div>

<p class="sample-note">The example above is the canonical rhythm for number cards in the day-detail panel.</p>

</div>

### Card rules

- Corner radius `10–12pt` for the card, `8pt` for elements inside it.
- Background `rgba(255,255,255,0.04)` over dark, or `rgba(255,255,255,0.55–0.78)` over light.
- Soft border `1px solid rgba(255,255,255,0.08)` over dark.
- Numbers in `#4FBBBD` for actual values; the direction color for forecast values.
- "Accuracy" cards are tinted by accuracy level, not by direction (see section 4).

---

## 8. Sizing and spacing

The spacing system is built on 4-point units, and most measurements stick to even numbers so everything aligns on a single grid.

<div class="scale">
  <div class="scale-step"><div class="scale-bar" style="height: 4pt;"></div><div class="scale-lbl">4pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 8pt;"></div><div class="scale-lbl">8pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 12pt;"></div><div class="scale-lbl">12pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 16pt;"></div><div class="scale-lbl">16pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 24pt;"></div><div class="scale-lbl">24pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 32pt;"></div><div class="scale-lbl">32pt</div></div>
</div>

- Gap between cards: **10pt**.
- Inside a card: **10pt 12pt** vertical/horizontal.
- Spacing between a number and its label: **3–4pt**.
- Card corners: **8–12pt** depending on size.

---

## 9. Logo and presence

The ZATCA logo appears at the head of every report and dashboard, and is kept in two versions:
- **Primary version** for white or light backgrounds.
- **Dark-background version**, used in the headers of dark UIs, where the logo sits cleanly without a white container.

| Placement | Approved version |
|---|---|
| Report covers | Primary (`zatca-logo.png`) |
| Admin dashboard header (dark) | Dark-background version (`zatca-logo-dark.png`) |
| Email and presentation decks | Primary on white |

**Minimum size:** 24px tall in the UI, and 150px tall in print.

<div class="callout">
The logo is never recolored, never re-proportioned, and never wrapped in a colored frame. Every report opens with the logo in its standard placement, and it is never paired with another title on the same line.
</div>

---

## 10. Voice and editorial

- **In Arabic:** plain Modern Standard Arabic, with diacritics where they remove ambiguity. Numbers in Arabic-Indic digits (٠–٩) for prose, and Arabic-Western digits (0–9) for code and HTTP examples.
- **In English:** Inter for all copy. 400 weight for body, 700 for headings, Title Case for top-level sections, Sentence case for sub-headings.
- No emoji and no bright icons inside body copy.
- Large numbers and rates are abbreviated as `5.7K` / `60K` (English) or `٥٫٧ ألف` (Arabic). The Arabic decimal separator `٫` is preserved on the Arabic UI.

---

## 11. What to avoid

- Harsh, neon gradients or multi-colored backgrounds.
- Deep colored shadows; only a soft navy-grey shadow is used.
- Decorative cursive type or freehand lettering inside the UI.
- Using a direction color for a button that lives outside that context (e.g. arrival orange on a "Save" button).
- Hiding text behind a translucent image at a contrast ratio below 4.5:1.

---

<div class="callout">
This document is the reference for design and engineering on Rased. Any expansion across new screens or surfaces follows the same systems described here, so the experience stays uniform across every user touchpoint.
</div>

<hr />

<div style="text-align:center; font-size:9.5pt; color:#5a7090; margin-top:20pt;">
Restricted · Rased · 2026
</div>
