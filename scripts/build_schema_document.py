"""Build a Word data-contract review pack from source-only schema evidence."""
from __future__ import annotations

import json
from pathlib import Path
import re
import sqlite3
import subprocess

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

from schema_inventory import inventory, ROOT


def git(*args):
    result = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    return result.stdout.strip() if result.returncode == 0 else None


def paragraph(doc, text, arabic=False, style=None):
    p = doc.add_paragraph(text, style=style)
    if arabic:
        bidi = OxmlElement("w:bidi")
        p._p.get_or_add_pPr().append(bidi)
    return p


def table(doc, headers, rows, widths=None):
    t = doc.add_table(rows=1, cols=len(headers))
    t.style = "Light Shading Accent 1"
    t.autofit = False
    if widths:
        for column, width in zip(t.columns, widths):
            column.width = Cm(width)
    for cell, title in zip(t.rows[0].cells, headers):
        cell.text = title
    repeat = OxmlElement("w:tblHeader")
    t.rows[0]._tr.get_or_add_trPr().append(repeat)
    for values in rows:
        cells = t.add_row().cells
        for cell, value in zip(cells, values):
            cell.text = str(value)
    for row in t.rows:
        keep = OxmlElement("w:cantSplit")
        row._tr.get_or_add_trPr().append(keep)
        for index, cell in enumerate(row.cells):
            if widths:
                cell.width = Cm(widths[index])
            for p in cell.paragraphs:
                p.paragraph_format.space_after = Pt(3)
                for run in p.runs:
                    run.font.size = Pt(9)
    separator = doc.add_paragraph()
    separator.paragraph_format.space_after = Pt(0)
    separator.paragraph_format.space_before = Pt(0)
    separator.paragraph_format.line_spacing = Pt(1)
    return t


