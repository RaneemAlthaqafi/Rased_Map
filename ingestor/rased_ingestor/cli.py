from __future__ import annotations

import argparse
import json
from pathlib import Path

from .config import Settings
from .logging_config import configure_logging
from .run import diagnose, process_file, scan
from .validators import validate_file


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="rased_ingestor")
    sub = parser.add_subparsers(dest="command", required=True)

    scan_parser = sub.add_parser("scan")
    scan_parser.add_argument("--dry-run", action="store_true")

    process_parser = sub.add_parser("process")
    process_parser.add_argument("--file", required=True)
    process_parser.add_argument("--type", choices=["actuals", "hourly", "aligned", "events"])
    process_parser.add_argument("--dry-run", action="store_true")

    validate_parser = sub.add_parser("validate")
    validate_parser.add_argument("--file", required=True)
    validate_parser.add_argument("--type", choices=["actuals", "hourly", "aligned", "events"])

    sub.add_parser("diagnose")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    settings = Settings()
    settings.ensure_dirs()
    configure_logging(settings.logs_dir)

    if args.command == "scan":
        result = scan(settings, dry_run=args.dry_run)
    elif args.command == "process":
        result = process_file(
            Path(args.file),
            settings=settings,
            expected_type=args.type,
            dry_run=args.dry_run,
        )
    elif args.command == "validate":
        result = validate_file(Path(args.file), expected_type=args.type).__dict__
    elif args.command == "diagnose":
        result = diagnose(settings)
    else:
        raise AssertionError(args.command)

    print(json.dumps(result, ensure_ascii=False, indent=2, default=str))
    if args.command == "validate":
        return 0 if result["valid"] else 1
    return 0
