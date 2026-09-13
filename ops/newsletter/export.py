"""Standalone, authenticated weekly export. Does not start or modify a Rased service."""
from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta, timezone
from getpass import getpass
import hashlib
from io import BytesIO
import json
from pathlib import Path
import sys
import zipfile

from app.services.newsletter_remote import ProductionNewsletterSource, SourceError
from app.services.weekly_newsletter import PORT_NAMES_AR, POSTER_WIDTH, build_weekly_newsletter, poster_height, render_bundle


def next_week(today: date) -> str:
    return (today + timedelta(days=(6 - today.weekday()) % 7 or 7)).isoformat()


def main() -> int:
    parser = argparse.ArgumentParser(description="Export the existing Rased poster from real API data.")
    parser.add_argument("--api-base", required=True)
    parser.add_argument("--dashboard-url", required=True)
    parser.add_argument("--port", type=int, default=83, choices=sorted(PORT_NAMES_AR))
    parser.add_argument("--week-start", help="Sunday YYYY-MM-DD; defaults to next Sunday in Riyadh.")
    parser.add_argument("--output", type=Path, default=Path("/output"))
    parser.add_argument("--token-file", type=Path, help="Optional read-only mounted bearer-token secret.")
    args = parser.parse_args()
    now = datetime.now(timezone(timedelta(hours=3)))
    week_start = args.week_start or next_week(now.date())
    try:
        start = date.fromisoformat(week_start)
        if start.weekday() != 6:
            raise ValueError("The reporting week must start on Sunday.")
        print(f"Source: {args.api_base}\nPort: {args.port}\nWeek: {week_start} to {start + timedelta(days=6)}", flush=True)
        source = ProductionNewsletterSource(args.api_base)
        if args.token_file:
            source.token = args.token_file.read_text(encoding="utf-8-sig").strip()
            if not source.token:
                raise SourceError("The token file is empty.")
        else:
            if not sys.stdin.isatty():
                raise SourceError("Use docker run -it for secure login, or mount a --token-file.")
            source.login(input("Rased email: ").strip(), getpass("Rased password: "))
        print("Reading four movements, seven days and relevant events. No production writes.", flush=True)
        digest = build_weekly_newsletter(port_cd=args.port, week_start=week_start, data_source=source)
        issues = source.validate_week(week_start)
        for section in digest.sections:
            print(f"Group {section.group}: {section.coverage_days}/7 forecast days ({section.chart_basis})", flush=True)
        provenance = {
            "source_url": source.base_url,
            "fetched_at": datetime.now(timezone.utc).isoformat(),
            "port_cd": args.port,
            "week_start": week_start,
            "week_end": digest.week_end,
            "quality_issues": issues,
            "responses": source.responses,
        }
        raw = json.dumps(provenance, ensure_ascii=False, indent=2, allow_nan=False).encode("utf-8")
        stem = f"rased-weekly-{args.port}-{week_start}-{now.strftime('%Y%m%dT%H%M%S%f')}"
        args.output.mkdir(parents=True, exist_ok=True)
        if issues:
            diagnostic = args.output / f"{stem}-incomplete.json"
            diagnostic.write_bytes(raw)
            raise SourceError("No poster generated. Update the source forecasts first.\n"
                              + "\n".join(issues) + f"\nDetails: {diagnostic}")
        print("Rendering the existing poster and email package...", flush=True)
        print(f"Poster: {POSTER_WIDTH} x {poster_height(digest, expand_events=True)} px; {len(digest.events)} events", flush=True)
        bundle = BytesIO(render_bundle(digest, dashboard_url=args.dashboard_url, expand_events=True))
        with zipfile.ZipFile(bundle, "a", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("source-data.json", raw)
            archive.writestr("source-data.sha256", hashlib.sha256(raw).hexdigest() + "\n")
        destination = args.output / f"{stem}.zip"
        pending = destination.with_suffix(".part")
        pending.write_bytes(bundle.getvalue())
        pending.replace(destination)
        print(f"Export complete: {destination}\nContains PNG, SVG, EML, JSON and source evidence. Email has NOT been sent.")
        return 0
    except (ValueError, OSError, EOFError) as exc:
        print(f"Export stopped: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
