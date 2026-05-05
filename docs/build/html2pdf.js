// Render docs/build/*.html to docs/*.pdf via Puppeteer (bundled Chromium)
// Usage: node html2pdf.js
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

const BUILD = __dirname;
const DOCS = path.dirname(BUILD);

const FILES = [
  { html: 'Rased-Documentation-AR.html', pdf: 'Rased-Documentation-AR.pdf' },
  { html: 'Rased-Documentation-EN.html', pdf: 'Rased-Documentation-EN.pdf' },
  { html: 'Rased-BrandGuide-AR.html',    pdf: 'Rased-BrandGuide-AR.pdf' },
  { html: 'Rased-BrandGuide-EN.html',    pdf: 'Rased-BrandGuide-EN.pdf' },
];

(async () => {
  const browser = await puppeteer.launch({ headless: 'new' });
  try {
    for (const { html, pdf } of FILES) {
      const htmlPath = path.join(BUILD, html);
      const pdfPath = path.join(DOCS, pdf);
      const url = 'file:///' + htmlPath.replace(/\\/g, '/');

      const page = await browser.newPage();
      await page.goto(url, { waitUntil: ['load', 'networkidle0'], timeout: 60000 });
      // give web fonts a beat to settle
      await page.evaluateHandle('document.fonts.ready');

      await page.pdf({
        path: pdfPath,
        format: 'A4',
        printBackground: true,
        displayHeaderFooter: false,
        margin: { top: '22mm', right: '18mm', bottom: '22mm', left: '18mm' },
        preferCSSPageSize: true,
      });
      const size = fs.statSync(pdfPath).size;
      console.log(`OK ${html} -> ${pdf} (${size.toLocaleString()} bytes)`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
