<style>
  @page { size: A4; margin: 22mm 18mm; }
  body, html {
    font-family: "IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif;
    direction: rtl; text-align: right;
    color: #0d1b2a; line-height: 1.75;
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
    border-right: 4px solid #007C8A; padding-right: 10pt;
  }
  h3 { font-size: 13pt; margin: 14pt 0 4pt; color: #045a66; }
  p, li { font-size: 11pt; }
  ul, ol { padding-right: 22pt; }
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
    border-right: 4px solid #007C8A;
    padding: 10pt 14pt; margin: 10pt 0;
    border-radius: 4pt; font-size: 11pt;
  }

  table {
    width: 100%; border-collapse: collapse; margin: 8pt 0 12pt;
    font-size: 10.5pt;
  }
  th, td {
    border: 1px solid #c2dee1; padding: 6pt 9pt; text-align: right;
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

<img class="cover-logo" src="assets/zatca-logo.png" alt="هيئة الزكاة والضريبة والجمارك" />

# راصد · دليل الهوية البصرية

<div class="sub">قواعد الألوان والثيم والطباعة لمنصّة معلومات حركة المنافذ</div>

</div>

<div class="meta">
<strong>الوثيقة:</strong> دليل الهوية البصرية لمنصّة «راصد» <br>
<strong>الإصدار:</strong> 1.0 - أبريل 2026
</div>

## ١. الأصل والهويّة

ينطلق ثوب «راصد» من هويّة هيئة الزكاة والضريبة والجمارك، فيستعير منها لون الفيروز عمقاً ولون الكحليّ ركيزة، ثم يَبني فوقهما ثيماً داكناً ينسجم مع قاعات الرصد والشاشات الكبيرة، ويحمل في الوقت نفسه قراءةً مريحة في النهار على شاشات المكاتب.

<div class="callout">
الفلسفة المختصرة: لونٌ هادئٌ في الخلفيّة، أرقامٌ ساطعةٌ في المقدّمة، وأربعةُ ألوانٍ مميَّزةٌ تَحمل دلالةً ثابتة لكلّ صنفٍ من أصناف الحركة الأربعة، فلا يحتاج الناظر إلى قراءة العناوين ليعرف عن أيّ اتجاهٍ يدور الكلام.
</div>

---

## ٢. الألوان الأساسيّة

تتكوّن قاعدة الألوان من خمسة ألوانٍ تُبنى عليها كلّ السطوح والنصوص.

<div class="swatches">

<div class="swatch" style="background: #007C8A;">
  <p class="swatch-name">الفيروز · ZATCA Teal</p>
  <span class="swatch-hex">#007C8A</span>
  <p class="swatch-role">اللون الأساس. يُستعمل في الترويسات والأزرار وحدود البطاقات وشريط الفلاتر.</p>
</div>

<div class="swatch" style="background: #04252a;">
  <p class="swatch-name">الكحليّ العميق · Deep Navy</p>
  <span class="swatch-hex">#04252a</span>
  <p class="swatch-role">خلفيّات الواجهة الداكنة، عناوين الشاشات، والخلفيّة الأساس للوحات الجانبيّة.</p>
</div>

<div class="swatch" style="background: #4FBBBD;">
  <p class="swatch-name">الفيروز الفاتح · Mid-teal</p>
  <span class="swatch-hex">#4FBBBD</span>
  <p class="swatch-role">يُسلَّط على الأرقام الفعليّة (Actual)، ومؤشّرات الحالة الإيجابيّة، وحدود التركيز عند التمرير.</p>
</div>

<div class="swatch is-light" style="background: #f0f7f8;">
  <p class="swatch-name">الفيروز الباهت · Mist</p>
  <span class="swatch-hex">#f0f7f8</span>
  <p class="swatch-role">سطوحُ بطاقاتٍ في الثيم الفاتح، وخلفيّات تنبيهات، وأنطقة Hover خفيفة.</p>
</div>

<div class="swatch is-light" style="background: #f4f7fd;">
  <p class="swatch-name">نصّ على داكن · Foreground</p>
  <span class="swatch-hex">#f4f7fd</span>
  <p class="swatch-role">لون النصّ الأساس فوق الخلفيّات الداكنة. درجةٌ تَكسر حدّة الأبيض الصافي.</p>
</div>

<div class="swatch is-light" style="background: #ffffff; border: 1px solid #c2dee1;">
  <p class="swatch-name">الأبيض الإطاريّ · Plate</p>
  <span class="swatch-hex">#ffffff</span>
  <p class="swatch-role">سطح البطاقات الزجاجيّة في الثيم الفاتح، مع شفافيّةٍ خفيفةٍ تُظهر الخلفيّة.</p>
</div>

</div>

### الألوان النصّيّة المساندة

| الاستعمال | اللون | الكود |
|---|---|---|
| نصّ أساسيّ على فاتح | كحليّ عميق | `#0d1b2a` |
| نصّ ثانويّ على فاتح | رماديٌّ مزرق | `#5a7090` |
| نصّ ثانويّ على داكن | فاتحٌ ضبابيّ | `#9bb5cc` |
| نصٌّ أكثر باهتاً | فاتحٌ خافت | `#7a90a8` |
| فواصل وحدود ناعمة | فيروزٌ خفيف | `#c2dee1` |

---

## ٣. لوحة الاتجاهات الأربعة

لكلّ صنفٍ من أصناف الحركة لونه الخاصّ، يُحفظ ثابتاً في كلّ موضعٍ من المنصّة: على الخريطة، وفي الرسوم البيانيّة، وعلى البطاقات، وعلى أعمدة التبويبات. القاعدة: الاتجاهات الواردة دافئة، والمغادرة باردةٌ مقابلها.

<div class="palette">
  <div class="palette-chip palette-arrival">
    <div class="palette-name">قدوم</div>
    <div class="palette-hex">#F08C3A</div>
  </div>
  <div class="palette-chip palette-departure">
    <div class="palette-name">مغادرة</div>
    <div class="palette-hex">#5DADE2</div>
  </div>
  <div class="palette-chip palette-import">
    <div class="palette-name">استيراد</div>
    <div class="palette-hex">#FABB33</div>
  </div>
  <div class="palette-chip palette-export">
    <div class="palette-name">تصدير</div>
    <div class="palette-hex">#4FCC8A</div>
  </div>
</div>

| الاتجاه | اللون | الكود | المنطق |
|---|---|---|---|
| **قدوم المسافرين** | برتقاليّ دافئ | `#F08C3A` | حركةٌ واردة → نغمةٌ دافئة |
| **مغادرة المسافرين** | سماويّ بارد | `#5DADE2` | حركةٌ خارجة → نغمةٌ باردة |
| **استيراد الشحن** | عسليّ دافئ | `#FABB33` | حركةٌ واردة (شحن) → دافئ |
| **تصدير الشحن** | نعناعيّ بارد | `#4FCC8A` | حركةٌ خارجة (شحن) → بارد |

---

## ٤. ألوان الحالة والإشارات

تُستعمَل في تصنيف الازدحام، وفي تلوين بطاقات «دقّة التنبؤ»، وفي حدود التنبيهات.

<div class="signals">
  <div class="signal signal-severe">
    <div class="signal-name">شديد · Severe</div>
    <div class="signal-hex">#E84A41</div>
  </div>
  <div class="signal signal-high">
    <div class="signal-name">عالٍ · High</div>
    <div class="signal-hex">#FABB33</div>
  </div>
  <div class="signal signal-moderate">
    <div class="signal-name">متوسط · Moderate</div>
    <div class="signal-hex">#0996D4</div>
  </div>
  <div class="signal signal-low">
    <div class="signal-name">منخفض · Low</div>
    <div class="signal-hex">#4FBBBD</div>
  </div>
</div>

في «دقّة التنبؤ» يُتدرَّج التلوين تدريجاً سلساً:
- **دقّة ≥ 95%** أخضر داكن `#1f9d6b`
- **85% – 94%** أخضر `#4FCC8A`
- **70% – 84%** عسليّ `#E4A93C`
- **55% – 69%** برتقاليّ `#E58236`
- **أقلّ من 55%** أحمر `#E84A41`

<div class="callout">
لا تَخلِط ألوان الاتجاهات بألوان الحالة. مثلاً، الأحمر مخصّصٌ لـ«شديد» ولا يُستعمَل للاستيراد ولا للتصدير، حتّى لو طُلب لونٌ مغايرٌ في رسمٍ ثالث.
</div>

---

## ٥. الثيم الداكن والفاتح

### الثيم الداكن (الافتراضيّ)

خلفيّةٌ كحليّةٌ عميقة تَنزلق إلى أزرقَ مخضرّ خفيف، تَحمل بطاقاتٍ شِبه شفّافة بحدودٍ زجاجيّة.

```css
background:
  radial-gradient(1200px 700px at 60% -10%, rgba(0, 124, 138, 0.18), transparent 60%),
  radial-gradient(900px 600px at 10% 110%, rgba(0, 124, 138, 0.14), transparent 60%),
  linear-gradient(180deg, #04252a 0%, #06303a 100%);
```

### الثيم الفاتح

خلفيّةٌ بيضاء مع لمساتِ فيروزٍ باهت. تَستعمل البطاقات سطحاً أبيضَ بشفافيّة 65–78% فوق الخلفيّة.

```css
background: linear-gradient(180deg, #ffffff 0%, #f0f6fc 100%);
```

في كلا الثيمَين تَحفظ البطاقات نِسَب الشفافيّة نفسها (4–7% فوق الداكن، 55–70% فوق الفاتح)، فلا تَختلّ البنية حين يُبدِّل المستخدم بين الواجهتين.

---

## ٦. الطباعة

الخطّان الأساسيّان: **IBM Plex Sans Arabic** للنصّ العربيّ، و**Inter** للنصّ اللاتينيّ. يُحمَّلان من Google Fonts ضمن مسار البناء، ويُغلَّفان في متغيّرَي CSS:

```css
--font-plex: var(--font-plex-ar), var(--font-inter), "Segoe UI", system-ui, sans-serif;
```

### المقاسات

<div class="type">
  <p class="type-meta">عنوان الشاشة · 28pt / 700</p>
  <p class="type-display">راصد · معلومات حركة المنافذ</p>
</div>

<div class="type">
  <p class="type-meta">رأس قسم · 17pt / 700 · #007C8A</p>
  <p class="type-h2">بنية النظام الحاليّة</p>
</div>

<div class="type">
  <p class="type-meta">رأس فرعيّ · 13pt / 600 · #045a66</p>
  <p class="type-h3">معالجة البيانات</p>
</div>

<div class="type">
  <p class="type-meta">نصّ المتن · 11pt / 400 · #0d1b2a</p>
  <p class="type-body">يُكتب نصّ المتن بهذا المقاس فوق الخلفيّات الفاتحة، وبارتفاعٍ سطريٍّ مريحٍ يُتيح القراءة المتواصلة دون إجهاد.</p>
</div>

<div class="type">
  <p class="type-meta">تسميات Meta · 9.5pt / 500 · #5a7090</p>
  <p class="type-meta-l">الذروة: 2:00 م · المنفذ: الخفجي</p>
</div>

### قواعد ثابتة

- الأرقام دائماً تُعرض بـ `font-feature-settings: "tnum" 1` ليتساوى عرض الخانات.
- العناوين تَزيد سُمكاً (700–800) بدلاً من تكبير الحجم لتجنّب الازدحام على الشاشة.
- النصّ على الخلفيّات الداكنة لا يَتجاوز سُمك 700 إلّا في الأرقام البارزة جدّاً.
- المسافة بين الأسطر `1.65–1.75` للنصّ العربيّ، و`1.55–1.65` للاتينيّ المقابِل.

---

## ٧. مكوّنات نموذجيّة

### بطاقة قياس على ثيمٍ داكن

<div class="sample">

<div class="sample-card">
<div class="sample-key">المتوقّع لليوم</div>
<div class="sample-val">5,717<span class="sample-pill">دقّة 92.4%</span></div>
</div>

<div class="sample-card">
<div class="sample-key">الفعلي حتى الآن</div>
<div class="sample-val" style="color:#4FBBBD;">5,302</div>
</div>

<p class="sample-note">المثال أعلاه هو الإيقاع المعتمَد لبطاقات الأرقام في لوحة تفاصيل اليوم.</p>

</div>

### قواعد البطاقة

- زاوية انحناء `10–12pt` للبطاقة، و`8pt` للعناصر داخلها.
- خلفيّة `rgba(255,255,255,0.04)` فوق الداكن، أو `rgba(255,255,255,0.55–0.78)` فوق الفاتح.
- حدّ ناعم `1px solid rgba(255,255,255,0.08)` فوق الداكن.
- الأرقام بلون `#4FBBBD` للقيم الفعليّة، ولون الاتجاه للقيم المتوقّعة.
- بطاقاتُ «الدقّة» مُلوَّنةٌ بمستوى الدقّة لا بلون الاتجاه (مرجعها قسم ٤).

---

## ٨. مقاسات وفواصل

نظامُ الفواصل مَبنيٌّ على وحداتٍ من ٤ نقاط، وتَجري معظم القياسات على الأعداد الزوجيّة لتسهيل المحاذاة على شبكةٍ واحدة.

<div class="scale">
  <div class="scale-step"><div class="scale-bar" style="height: 4pt;"></div><div class="scale-lbl">4pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 8pt;"></div><div class="scale-lbl">8pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 12pt;"></div><div class="scale-lbl">12pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 16pt;"></div><div class="scale-lbl">16pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 24pt;"></div><div class="scale-lbl">24pt</div></div>
  <div class="scale-step"><div class="scale-bar" style="height: 32pt;"></div><div class="scale-lbl">32pt</div></div>
</div>

- المسافة بين البطاقة والبطاقة: **10pt**.
- داخل البطاقة: **10pt 12pt** أعلى/جانبيّ.
- ارتفاع الأسطر بين الأرقام والتسمية: **3–4pt**.
- زاويا البطاقات: **8–12pt** حسب حجمها.

---

## ٩. الشعار وحضوره

يَظهر شعار هيئة الزكاة والضريبة والجمارك في رأس كلّ تقريرٍ ولوحة، ويُحفَظ بنسختين:
- **النسخة الأساسيّة** على خلفيّةٍ بيضاء أو فاتحة.
- **نسخة الخلفيّة الداكنة** المخصّصة لرؤوس الواجهات الكحليّة، وفيها الشعار يَظهر بلونٍ مكشوفٍ من غير صندوقٍ أبيض.

| الموضع | النسخة المعتمدة |
|---|---|
| غلاف التقارير | الأساسيّة (`zatca-logo.png`) |
| رأس لوحة الإدارة (داكنة) | نسخة الخلفيّة الداكنة (`zatca-logo-dark.png`) |
| الإيميلات والعروض | الأساسيّة على بيضاء |

**حدّ أدنى للحجم:** ٢٤ بكسل ارتفاعاً للشعار في الواجهة، و١٥٠ بكسل ارتفاعاً في المطبوعات.

<div class="callout">
لا يُعاد تلوين الشعار، ولا يُغيَّر تناسبه، ولا يُحاط بحدود مَلوّنة. كلّ تقريرٍ يبدأ بالشعار في موضعه المعتاد، ولا يَختلط بعنوانٍ آخر في السطر نفسه.
</div>

---

## ١٠. اللهجة والتحرير

- **بالعربيّة:** الفصحى الميسَّرة، مع تشكيلٍ عند الحاجة لرفع اللبس. تُكتب الأرقام بالعربيّة الهنديّة (٠–٩) في النصّ، وبالعربيّة الغربيّة (0–9) في الكود وأمثلة الـHTTP.
- **بالإنجليزيّة:** Inter لكلّ النصوص، حروف رفيعة 400 للنصّ، 700 للعناوين، Title Case للأقسام الكبرى وSentence case للعناوين الفرعيّة.
- لا تُستعمل الإيموجي ولا الأيقونات الزاهية داخل النصّ المتنيّ.
- الأسعار والأرقام الكبيرة تُختصر بالنّمَط `5.7K`/`60K`/`٥٫٧ ألف` حسب اللغة، وتَحفظ المنصّة الفاصلة العربيّة `٫` للأعداد العشريّة في الواجهة العربيّة.

---

## ١١. عناصر يُتجنّب استعمالها

- التدرّجات اللونيّة الحادّة (Neon) أو خلفيّات متعدّدة الألوان.
- الظلال العميقة المُلوّنة؛ يُستعمَل ظلٌّ خفيف رماديٌّ كحليّ لا أزيد.
- الخطوط المنحنية الزخرفيّة، أو الخطوط الحرّة في النصّ.
- استعمال لون الاتجاه لتلوين زرٍّ خارج سياقه (مثلاً برتقاليّ القدوم لزر «حفظ»).
- إخفاء النصّ خلف صورة شفّافة بنسبة قراءةٍ أقلّ من 4.5:1.

---

<div class="callout">
هذا الدليل مرجعٌ للتطوير والتصميم على «راصد». أيّ توسيعٍ في الواجهات أو الشاشات يَتبع نفس الأنظمة المذكورة لتَبقى التجربة موحَّدةً عبر كلّ نقطة احتكاكٍ بالمستخدم.
</div>

<hr />

<div style="text-align:center; font-size:9.5pt; color:#5a7090; margin-top:20pt;">
مقيد · راصد · ٢٠٢٦
</div>