def build():
    current = inventory()
    production_sha = git("rev-parse", "origin/production")
    staging_sha = git("rev-parse", "origin/staging")
    production = inventory(read_source=lambda name: git("show", f"{production_sha}:{name}"))
    doc = Document()
    section = doc.sections[0]
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    section.top_margin = section.bottom_margin = Cm(1.8)
    section.left_margin = section.right_margin = Cm(1.7)
    normal = doc.styles["Normal"]
    normal.font.name = "Arial"
    normal.font.size = Pt(10)
    normal.paragraph_format.space_after = Pt(6)
    for heading in ("Title", "Heading 1", "Heading 2", "Heading 3"):
        doc.styles[heading].font.name = "Arial"
        doc.styles[heading].font.color.rgb = RGBColor.from_string("09565D")
    section.header.paragraphs[0].text = "RASED | PLATFORM DATA CONTRACT | 1.0.0"
    footer = section.footer.paragraphs[0]
    footer.text = "Controlled review baseline | 21 September 2026 | Page "
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), "PAGE")
    footer._p.append(field)
    paragraph(doc, "راصد | مخطط البيانات وعقد التكامل", True, "Title")
    paragraph(doc, "Rased Platform Schema and Data Contract", style="Subtitle")
    paragraph(doc, "الإصدار 1.0.0 | 21 سبتمبر 2026", True)
    paragraph(doc, "مرجع منضبط للمراجعة والاعتماد، وليس إعلانًا عن توحيد قواعد البيانات أو نشر التعديل.", True)
    table(doc, ["Item", "Baseline"], [
        ("Retention policy", "Approved by requester: retain history; newest accepted matching record wins."),
        ("Producer schema approval", "Six supplied file structures and the retention/schedule policy accepted by requester on 21 September 2026. Samples are sufficient for column contracts."),
        ("Production source", production_sha), ("Staging source", staging_sha),
        ("Implementation branch", "feat/data-history-contract (Staging-based; not deployed)"),
        ("Evidence", "Source models, migrations, parsers, API declarations and tests; no live database inspected."),
    ], [4, 13.6])
    doc.add_heading("1. Executive decision | قرار الاعتماد", 1)
    for text in [
        "لا يُحذف التاريخ السابق عند رفع ملف جديد. تُضاف السجلات الجديدة وتُحدّث السجلات المتطابقة فقط، وتبقى السجلات غير الواردة في الملف الجديد.",
        "هوية السجل تشمل المنفذ ونوع الحركة والتاريخ، ومعها الساعة للبيانات الساعية. التاريخ وحده ليس مفتاحًا صحيحًا.",
        "تُحفظ الملفات المصدرية بأرشيف مستقل، وتُحفظ القيمة السابقة للسجل المعدل. الأرشيف لا يغني عن النسخ الاحتياطي.",
        "اعتُمدت سكيما الملفات الستة من العينات المقدمة. أضيف حفظ مستقل للفعلي الساعي والأنوملي، مع إبقاء بيانات اليومي والتوقعات منفصلة وعدم تحويل القيم المفقودة إلى صفر.",
        "لا يوجد وعد تقني بمنع جميع التغييرات إلى الأبد. المنع العملي يكون بصلاحيات الفروع ومراجعة المالك واختبارات العقد والترحيلات المعتمدة.",
    ]:
        paragraph(doc, text, True)
    doc.add_heading("2. Environment boundaries", 1)
    table(doc, ["Domain", "Production", "Staging / proposed patch"], [
        ("Forecasts / actuals / events", "Baseline: latest CSV/XLSX. Approved upgrade: durable traffic-history.sqlite3, importing legacy sources only for missing datasets.", "Existing rased.sqlite3 remains canonical. This patch replaces whole-table replacement with transactional upserts."),
        ("QMO", "Earlier scenario/config/result schema; independent volume_predictions may exist.", "Shared canonical forecasts; lane-specific Employee pool; monthly roster."),
        ("Authentication", "auth.sqlite3 users; configuration imports from auth_users.json.", "Same separate auth store; cross-database links are logical."),
        ("Activity", "activity.sqlite3 activity_events.", "Same separate operational activity store."),
        ("Legacy resource board", "QMO CSV exports and qmo_manual_resources.json.", "Retained alongside computed QMO; not the same schema."),
    ], [3.3, 7.15, 7.15])
    paragraph(doc, "Production has a separate implementation branch feat/production-data-sync, release line 1.1.0. It preserves Production QMO models; Staging 1.2.0-rc.1 is not merged wholesale. Inspect and back up actual deployment volumes before applying either upgrade; runtime deployment remains unverified.")
    doc.add_heading("3. Canonical datasets and units", 1)
    rows = [
        ("volume_forecasts", "PORT_CD + GROUP + DATE_STR + HOUR", "Hourly expected movement. PREDICT_HOUR / TOTAL_PREDICT: count per hour; PREDICTED (FF): daily total; RATIO: fraction, not count."),
        ("map_actuals", "PORT_CD + GROUP + DATE_STR", "ACTUAL: observed daily count. Parser can aggregate detail/hourly rows; it does not retain a separate hourly-actual fact table."),
        ("map_aligned_forecasts", "PORT_CD + GROUP + DATE_STR", "PREDICTED: expected daily count; CI_LOWER / CI_UPPER: bounds in the same unit. SOURCE describes the group, not another independent metric."),
        ("map_events", "DATE_STR + COUNTRY + EVENT_NAME", "One expanded event-day per country. Snapshot dataset: event-days absent from an upload are removed and archived. Same-day different events remain separate."),
        ("map_hourly_actuals", "PORT_CD + GROUP + DATE_STR + HOUR", "Observed hourly ACTUAL. Original DATETIME and port name retained; separate from daily actuals."),
        ("map_anomaly_actions", "PORT_CD + GROUP + DATE_STR", "Latest diagnostic per port/movement/day, preserving all supplied diagnostic columns. Changed SCENARIO replaces the prior diagnosis, whose row is archived. Conflicting duplicate diagnoses are rejected, not silently merged."),
    ]
    table(doc, ["Dataset", "Record identity", "Meaning / units"], rows, [4.1, 5.4, 8.1])
    paragraph(doc, "GROUP: 1 passenger arrivals; 2 passenger departures; 3 cargo inbound; 4 cargo outbound. DATE_STR: Gregorian YYYY-MM-DD. HOUR: integer 0-23. A zero value is valid data. The producer must confirm the precise cargo counting unit (vehicles versus containers) and confirm whether passenger volume includes vehicle units before interpreting QMO productivity.")
    table(doc, ["Field", "Type / rule"], [
        ("PORT_CD / GROUP", "Positive integer port identity / enumerated movement group 1-4. Display names never replace numeric port identity."),
        ("DATE_STR / HOUR", "ISO date text / integer hour; operational scheduling timezone Asia/Riyadh. Confirm timezone of supplied timestamps."),
        ("LATITUDE / LONGITUDE", "Geographic coordinates, decimal degrees. Port metadata is currently partly file/config-derived, not a canonical FK dimension table."),
        ("ACTUAL / PREDICTED / PREDICT_HOUR", "Numeric counts; distinguish missing from zero. No automatic conversion from hourly to daily in the merge layer."),
        ("process_time_sec / max_wait_min", "QMO processing seconds / waiting minutes. Never substitute one for the other."),
        ("stage_pct / RATIO", "Fractions used internally; hiding percentages in the UI does not remove computational fields."),
        ("num_lanes / total_employees / shift_1..3", "Whole counts. Employee role and lane type must match configured capacity. Unknown total is not zero."),
    ], [6, 11.6])
    doc.add_heading("4. Upload channels and external files", 1)
    table(doc, ["Channel", "Required normalized input", "API"], [
        ("Hourly forecast", "PORT_CD, GROUP, DATE, HOUR + approved hourly prediction representation. Parser aliases are in Appendix B.", "POST /api/upload"),
        ("Daily actuals", "DATE, PORT_CD, GROUP, ACTUAL; PORT_CODE and Actual are accepted aliases.", "POST /api/upload/actuals"),
        ("Daily aligned forecast", "DATE, PORT_CD, GROUP, PREDICTED; PROD_BEST_FORECAST is accepted. SOURCE and confidence bounds are optional in parser.", "POST /api/upload/aligned"),
        ("Events", "DATE (or start date), COUNTRY, EVENT_NAME; optional end date expands to days and optional Arabic labels are retained.", "POST /api/upload/events"),
        ("QMO legacy lanes", "Separate QMO CSV schema validated by qmo_store; not a movement-history input.", "POST /api/upload/qmo-lanes"),
    ], [3.5, 9.2, 4.9])
    table(doc, ["Producer filename stem", "Schedule (Riyadh)", "Approval status"], [
        ("table_PORT_VOLUME_DAILY_V2_updated", "Daily 10:00", "Verified daily actuals: /api/upload/actuals; 88,031 source records."),
        ("table_PORT_VOLUME_HOURLY_V2", "Daily 10:00", "POST /api/ingestion/hourly_actuals; map_hourly_actuals. DATETIME: DDMMMYYYY:HH:MM:SS (local hour)."),
        ("FORECASTING_RASID_All_Predictions", "Tuesday 20:00", "Verified DAILY forecast: /api/upload/aligned; 6,856 records."),
        ("final_hourly_forecast_ALIGNED", "Tuesday 20:00", "Verified HOURLY forecast: /api/upload; 50 sampled records; Windows-1256."),
        ("rasid_anomaly_actions", "Tuesday 20:00", "POST /api/ingestion/anomaly; map_anomaly_actions. 39 source columns; Windows-1256. Not a daily forecast."),
        ("events_AR_En_updated_rasid_updated_*", "Day 1 monthly 10:00", "Verified /api/upload/events; 1,292 source events expand into 12,341 country/day records."),
    ], [7, 3.5, 7.1])
    paragraph(doc, r"Source: \\prdfls\Data and analytics\DnA-AA\AA-project-Master Works\1-Sprint one deliverables\03 - UC's Operations\Use Case 1 - RASED\Input_Backup")
    paragraph(doc, "Automation implemented, not yet activated on the shared device. Windows Task Scheduler runs once daily at 11:00 Riyadh and once on Tuesday at 21:00, after the 10:00 / Tuesday 20:00 publication windows, and re-runs only on failure (hourly, at most three times). The runner determines each daily/Tuesday/month-start period, skips unchanged completed inputs, refuses SAMPLE/MINI files, verifies source age, snapshots files with writers denied, sends a SHA-256 checksum, and tracks each environment independently. No Selenium, GitHub access or new UI is required on the target. Source files are never moved or deleted. Atomicity is per dataset; neither six-file nor cross-environment distributed transactions are claimed.")
    paragraph(doc, "Install-RasedSync.ps1 performs authenticated capability checks before registering Rased-Data-Sync. Run under an authorized Windows account with UNC access; credentials are protected using Windows DPAPI and directory ACLs. Task Scheduler stores the Windows logon credential for unattended network access. Logs contain outcomes, not passwords/tokens. Configuration and receipts live in C:\\Rased\\automation. Password rotation requires updating encrypted credentials/task logon. One-time interactive setup is required; subsequent runs are unattended.")
    paragraph(doc, "POST /api/ingestion/{kind} supports forecast, actuals, aligned, events, hourly_actuals, anomaly; administrator only. GET /api/ingestion/status returns protocol and committed hashes to administrators. GET /api/ingestion-data/{kind} exposes paginated hourly actual/diagnostic records scoped by port and date. Existing dashboard loaders refresh their caches; open map/forecast/KPI/events consumers poll data_version once per minute. New anomaly/hourly-actual visualization is not introduced: storing and exposing a dataset does not invent a new dashboard widget. QMO derived results are invalidated after new forecasts and still require scenario calculation.")
    doc.add_heading("5. History, conflict and rollback contract", 1)
    for item in [
        "Incoming parsed rows replace a matching canonical record; old keys absent from the incoming batch remain. An upload is not a delete instruction.",
        "For the same key the latest successfully committed upload wins, not the latest target DATE. Re-uploading an older source deliberately can overwrite newer values; source revision timestamps need a future approved contract if that must be prevented.",
        "Identical input rows are deduplicated; conflicting duplicate keys after parsing are rejected. Existing parser aggregation of raw detail rows remains in place and must not be confused with cross-upload overwrite.",
        "Omitted optional fields in an updated row become NULL, avoiding a new forecast carrying an old confidence band. Explicit missing actuals remain distinguishable from zero.",
        "Events are matched by date/country/name and the file is treated as the complete list: an event deleted, renamed or shortened in the file is removed from dashboards on the next upload, with the removed rows kept in dataset_revisions. Traffic datasets never delete absent keys.",
        "A single SQLite transaction covers active rows, prior row revisions and import ledger. Failure rolls back these changes. Filesystem archives are immutable by content hash but not part of that transaction; orphan archive files after failure are harmless and must not be auto-deleted.",
        "The latest convenience CSV/XLSX and SQLite do not commit atomically together. Check the import ledger after a late file-publication failure; retrying identical data does not duplicate active rows.",
        "No automatic archive purge. Approve retention duration and access rights. Preserve backups outside the runtime volume. Old data already overwritten before this feature cannot be recovered without external originals or backups.",
        "Before deployment back up all SQLite databases and source files, record image digests, rehearse on a restored copy and verify duplicate legacy keys. Restore matching images and data together on rollback.",
    ]:
        paragraph(doc, item, style="List Bullet")
    doc.add_heading("6. Relationships and ownership", 1)
    table(doc, ["Source", "Relation", "Target", "Enforcement"], [
        ("scenarios.id", "1 : many", "port_config, employees, qmo_lanes, qmo_daily_metrics, qmo_shift_summary.scenario_id", "SQLite FK; ORM relationships use delete-orphan cascades. ORM cascade is not equivalent to an SQL ON DELETE CASCADE."),
        ("qmo_roster_rules.id", "1 : many", "qmo_roster_assignments.rule_id", "SQLite FK + unique rule/employee/date."),
        ("dataset_imports.id", "1 : many", "dataset_revisions.import_id", "SQLite FK in the new transaction layer."),
        ("users.id", "1 : many", "activity_events.user_id; scenarios.owner_user_id", "Logical references across separate stores; no cross-database FK."),
        ("PORT_CD", "1 : many", "forecasts, actuals, aligned data, user scope", "Logical port key; no verified ports dimension table enforcing FK."),
        ("Port mapping", "code : name", "QMO port_name / roster port_name", "Application mapping; spelling/alias changes require reviewed migration."),
        ("baseline Employee", "one group : scheduling rule", "port_name + lane_type + employee_role = job_family", "Application join, not a declared Employee FK. Staffing is authoritative in Employee."),
        ("Port -> country set", "many : many", "events COUNTRY", "PORT_COUNTRY_MAP configuration, not a database relationship."),
        ("Scenario copy", "snapshot", "baseline configs and employees", "What-if changes do not update baseline; no resource-transfer model introduced."),
    ], [3.3, 2.1, 6.2, 6])
    doc.add_heading("7. Model differences to resolve before platform-wide sign-off", 1)
    old_tables = {t["name"]: t for t in production["tables"]}
    differences = []
    for t in current["tables"]:
        old = old_tables.get(t["name"])
        differences.append((t["name"], "Absent in Production" if old is None else "Added fields: " + (", ".join(sorted(set(t["fields"]) - set(old["fields"]))) or "none"), "Staging source; not automatically approved for Production"))
    for name in sorted(set(old_tables) - {t["name"] for t in current["tables"]}):
        differences.append((name, "Production-only ORM model", "Do not drop without an approved migration"))
    table(doc, ["Table", "Difference", "Decision"], differences, [5, 7, 5.6])
    paragraph(doc, "QMO's separate Pydantic EmployeeSchema does not yet describe every newer ORM Employee field. API models and DB models are different contracts; see their exact inventories below. CSV validators and legacy ingestor validators also differ. Do not silently rewrite all consumers as part of this upload-history change.")
    doc.add_heading("8. Controlled changes and sign-off", 1)
    for text in [
        "The checked-in schema snapshot is compared to source by CI. Changes in captured fields, keys, aliases, SQL and API declarations fail the test until reviewed contract evidence is updated.",
        "This guard does not prove deployed schema equivalence, inspect arbitrary hand-written migrations or prevent an authorized developer from editing the snapshot. Branch protections and required reviewers are an administrative prerequisite, not configured by this work.",
        "Data-owner approval: names, units, file frequency, file headers, nulls, duplicate rules, event IDs/cancellations and retention duration.",
        "Backend approval: migrations, constraints, indexes, authorization, compatibility, transaction boundaries and restoration evidence.",
        "Release approval: clean build/tests; actual Staging verification; explicit Production promotion and pre-upgrade backup.",
    ]:
        paragraph(doc, text, style="List Bullet")
    table(doc, ["Owner", "Name / date", "Decision"], [("Data owner", "Pending", "Pending"), ("Backend owner", "Pending", "Pending"), ("Operations / release owner", "Pending", "Pending")], [6, 5, 6.6])
    doc.add_page_break()
    doc.add_heading("Appendix A. Physical database dictionary", 1)
    paragraph(doc, "The following definitions are extracted from source, not inferred from the UI. ORM Column() options preserve type, nullability, defaults, FK and index evidence. Nullable/default behavior not stated explicitly follows the ORM, not an invented required-field rule.")
    for t in current["tables"]:
        doc.add_heading(t["name"], 2)
        paragraph(doc, t["source"])
        table(doc, ["Column", "Declared definition"], t["fields"].items(), [5.5, 12.1])
        paragraph(doc, "Constraints: " + (t["constraints"] or "No table-level unique constraint declared."))
    seen = set()
    for entry in current["sql_definitions"]:
        match = re.search(r"CREATE TABLE(?: IF NOT EXISTS)?\s+(\w+)", entry["sql"], re.I)
        if not match or match[1] in seen or match[1] in {t["name"] for t in current["tables"]}:
            continue
        name = match[1]
        seen.add(name)
        doc.add_heading(name, 2)
        paragraph(doc, entry["source"])
        with sqlite3.connect(":memory:") as conn:
            conn.execute(entry["sql"])
            fields = conn.execute(f'PRAGMA table_info("{name}")').fetchall()
        table(doc, ["Column", "Type", "Required / PK / default"], [(r[1], r[2], f"notnull={r[3]}, pk={r[5]}, default={r[4]}") for r in fields], [5, 3, 9.6])
        if name == "users":
            table(doc, ["Additional migrated column", "Definition"], [("username", "TEXT DEFAULT ''; unique nonempty lower(username) index"), ("port_cd", "INTEGER"), ("country", "TEXT DEFAULT ''"), ("employee_id", "TEXT DEFAULT ''")], [6, 11.6])
            paragraph(doc, "password_salt/password_hash are credential material. Never export values to this document or operational CSVs. Configuration JSON may contain provisioning secrets and is not a public data contract.")
    doc.add_heading("Non-relational stores", 2)
    paragraph(doc, "auth_users.json: user provisioning configuration, not the live users table. qmo_manual_resources.json: legacy per-port/date/shift row overrides. QMO raw exports: lanes and board CSVs. Generated newsletter ZIPs are report artifacts, not a new source-of-truth table. Runtime values and credentials are deliberately excluded.")
    doc.add_heading("Appendix B. Accepted source aliases / QMO CSV columns", 1)
    for identifier, mappings in current["input_contracts"].items():
        doc.add_heading(identifier.rsplit(":", 1)[-1], 2)
        paragraph(doc, identifier.split(":")[0])
        table(doc, ["Canonical field / dataset", "Accepted names / mapping"], [(key, ", ".join(value) if isinstance(value, (list, tuple)) else value) for key, value in mappings.items()], [5.5, 12.1])
    doc.add_heading("Appendix C. API models and routes", 1)
    paragraph(doc, "These are transport contracts, not physical database tables. Field defaults and Pydantic constraints are preserved verbatim. Models are not proof that every endpoint uses every declared field.")
    for model in current["api_models"]:
        doc.add_heading(model["name"], 2)
        table(doc, ["Field", "Type", "Default / validation"], [(name, value["type"], value["default"]) for name, value in model["fields"].items()], [5, 5, 7.6])
    table(doc, ["Method", "Route", "Handler"], [(r["method"], r["path"], r["handler"]) for r in current["routes"]], [2, 9, 6.6])
    doc.add_heading("Appendix D. Supplied producer files: verified headers", 1)
    evidence_path = ROOT / "docs/schema/producer-sample-audit.json"
    if evidence_path.exists():
        evidence = json.loads(evidence_path.read_text(encoding="utf-8"))
        paragraph(doc, "Read-only inspection of the six files supplied on 21 September 2026. SAMPLE/MINI files do not establish completeness or uniqueness of the full producer export. No source rows or credentials are embedded in this document.")
        for source in evidence:
            doc.add_heading(source["file"], 2)
            paragraph(doc, f"Rows: {source['rows']}; encoding: {source['encoding']}; classified as: {source['detected_schema']}")
            table(doc, ["Source column", "Missing values in supplied file"], [(name, source["nulls"].get(name, 0)) for name in source["columns"]], [12, 5.6])
            if "storage_verification" in source:
                paragraph(doc, "Isolated SQLite import/retry evidence: " + json.dumps(source["storage_verification"]))
            if "parser_error" in source:
                paragraph(doc, "Verification failure: " + source["parser_error"])
        paragraph(doc, "Hourly actual timestamps carry no timezone offset; confirm Riyadh time with the producer. Anomaly ACTUAL/GAP_PCT/Z_ACTUAL are legitimately absent in sampled future rows: do not substitute zero. No stable anomaly/event identifier or producer revision timestamp is supplied. Agree correction/cancellation identity before implementing those workflows.")
    doc.add_heading("Appendix E. Activation on the deployment device", 1)
    paragraph(doc, "تُنفَّذ الخطوات التالية مرة واحدة على الجهاز الثاني من PowerShell بصلاحية المسؤول وبحساب Windows نفسه الذي يصل إلى المجلد المشترك. لا يحتاج الجهاز إلى Git أو Python أو متصفح؛ الحزمة تُستخرج من صورة الباك إند المنشورة.", True)
    table(doc, ["Step", "Command / check", "Expected result"], [
        ("1. Disable registry pollers", "Get-ScheduledTask | Where-Object TaskName -like 'Rased Deploy*' | Disable-ScheduledTask", "No poller can replace the pinned images."),
        ("2. Extract automation", "docker pull raneemalan/rased-backend:v1.1.0; docker create --name rased-extract raneemalan/rased-backend:v1.1.0; docker cp rased-extract:/app/automation/. C:\\Rased\\automation\\; docker rm rased-extract", "C:\\Rased\\automation contains Install/Invoke/Update scripts."),
        ("3. Upgrade + backup + install", "& 'C:\\Rased\\automation\\Update-RasedSync.ps1' -StagingTag sha-<12 chars> -ProductionTag v1.1.0 -Compose '<path>\\deploy\\compose.gateway.yml' -EnvFile '<path>\\deploy\\.env.gateway'", "Volume ZIP backups per environment, both backends healthy with protocol rased-scheduled-ingestion-v1, edge route returns 401, task Rased-Data-Sync registered after entering Staging/Production admin logins and the Windows password."),
        ("4. Verify without writing", "& 'C:\\Rased\\automation\\Invoke-RasedSync.ps1' -CheckOnly", "One 'ready' log line per environment."),
        ("5. Observe", "Get-ScheduledTaskInfo -TaskName 'Rased-Data-Sync'; Get-Content 'C:\\Rased\\automation\\sync-*.jsonl' -Tail 20", "success / failed per dataset and environment; no credentials in logs."),
        ("6. Pause / rollback", "Disable-ScheduledTask -TaskName 'Rased-Data-Sync'; restore images and the volume backup from <compose dir>\\backups\\sync-<stamp>", "Runtime returns to the pre-upgrade state."),
    ], [3.6, 8.4, 5.6])
    paragraph(doc, "Schedule (Asia/Riyadh): daily 10:00 actuals and hourly actuals; Tuesday 20:00 daily forecast, hourly forecast and anomaly diagnostics; day 1 of each month 10:00 events. The task runs daily at 11:00 and Tuesday at 21:00, accepts a source modified no earlier than the previous period, never writes before 10:00, and re-runs only on failure (hourly, at most three times) without repeating an environment that already succeeded. Unchanged files are not re-imported.")
    doc.add_heading("Verification and remaining gates", 1)
    paragraph(doc, "History tests cover overlapping dates, independent ports/groups/hours, zero values, events, restart, identical retries, revisions, concurrent ingestion, stale confidence bands and rollback. All six supplied files undergo parsing, import and identical retry in disposable SQLite databases. API tests cover authorization, wrong-channel rejection, checksums, hourly preservation and missing future actuals. Actual shared-host activation, live database introspection and scheduled end-to-end verification remain deployment gates.")
    destination = ROOT / "docs/schema/Rased-Platform-Schema-v1.0.0.docx"
    doc.save(destination)
    print(destination)
    print(f"Tables: {len(current['tables'])}; API models: {len(current['api_models'])}; routes: {len(current['routes'])}")


if __name__ == "__main__":
    build()
