import importlib.util
import json
from pathlib import Path


def test_schema_changes_require_contract_review():
    root = Path(__file__).resolve().parents[2]
    spec = importlib.util.spec_from_file_location("schema_inventory", root / "scripts/schema_inventory.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    expected = json.loads((root / "docs/schema/platform-contract-v1.0.0.json").read_text(encoding="utf-8"))
    assert module.inventory(root) == expected, (
        "Schema drift: update the versioned data contract, migration notes and Word document; "
        "obtain data-owner/backend review before merging."
    )
