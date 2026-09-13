"""Package only the exporter, approved design and fonts, never platform data/secrets."""
from pathlib import Path
import zipfile


def package(destination: Path) -> None:
    root = Path(__file__).resolve().parents[2]
    assets = root / "backend/app/assets"
    entries = [(root / "ops/newsletter" / name, name) for name in
               ("Dockerfile", "requirements.txt", "export.py", "Run-Newsletter.ps1", "README.md")]
    entries.extend((root / "backend/app/services" / name, "app/services/" + name)
                   for name in ("weekly_newsletter.py", "newsletter_remote.py"))
    entries.extend((assets / "newsletter" / name, "app/assets/newsletter/" + name) for name in
                   ("cargo-hero.png", "passenger-hero.png", "rased-logo.png", "rased-logo-dark.png", "rased-weekly-hero.png"))
    for weight in ("Regular", "Medium", "Bold", "Black"):
        for name in (f"ThmanyahSans-{weight}.otf", f"thmanyahsans-{weight}.woff2"):
            entries.append((assets / "fonts/thmanyah" / name, "app/assets/fonts/thmanyah/" + name))
    for path, _ in entries:
        if not path.is_file():
            raise FileNotFoundError(path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path, name in entries:
            archive.write(path, name)
    print(f"Docker source package: {destination} ({destination.stat().st_size:,} bytes)")


if __name__ == "__main__":
    package(Path(__file__).resolve().parents[2] / "docs/rased-newsletter-docker.zip")
