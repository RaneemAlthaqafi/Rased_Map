"""Convert Rased Markdown docs to standalone HTML for PDF rendering.

Uses markdown-it-py (CommonMark + tables, html=True so embedded HTML/SVG/CSS
is passed through untouched). Lifts the leading <style> block from the
markdown into <head>, and rewrites image paths so the rendered HTML can
locate the screenshots/assets when opened from docs/build/.
"""
import sys, io, re
from pathlib import Path
from markdown_it import MarkdownIt

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

DOCS = Path(__file__).resolve().parent.parent
BUILD = Path(__file__).resolve().parent

def split_style_and_body(md_text: str):
    m = re.match(r'\s*(<style>[\s\S]*?</style>)\s*\n', md_text)
    if not m:
        return '', md_text
    return m.group(1), md_text[m.end():]

def build(md_path: Path, html_path: Path, lang: str, direction: str):
    src = md_path.read_text(encoding='utf-8')
    style, body_md = split_style_and_body(src)

    md = MarkdownIt('commonmark', {'html': True, 'linkify': False, 'typographer': False})
    md.enable(['table'])
    body_html = md.render(body_md)

    # rewrite asset paths so the build/ folder can resolve siblings of docs/
    body_html = re.sub(r'(src=["\'])screenshots/', r'\1../screenshots/', body_html)
    body_html = re.sub(r'(src=["\'])assets/', r'\1../assets/', body_html)

    # extra @media print rule to keep Chrome from adding URL/date headers
    print_reset = """
  @media print {
    @page { size: A4; margin: 22mm 18mm; }
    html, body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  }
"""

    html_doc = f"""<!doctype html>
<html lang="{lang}" dir="{direction}">
<head>
<meta charset="utf-8" />
<title>{md_path.stem}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;700;800&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
{style}
<style>{print_reset}</style>
</head>
<body>
{body_html}
</body>
</html>
"""
    html_path.write_text(html_doc, encoding='utf-8')
    print(f"OK {md_path.name} → {html_path.name} ({len(html_doc)} chars)")

if __name__ == '__main__':
    build(DOCS / 'Rased-Documentation-AR.md', BUILD / 'Rased-Documentation-AR.html', 'ar', 'rtl')
    build(DOCS / 'Rased-Documentation-EN.md', BUILD / 'Rased-Documentation-EN.html', 'en', 'ltr')
    if (DOCS / 'Rased-BrandGuide-AR.md').exists():
        build(DOCS / 'Rased-BrandGuide-AR.md', BUILD / 'Rased-BrandGuide-AR.html', 'ar', 'rtl')
    if (DOCS / 'Rased-BrandGuide-EN.md').exists():
        build(DOCS / 'Rased-BrandGuide-EN.md', BUILD / 'Rased-BrandGuide-EN.html', 'en', 'ltr')
