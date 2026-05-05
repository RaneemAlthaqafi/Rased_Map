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
  .cover .eyebrow {
    font-size: 10pt; color: #5a7090; letter-spacing: 4pt;
    text-transform: uppercase;
  }
  .cover h1 { border: 0; font-size: 34pt; margin: 6pt 0; }
  .cover .sub { font-size: 12pt; color: #334868; }
  .meta {
    background: #f0f7f8;
    border: 1px solid #c2dee1;
    border-radius: 8px;
    padding: 10pt 14pt;
    margin: 14pt 0;
    font-size: 10.5pt;
    color: #04252a;
  }
  .meta strong { color: #007C8A; }
  table {
    width: 100%; border-collapse: collapse; margin: 8pt 0 12pt;
    font-size: 10.5pt;
  }
  th, td {
    border: 1px solid #c2dee1; padding: 6pt 9pt; text-align: right;
  }
  th { background: #007C8A; color: #ffffff; font-weight: 600; }
  tr:nth-child(even) td { background: #f7fbfb; }
  .pill {
    display: inline-block; background: #007C8A; color: #fff;
    padding: 2pt 9pt; border-radius: 12pt; font-size: 9.5pt;
    margin-left: 4pt;
  }
  .callout {
    background: #f0f7f8;
    border-right: 4px solid #007C8A;
    padding: 10pt 14pt; margin: 10pt 0;
    border-radius: 4pt;
    font-size: 11pt;
  }
  figure {
    display: block;
    margin: 10pt auto;
    text-align: center;
    page-break-inside: avoid;
    max-width: 100%;
  }
  figure img {
    display: block;
    max-width: 90%;
    max-height: 380pt;
    width: auto; height: auto;
    margin: 0 auto;
    border: 1px solid #c2dee1;
    border-radius: 6pt;
    box-shadow: 0 2px 6px rgba(0,0,0,0.06);
    object-fit: contain;
  }
  figcaption {
    font-size: 9pt; color: #5a7090; margin-top: 4pt; font-style: italic;
  }
  hr { border: 0; border-top: 1px solid #c2dee1; margin: 18pt 0; }
  code {
    background: #f0f7f8; padding: 1pt 5pt; border-radius: 3pt;
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
    font-size: 9.5pt; color: #045a66;
  }
  pre {
    background: #04252a;
    color: #d8eef0;
    border-radius: 8pt;
    padding: 12pt 14pt;
    margin: 10pt 0 14pt;
    overflow-x: auto;
    direction: ltr; text-align: left;
    line-height: 1.5;
    box-shadow: 0 2px 6px rgba(0,0,0,0.06);
    page-break-inside: avoid;
  }
  pre code {
    background: transparent;
    padding: 0;
    color: inherit;
    font-size: 9.5pt;
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
    white-space: pre;
    direction: ltr;
  }
  .tag-warm { color: #F08C3A; font-weight: 700; }
  .tag-cool { color: #5DADE2; font-weight: 700; }
  .tag-gold { color: #d39812; font-weight: 700; }
  .tag-mint { color: #31a76a; font-weight: 700; }

  /* ── Journey step cards ─────────────────────────────────────────── */
  .journey { display: flex; flex-direction: column; gap: 0; margin: 14pt 0; }
  .journey-step {
    display: flex; gap: 12pt; align-items: stretch;
    padding: 11pt 13pt;
    background: #f7fbfb;
    border: 1px solid #c2dee1;
    border-radius: 8pt;
    page-break-inside: avoid;
  }
  .journey-step.is-primary {
    background: linear-gradient(180deg, #007C8A 0%, #045a66 100%);
    border-color: #007C8A;
  }
  .journey-step.is-primary .journey-title { color: #ffffff; }
  .journey-step.is-primary .journey-desc { color: #d8eef0; }
  .journey-step.is-admin {
    background: #04252a;
    border-color: #04252a;
  }
  .journey-step.is-admin .journey-title { color: #ffffff; }
  .journey-step.is-admin .journey-desc { color: #b0c8cc; }
  .journey-num {
    width: 30pt; height: 30pt;
    border-radius: 50%;
    background: #ffffff;
    color: #007C8A;
    font-weight: 800; font-size: 13pt;
    display: flex; align-items: center; justify-content: center;
    border: 2px solid #007C8A;
    flex-shrink: 0;
  }
  .journey-step.is-primary .journey-num,
  .journey-step.is-admin .journey-num {
    background: #ffffff; color: #007C8A; border-color: #ffffff;
  }
  .journey-icon {
    width: 36pt; height: 36pt;
    border-radius: 8pt;
    background: rgba(0,124,138,0.08);
    color: #007C8A;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
  }
  .journey-step.is-primary .journey-icon,
  .journey-step.is-admin .journey-icon {
    background: rgba(255,255,255,0.14); color: #ffffff;
  }
  .journey-body { flex: 1; min-width: 0; }
  .journey-title { font-size: 11.5pt; font-weight: 700; color: #04252a; margin: 0 0 3pt; }
  .journey-desc { font-size: 10.5pt; color: #334868; line-height: 1.55; margin: 0; }
  .journey-connector {
    align-self: center;
    width: 2px; height: 14pt;
    background: #c2dee1;
    margin: 0 auto;
  }
  .journey-branches {
    display: flex; flex-wrap: wrap; gap: 10pt;
    align-items: stretch;
    margin: 0;
  }
  .journey-branch {
    flex: 0 0 calc(50% - 5pt);
    box-sizing: border-box;
    background: #ffffff;
    border: 1px solid #c2dee1;
    border-radius: 8pt;
    padding: 9pt 11pt;
    page-break-inside: avoid;
  }
  .journey-branch-title {
    font-size: 10.5pt; font-weight: 700; color: #04252a;
    display: flex; align-items: center; gap: 6pt;
    margin: 0 0 3pt;
  }
  .journey-branch-title::before {
    content: ""; display: inline-block;
    width: 8pt; height: 8pt; border-radius: 50%;
    background: #007C8A;
  }
  .journey-branch-desc { font-size: 10pt; color: #5a7090; line-height: 1.5; margin: 0; }

  /* ── Architecture diagram (HTML version) ────────────────────────── */
  .arch {
    margin: 10pt auto;
    max-width: 380pt;
    background: #f7fbfb;
    border: 1px solid #c2dee1;
    border-radius: 10pt;
    padding: 10pt 12pt;
    page-break-inside: avoid;
  }
  .arch-tier {
    background: #ffffff;
    border: 1.5px solid #007C8A;
    border-radius: 8pt;
    padding: 7pt 10pt;
    text-align: center;
    page-break-inside: avoid;
  }
  .arch-tier.is-primary {
    background: linear-gradient(180deg, #007C8A 0%, #045a66 100%);
    color: #ffffff;
    border-color: #007C8A;
  }
  .arch-tier.is-storage {
    background: #f0f7f8;
    border-style: dashed;
  }
  .arch-tier-title { font-weight: 700; font-size: 10.5pt; margin: 0 0 2pt; color: inherit; }
  .arch-tier-meta { font-size: 8.5pt; color: #5a7090; margin: 0; line-height: 1.45; }
  .arch-tier.is-primary .arch-tier-meta { color: #d8eef0; }
  .arch-port {
    display: inline-block;
    background: #ffffff; color: #007C8A;
    padding: 1pt 7pt; border-radius: 999px;
    font-size: 8pt; font-weight: 700;
    margin-top: 4pt;
    font-family: ui-monospace, Consolas, monospace;
  }
  .arch-arrow {
    text-align: center;
    margin: 3pt 0 0;
    color: #007C8A;
    font-size: 10pt;
    line-height: 1;
  }
  .arch-arrow-label {
    font-size: 8pt; color: #5a7090;
    margin: 0 0 3pt;
    text-align: center;
    font-style: italic;
  }
  .arch-host {
    background: rgba(0,124,138,0.04);
    border: 1.5px dashed #007C8A;
    border-radius: 10pt;
    padding: 10pt 12pt;
    margin: 0;
  }
  .arch-host-label {
    font-size: 9.5pt; font-weight: 700; color: #007C8A;
    margin: 0 0 8pt;
    text-align: center;
    letter-spacing: 0.5pt;
  }
  .arch-note {
    text-align: center;
    margin: 10pt 0 0;
    font-size: 9.5pt;
    color: #5a7090;
    font-style: italic;
  }

  /* ── Component cards grid ───────────────────────────────────────── */
  .cards { display: flex; flex-wrap: wrap; gap: 10pt; align-items: stretch; margin: 12pt 0; }
  .card {
    flex: 0 0 calc(50% - 5pt);
    box-sizing: border-box;
    background: #ffffff; border: 1px solid #c2dee1; border-radius: 8pt;
    padding: 11pt 13pt; page-break-inside: avoid;
  }
  .card-head { display: flex; align-items: center; gap: 8pt; margin-bottom: 4pt; }
  .card-icon {
    width: 28pt; height: 28pt; border-radius: 7pt;
    background: rgba(0,124,138,0.08); color: #007C8A;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
  }
  .card-title { font-weight: 700; color: #04252a; font-size: 11.5pt; margin: 0; }
  .card-pill {
    display: inline-block; background: #007C8A; color: #fff;
    font-size: 9pt; padding: 1pt 8pt; border-radius: 999px;
    margin-inline-end: 5pt;
  }
  .card-desc { font-size: 10.5pt; color: #334868; line-height: 1.55; margin: 4pt 0 0; }

  /* ── Direction colour palette chips ─────────────────────────────── */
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

  /* ── File types grid ────────────────────────────────────────────── */
  .files { display: flex; flex-wrap: wrap; gap: 10pt; align-items: stretch; margin: 12pt 0; }
  .file-card {
    flex: 0 0 calc(50% - 5pt);
    box-sizing: border-box;
    background: #f7fbfb; border: 1px dashed #007C8A; border-radius: 8pt;
    padding: 10pt 12pt; page-break-inside: avoid;
  }
  .file-name {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 10pt; font-weight: 700; color: #007C8A;
    margin: 0 0 3pt;
  }
  .file-desc { font-size: 10.5pt; color: #334868; line-height: 1.55; margin: 0; }

  /* ── Cover logo ─────────────────────────────────────────────────── */
  .cover-logo {
    display: block;
    max-width: 220pt;
    height: auto;
    margin: 0 auto 14pt;
  }
</style>

<div class="cover">

<img class="cover-logo" src="assets/zatca-logo.png" alt="هيئة الزكاة والضريبة والجمارك" />

# راصد · لوحة معلومات حركة المنافذ

<div class="sub">منصّة لرصد حركة المنافذ البرّية وعرض بياناتها الفعلية والمتوقعة</div>

</div>

<div class="meta">
<strong>الوثيقة:</strong> توثيق موجز للنسخة المحدّثة من «راصد» <br>
<strong>الإصدار:</strong> 1.0 - أبريل 2026
</div>

## ١. نظرة عامَّة

«راصد» منصَّة ويب تعمل على المتصفح، تُعنى برصد الحركة في المنافذ البرّية للمملكة العربية السعودية. ينتفع بها فريق التشغيل في:

- متابعة الحركة الفعليّة والمتوقّعة، يوماً بيوم وساعةً بساعة، لكلّ منفذ ولكلّ صنفٍ من أصناف الحركة الأربعة: القدوم والمغادرة والاستيراد والتصدير.
- قراءة حالة الازدحام على الخريطة، وتمييز المنافذ التي تستوجب الانتباه.
- استعراض الأنماط عبر مدى زمنيّ يختاره المستخدم: يومٍ أو أسبوعٍ أو شهر، أو نطاقٍ مخصّص.
- ربط ساعات الذروة بالأحداث المحيطة، من أعيادٍ وفعالياتٍ ومواسم، فيتّضح للناظر أنّ وراء كلّ ارتفاعٍ سببًا معلومًا.

تتألَّف البنية من واجهة ويب مبنيّة على Next.js وخدمة API على FastAPI، مُجمّعتين في حاويتي Docker تعملان من جهازٍ مضيفٍ واحد، ويصل إليهما بقيّة الفريق عبر الشبكة الداخليّة.

<figure>
  <img src="screenshots/01-overview-dark.png" alt="نظرة عامّة على لوحة راصد" />
  <figcaption>الشكل 1 — الواجهة الرئيسية: خريطة المنافذ، شريط KPIs، فلاتر الفترة والتاريخ</figcaption>
</figure>

### الأقسام الرئيسية

| القسم | الدور |
|---|---|
| **الخريطة** | تُجلي حال المنافذ التسعة، فيظهر فيها الازدحام بكثافته، وتنبض حركتها بنقاطٍ دقيقة |
| **شريط الإحصاءات العلويّ** | يُجمل في موضعٍ واحد: متوسّط الحركة بالساعة، وعدد المسافرين والشحن المتوقّع لليوم، وعدد المنافذ المزدحمة |
| **الفلاتر** | اختيار المدى الزمني (يوم / أسبوع / شهر)، أو نطاقٍ تاريخيّ، أو تصفية بحسب درجة الازدحام |
| **لوحة المنفذ** | تُفتح على المنفذ المختار: منحنى الفعليّ والمتوقّع، التوزيع الساعيّ، وأحداث اليوم |
| **بوابة الإدارة** | على المسار `/admin` لرفع ملفّات البيانات، ومراجعة جودتها، وتنزيل تقارير التدقيق |

---

## ٢. بنية النظام الحالية

«راصد» مكوَّنٌ من حاويتي Docker تعملان على جهازٍ مضيفٍ واحد. لا تَتعدّى الأجهزة الأخرى المتصفِّحَ، ولا تَفتح أمام الشبكة سوى المنفذ الواحد `8080`؛ فما كان من طلباتٍ على بيانات الواجهة الخلفيّة يَمرّ عبر الواجهة الأماميّة تلقائيًّا، فلا يُكلَّف المستخدم بفتح منفذٍ ثانٍ ولا يُكلَّف الفريقُ التقنيّ بضبط CORS لكلّ جهاز.

<div class="arch">

  <div class="arch-tier">
    <p class="arch-tier-title">أجهزة المستخدمين · المتصفّحات</p>
    <p class="arch-tier-meta">جميعها على نفس الشبكة الداخليّة</p>
  </div>

  <div class="arch-arrow">▼</div>
  <div class="arch-arrow-label">HTTP على المنفذ ‎8080</div>


</div>

### المكوّنات

<div class="cards">
<div class="card">
<div class="card-head">
  <div class="card-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg></div>
  <h4 class="card-title">الواجهة الأماميّة · Next.js</h4>
</div>
<p class="card-desc">تَعرض لوحة <code>/rased</code> وبوّابة <code>/admin</code>. تُعيد توجيه طلبات <code>/api/*</code> داخلياً إلى الخدمة الخلفيّة عبر شبكة Docker، فلا تَخرج إلى الشبكة الخارجيّة.</p>
</div>
<div class="card">
<div class="card-head">
  <div class="card-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M5 6h14M5 18h14"/></svg></div>
  <h4 class="card-title">الخدمة الخلفيّة · FastAPI</h4>
</div>
<p class="card-desc">تستوعب الملفّات المرفوعة في الذاكرة. تَخدم نقاط القراءة <code>/forecast</code> و<code>/forecast/hourly</code> و<code>/events</code>، ونقاط الرفع <code>/upload/*</code>، ونقاط التشخيص <code>/debug/*</code>.</p>
</div>
<div class="card">
<div class="card-head">
  <div class="card-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v6c0 1.66 4.03 3 9 3s9-1.34 9-3V5"/><path d="M3 11v6c0 1.66 4.03 3 9 3s9-1.34 9-3v-6"/></svg></div>
  <h4 class="card-title"> تخزين مشترك </h4>
</div>
<p class="card-desc">يحفظ الملفّات المرفوعة على قرص المضيف. ما يرفعه أحدٌ من جهازٍ واحد يصل إلى الجميع فوراً، ويبقى محفوظاً بعد إعادة التشغيل.</p>
</div>
<div class="card">
<div class="card-head">
  <div class="card-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg></div>
  <h4 class="card-title">شبكة داخلية</h4>
</div>
<p class="card-desc">تَربط الحاويتين بأسماء الخدمات (<code>backend</code>) مباشرة، فلا حاجة إلى نشر منافذ إضافيّة على الشبكة الخارجية.</p>
</div>
</div>

```yaml
# مقتطف من docker-compose.yml — البنية الفعليّة
services:
  backend:
    image: rased-backend:latest
    ports: ["3001:8000"]
    volumes: [rased-data:/app/data]
  frontend:
    image: rased-frontend:latest
    ports: ["8080:3000"]
    depends_on:
      backend: { condition: service_healthy }
volumes:
  rased-data:
```

---

## ٣. رحلة المستخدم

تَجري الرحلة على مرحلتين متمايزتين: مرحلةُ التشغيل اليوميّ التي يَلِجُها أيّ مستخدمٍ على المتصفح، ومرحلةُ الإدارة التي يَلِجُها المسؤولون عن البيانات.

### المسار التشغيليّ

<div class="journey">

<div class="journey-step is-primary">
  <div class="journey-num">1</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">فتح الرابط في المتصفح</h4>
    <p class="journey-desc">يَفتح المستخدم العنوان (مثلاً <code>http://10.x.x.x:8080/rased</code>) من أيّ جهازٍ على الشبكة الداخليّة. لا حاجة إلى تنزيلٍ ولا تثبيت.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step">
  <div class="journey-num">2</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6l9-3 9 3-9 3-9-3z"/><path d="M3 12l9 3 9-3"/><path d="M3 18l9 3 9-3"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">المشهد الكلّيّ ينكشف فوراً</h4>
    <p class="journey-desc">تَظهر الخريطة بكلّ المنافذ، شريط الإحصاءات أعلى الشاشة، والفلاتر على اليمين. كلّ شيء قابلٌ للقراءة من الوهلة الأولى.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-branches">
  <div class="journey-branch">
    <h5 class="journey-branch-title">ضبط المدى الزمنيّ</h5>
    <p class="journey-branch-desc">يوم / أسبوع / شهر، أو نطاقٌ مخصّص بـ «من / إلى». يُعاد رسم الشارت آنياً.</p>
  </div>
  <div class="journey-branch">
    <h5 class="journey-branch-title">تصفية مستوى الازدحام</h5>
    <p class="journey-branch-desc">إخفاء المنافذ منخفضة الازدحام للتركيز على ما يستوجب الانتباه.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step">
  <div class="journey-num">3</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">اختيار منفذ على الخريطة</h4>
    <p class="journey-desc">بنقرةٍ على دائرة المنفذ، تَنفتح اللوحة فوراً باسم المنفذ ومنطقته. يَظهر مؤشّر تحميل مع شرائط رماديّة منتظمة (Skeleton) ريثما تَصِل البيانات، ثم يَحلّ المحتوى مكانها.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step">
  <div class="journey-num">4</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">قراءة المنحنى في تاب «عام»</h4>
    <p class="journey-desc">منحنيان منفصلان: المسافرون والشحن. لكلٍّ منهما زرّ تبديلٍ بين الاتجاهين (قدوم/مغادرة، استيراد/تصدير). الفعليّ والمتوقّع على رسمٍ واحد ليَظهر الفرق بينهما.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-branches">
  <div class="journey-branch">
    <h5 class="journey-branch-title">تابات الاتجاهات الأربعة</h5>
    <p class="journey-branch-desc">قدوم · مغادرة · استيراد · تصدير. لكلٍّ لونه ومنحناه وتوزيعه الساعيّ المنفصل.</p>
  </div>
  <div class="journey-branch">
    <h5 class="journey-branch-title">مقارنة بالعام الماضي</h5>
    <p class="journey-branch-desc">زرٌّ صغيرٌ في حافّة الرسم يَفعّل خطّاً رماديّاً يُظهر اليوم نفسه قبل عام. مخفيٌّ افتراضيّاً.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step is-primary">
  <div class="journey-num">5</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">لوحة تفاصيل اليوم</h4>
    <p class="journey-desc">بنقرةٍ على نقطةٍ من المنحنى، تظهر لوحةٌ على الجانب المقابل: الفعليّ والمتوقّع لكلّ اتجاه، التوزيع بالساعات كاملاً، وقائمة الأحداث المرتبطة باليوم (إن وُجدت).</p>
  </div>
</div>

</div>

### مسار الإدارة (للمسؤولين عن البيانات)

<div class="journey">

<div class="journey-step is-admin">
  <div class="journey-num">A</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">رفع الملفّات في <code style="color:#fff;background:rgba(255,255,255,0.1)">/admin</code></h4>
    <p class="journey-desc">أربعة مواضع للرفع: التوقّع اليوميّ والتوقّع بالساعات والفعليّ اليوميّ، والأحداث الإقليميّة. يَكشف النظام هيكل الملفّ تلقائياً ويَرفض ما رُفع في غير موضعه.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step is-admin">
  <div class="journey-num">B</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 12l2 2 4-4"/><path d="M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9c2.5 0 4.76 1.02 6.39 2.66"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">مراجعة الجودة والتدقيق</h4>
    <p class="journey-desc">زرٌّ لتنزيل تقرير التدقيق على هيئة JSON. ثلاث نقاطٍ تشخيصيّة: <code style="color:#fff;background:rgba(255,255,255,0.1)">/api/debug/data-quality</code>، <code style="color:#fff;background:rgba(255,255,255,0.1)">/api/debug/dump</code>، <code style="color:#fff;background:rgba(255,255,255,0.1)">/api/debug/integration-trace</code>.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step is-admin">
  <div class="journey-num">C</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/><path d="M16 11h6m-3-3v6"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">انعكاس الرفع على الجميع</h4>
    <p class="journey-desc">يَسكن الملف في الحجم المشترك على المضيف؛ فلا يحتاج باقي المستخدمين إلى رفعه من أجهزتهم. التحديث فوريّ.</p>
  </div>
</div>

</div>

---

## ٤. لماذا هذه النسخة مهمّة

تنبع أهميّة هذه النسخة من أنّها تجمع القراءة التشغيليّة والربط البيانيّ في موضعٍ واحد، من غير أن تُثقل على المستخدم أو تُبهم عليه المصدر:

- **المشهد الكلّيّ ظاهرٌ من أوّل وهلة**: الخريطة، والإحصاءات المختصرة، والفلاتر، ولوحة المنفذ تجتمع في سياقٍ واحد.
- **الفعليّ والمتوقّع في موضعٍ واحد**: يظهر الفرق بينهما على الرسم نفسه، فيسهل تتبّع المسار ومراجعة الانحراف.
- **الارتفاع لا يُترك بلا تفسير**: تُعرض الأحداث المرتبطة باليوم المختار، ليُقرأ الرقم في سببه لا في صورته وحدها.
- **رفع البيانات ومراجعتها أوضح**: تُدار الملفات من بوّابة الإدارة، مع فحصٍ للهيكل وتقاريرٍ تعين على التتبّع والمراجعة.

---

## ٥. لقطات من النظام

<figure>
  <img src="screenshots/02-port-panel.png" alt="لوحة المنفذ" />
  <figcaption>الشكل 2 — لوحة المنفذ في تاب «عام»: منحنيان منفصلان للمسافرين والشحن، يبدّل كلٌّ منهما بين القدوم والمغادرة وبين الاستيراد والتصدير، ولكلّ اتجاهٍ لونه الخاصّ</figcaption>
</figure>

<figure>
  <img src="screenshots/03-day-details.png" alt="بانل تفاصيل اليوم" />
  <figcaption>الشكل 3 — لوحة تفاصيل اليوم: تَفتح بنقرةٍ على نقطةٍ من المنحنى، وتعرض الفعليّ والمتوقّع لكلّ اتجاه، وتوزيعه الساعيّ، والأحداث ذات الصلة</figcaption>
</figure>

<figure>
  <img src="screenshots/04-hourly.png" alt="التوزيع الساعي" />
  <figcaption>الشكل 4 — منحنى الأربع والعشرين ساعة لمنفذٍ ومجموعةٍ بعينها، مع تأشير ساعة الذروة بصيغةٍ مألوفة AM / PM</figcaption>
</figure>

<figure>
  <img src="screenshots/05-no-data-overlay.png" alt="حالة عدم توفّر بيانات" />
  <figcaption>الشكل 5 — المنافذ التي لا توقّع لها: تظهر طبقةٌ شفّافة وأيقونات (×) ورسالة «بيانات غير كافية لهذا المنفذ»، فلا يلتبس الأمر على القارئ</figcaption>
</figure>

<figure>
  <img src="screenshots/06-admin-uploads.png" alt="بوابة الإدارة" />
  <figcaption>الشكل 6 — بوّابة الإدارة: أربعة مواضع لرفع ملفّات البيانات، مع كشفٍ تلقائيّ للهيكل، وردٍّ منضبطٍ للملفّات التي رُفعت في غير موضعها</figcaption>
</figure>

<figure>
  <img src="screenshots/07-events-day.png" alt="ربط الأحداث" />
  <figcaption>الشكل 7 — قسم «أحداث قد تفسّر الازدحام» داخل لوحة اليوم: يصنّف الحدث بدرجته (Major / Event / Minor) ويبيّن البلد المنسوب إليه</figcaption>
</figure>

---

## ٦. التعديلات التي طرأت بعد الإطلاق

ما يلي خلاصةُ أبرز ما عُدِّل وأُضيف في الإصدار الحالي:

### ٦.١ معالجة البيانات

تَستوعب المنصّةُ أربعةَ ملفّاتٍ مصدريّة مختلفة، يَعرف النظامُ كلَّ واحدٍ منها من هيكله ولا يحتاج إلى إعدادٍ يدويّ:

<div class="files">
<div class="file-card">
  <p class="file-name">aligned_forecast.xlsx</p>
  <p class="file-desc">التوقّع اليوميّ: تاريخ × منفذ × مجموعة.</p>
</div>
<div class="file-card">
  <p class="file-name">traffic_data.xlsx</p>
  <p class="file-desc">التوقّع للساعات: قراءةٌ على مدى أربعٍ وعشرين ساعة.</p>
</div>
<div class="file-card">
  <p class="file-name">actuals.csv</p>
  <p class="file-desc">الحركة الفعليّة اليوميّة، التي تُقارَن مع التوقّع.</p>
</div>
<div class="file-card">
  <p class="file-name">events.xlsx</p>
  <p class="file-desc">الأحداث الإقليميّة بمستويات الأهمّيّة (Major / Event / Minor).</p>
</div>
</div>

- يَكشف النظام هيكل الملفّ تلقائياً عند رفعه؛ فإن وُضع في غير موضعه رُدَّ برسالةٍ واضحة.
- محلّل تواريخ يقبل صيغاً متعدّدة (`5-Apr-26`، `4/5/2026`، `ISO`) دون إعدادٍ يدويّ.
- اختزال بيانات الساعات إلى تمثيلٍ يوميّ عند الحاجة، حتى يستقيم عرضها في الرسوم والملخّصات.
- تنقية القيم الناقصة أو المعطوبة قبل إدخالها في مسار التحليل والعرض.

### ٦.٢ تكامل المصادر ومراجعة الجودة

- ربطٌ ثلاثيٌّ بين الفعليّ والمتوقّع ونطاقات الثقة على مفتاحٍ مركّب: `منفذ × مجموعة × تاريخ`.
- نقطة فحص `/api/debug/data-quality` تُظهر اتساق المصادر، وتكشف الفجوات في التواريخ والمنافذ والمجموعات إن وُجدت.
- في بوّابة الإدارة زرٌّ يتيح تنزيل تقرير التدقيق على هيئة JSON.

### ٦.٣ تجربة المستخدم

- لكلّ اتجاهٍ لونه الخاصّ، يَتَّسق في كلّ موضعٍ يُذكر فيه؛ من الرسم البيانيّ إلى البطاقات وإلى شريط التبويبات السفليّ، فيتعرّف الناظر على الاتجاه من لونه قبل أن يقرأ اسمه.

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
- منحنى واحد يجمع الفعليّ بالمتوقّع في السياق نفسه، فيظهر الفرق بينهما بوضوح.
- لوحة تفاصيل اليوم تظهر على الجهة المقابلة للوحة.
- في المنافذ التي لا تتوفر لها بيانات كافية، تظهر أيقونة (×) ورسالةٌ صريحة تمنع اللبس.
- التوزيع بالساعات يُكتب بصيغة الاثنتي عشرة ساعة المألوفة (AM/PM) في المحاور وفي تأشير الذروة.

- **انتقالٌ سلسٌ بين المنافذ**: عند الضغط على منفذٍ جديد تَفتح اللوحة فوراً باسمه ومنطقته، ويظهر مؤشّر تحميلٍ مع شرائط رماديّة منتظمة في موضع المحتوى، ثم يَحلّ المحتوى مكانها حين تَكتمل البيانات؛ فلا يَرى المستخدم فراغاً في أثناء التبديل.
- **مقارنة بالعام الماضي عند الطلب**: في حافّة الرسم البيانيّ زرٌّ صغير «العام الماضي»؛ إن تم النقر عليه رُسِم خطٌّ رماديٌّ خفيفٌ خلف الخطّين الحاليّين يُظهر أرقام اليوم نفسه قبل عام، ليُقارَن النمط بنمطه. ولا يَظهر هذا الخطّ افتراضيّاً حتى لا يُثقل القراءة.

### ٦.٤ النشر والإتاحة

- منفذ واحدٌ للجميع: تمرّ طلبات الواجهة الخلفيّة عبر منفذ الواجهة الأماميّة (`8080`)، فتعيد الواجهة توجيهها داخليًّا.
- تخفيف أثر التخزين المؤقّت على صفحات الواجهة، حتى تصل التحديثات إلى المستخدمين على الأجهزة المختلفة.
- ملفّات البيانات المرفوعة تستقرّ في حاوية Docker مشتركة، فما يرفعه أحدٌنا يظهر أثره عند الجميع.

### ٦.٥ الأداء والاستقرار

- حصر البيانات المطلوبة قبل المعالجة، ولا سيِّما في بيانات الفعليّ والمتوقّع، لتخفيف زمن الاستجابة.
- ذاكرةٌ على الواجهة تحدّ من تكرار طلبات التوزيع بالساعات ضمن الواحدة.
- سجلٌّ مفصّل يطبع لكلّ طلبٍ طريقته ومساره وحالته وزمنه على مخرجات الحاوية.
- ثلاث نقاطٍ تشخيصيّة قائمة: 
 - `/api/debug/data-quality` 
 - `/api/debug/dump` 
 - `/api/debug/integration-trace`

---

## ٧. خاتمة


<div class="callout">
يقوم هذا العمل على أصلٍ واضح: أن يكون ما يظهر على الشاشة مستندا إلى ملفاتٍ مرفوعةٍ ومراجعة، وأن يكون تتبُّع الخلل أو التفاوت ممكنًا من داخل النظام نفسه. وبهذا يغدو «راصد» أداةً أوضح لفريق التشغيل، وأيسر على الفريق التقنيّ في المراجعة والتصحيح.
</div>

<hr />

<div style="text-align:center; font-size:9.5pt; color:#5a7090; margin-top:20pt;">
 مقيد · راصد · ٢٠٢٦ 
</div>
