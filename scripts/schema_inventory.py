"""Extract schema evidence without importing services or opening runtime databases."""
from __future__ import annotations

import ast
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = (
    "backend/app/services/qmo/models.py",
    "backend/app/services/auth_store.py",
    "backend/app/services/activity_store.py",
    "backend/app/services/dataset_history.py",
    "backend/app/services/dataset_contract.py",
    "backend/app/services/producer_contract.py",
    "backend/app/services/excel_parser.py",
    "backend/app/services/qmo/resource_upload.py",
    "backend/app/models/schemas.py",
    "backend/app/services/qmo/schemas.py",
    "backend/app/api/router.py",
)


def inventory(root=ROOT, read_source=None):
    result = {"contract_version": "1.0.0", "tables": [], "sql_definitions": [], "api_models": [], "routes": [], "input_contracts": {}}
    for name in SOURCES:
        path = root / name
        source = read_source(name) if read_source else (path.read_text(encoding="utf-8-sig") if path.exists() else None)
        if source is None:
            continue
        tree = ast.parse(source)
        for node in tree.body:
            if isinstance(node, (ast.Assign, ast.AnnAssign)):
                target = node.targets[0] if isinstance(node, ast.Assign) else node.target
                identifier = getattr(target, "id", "")
                if identifier in {"KEYS", "PRODUCER_COLUMNS", "PORT_COLUMNS", "EMPLOYEE_COLUMNS", "_ALIASES", "_ACTUALS_ALIASES", "_ALIGNED_ALIASES", "_EVENT_ALIASES"}:
                    result["input_contracts"][name + ":" + identifier] = ast.literal_eval(node.value)
            if isinstance(node, ast.ClassDef):
                assignments = {item.targets[0].id: item.value for item in node.body if isinstance(item, ast.Assign) and isinstance(item.targets[0], ast.Name)}
                if "__tablename__" in assignments:
                    table = {"name": ast.literal_eval(assignments["__tablename__"]), "source": name, "fields": {}, "constraints": ast.unparse(assignments["__table_args__"]) if "__table_args__" in assignments else ""}
                    for field, value in assignments.items():
                        if isinstance(value, ast.Call) and getattr(value.func, "id", "") == "Column":
                            table["fields"][field] = ast.unparse(value)
                    result["tables"].append(table)
                elif any(ast.unparse(base) == "BaseModel" for base in node.bases):
                    fields = {item.target.id: {"type": ast.unparse(item.annotation), "default": ast.unparse(item.value) if item.value else "required"} for item in node.body if isinstance(item, ast.AnnAssign) and isinstance(item.target, ast.Name)}
                    result["api_models"].append({"name": node.name, "source": name, "fields": fields})
            if name.endswith("api/router.py") and isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                for decorator in node.decorator_list:
                    if isinstance(decorator, ast.Call) and isinstance(decorator.func, ast.Attribute) and decorator.args and isinstance(decorator.args[0], ast.Constant):
                        result["routes"].append({"method": decorator.func.attr.upper(), "path": "/api" + str(decorator.args[0].value), "handler": node.name})
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.lstrip().upper().startswith("CREATE TABLE"):
                result["sql_definitions"].append({"source": name, "sql": " ".join(node.value.split())})
            if isinstance(node, ast.Call) and getattr(node.func, "id", "") == "_ensure_column" and len(node.args) >= 4:
                result["sql_definitions"].append({"source": name, "sql": "ADD COLUMN " + " ".join(ast.literal_eval(arg) for arg in node.args[1:4])})
    return json.loads(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    destination = ROOT / "docs/schema/platform-contract-v1.0.0.json"
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(inventory(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(destination)
