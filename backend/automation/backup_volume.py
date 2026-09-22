"""Run only against a stopped data volume mounted read-only at /source."""
from pathlib import Path
import hashlib
import sys
import zipfile

target = Path(sys.argv[1])
if target.exists():
    raise SystemExit("Backup already exists; refusing overwrite")
with zipfile.ZipFile(target, "x", compression=zipfile.ZIP_DEFLATED, allowZip64=True) as archive:
    for path in Path("/source").rglob("*"):
        if path.is_file():
            archive.write(path, str(path.relative_to("/source")))
with zipfile.ZipFile(target) as archive:
    if archive.testzip() is not None:
        raise SystemExit("Backup integrity verification failed")
with target.open("rb") as handle:
    digest = hashlib.file_digest(handle, "sha256").hexdigest()
target.with_suffix(".sha256").write_text(digest + "\n")
print("Verified backup:", target.name, digest)
