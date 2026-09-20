#!/usr/bin/env python3
"""Run an isolated complete example and compare original/current QMO outputs.

Uses a read-only backup of the local uploaded dataset. Workforce totals come
from the explicit synthetic roster CSV; never modifies the user's database.
Run with backend/.venv/bin/python scripts/verify_qmo_roster_example.py.
"""
from pathlib import Path
import os, sys, tempfile, sqlite3, subprocess, types, json, logging
ROOT = Path(__file__).resolve().parents[1]
OUT = Path(tempfile.mkdtemp(prefix='rased-verification-'))
os.environ['RASED_DATA_DIR'] = str(OUT)
os.environ['QMO_SEED_DB_PATH'] = str(OUT / 'no-seed.db')
sys.path.insert(0, str(ROOT / 'backend'))
import pandas as pd
import numpy as np
from openpyxl import load_workbook
from io import BytesIO
from app.services import data_store, peak_hours
from app.services.qmo import service, engine, qmo_real_config as current
from app.services.qmo.models import create_all_tables, get_engine, get_session_factory, Employee, QMOLanes
from app.services.qmo.roster_upload import import_roster_csv
from app.services.qmo.roster_export import build_roster_xlsx
logging.disable(logging.CRITICAL)
source = ROOT / 'data/local-flow/rased.sqlite3'
with sqlite3.connect(f'file:{source}?mode=ro', uri=True) as src, sqlite3.connect(OUT / 'rased.sqlite3') as dst:
    src.backup(dst)
db = get_engine(str(OUT / 'rased.sqlite3'))
create_all_tables(db)
factory = get_session_factory(db)
service.get_session = factory
data_store.initialize_from_database()
baseline = service.latest_baseline_id()
port = 'Al Raqee'
report = {'source':str(source), 'output_directory':str(OUT), 'data_note':'Existing uploaded forecast; explicit synthetic workforce totals (20 per group). Not a certified operational roster.', 'port':port,'month':'2026-09','source_database_modified':False}
report['forecast_rows_for_port'] = int((data_store.get_forecast_dataframe()['PORT_CD'] == 35).sum())
# CSV preview/save and atomic validation using actual application services.
before = service.list_roster_rules(port)
content = (ROOT / 'data/simulated/roster_35.csv').read_bytes()
assert not import_roster_csv(content,port)['saved']
assert service.list_roster_rules(port) == before
assert import_roster_csv(content,port,preview=False)['saved']
after = service.list_roster_rules(port)
assert len(after) == 4 and all(r['totalEmployees']==20 for r in after)
try:
    import_roster_csv(content.replace(b'Al Raqee',b'Al Khafji'),port,preview=False)
    raise AssertionError('Wrong port accepted')
except ValueError:
    pass
assert service.list_roster_rules(port) == after
report['csv_preview_save_and_invalid_upload'] = 'passed'
current.load_config(str(service.CONFIG_PATH))
with factory() as session:
    raw = engine._volume_to_df(session,port)
    ports = engine._port_config_to_df(session,baseline,port)
    staff = engine._employees_to_df(session,baseline,port)

def calculate_lanes(module):
    module.load_config(str(service.CONFIG_PATH))
    compatible = raw.copy()
    if module.__name__ == "comparison_origin_staging":
        compatible["DATE"] = pd.to_datetime(compatible["DATE"]).dt.strftime("%d-%b-%y")
    volume = module.load_volume_from_df(compatible)
    lanes = module.enrich_sustained_peak(module.compute_lanes_and_manpower(ports.copy(),staff.copy(),volume))
    keys = [module.PORT_COL,module.LANE_TYPE_COL,module.DIRECTION_COL,'Type/Track',module.STAGE_COL,'date','hour']
    return lanes.sort_values(keys).reset_index(drop=True)

now = calculate_lanes(current)
report['qmo_comparison'] = {}
report['comparison_adapter'] = 'Legacy engines receive identical dates formatted as DD-Mon-YY, which staging requires.'
for ref in ('origin/staging','ef88ba0'):
    text = subprocess.check_output(['git','show',f'{ref}:backend/app/services/qmo/qmo_real_config.py'],cwd=ROOT,text=True)
    module = types.ModuleType('comparison_'+ref.replace('/','_'))
    module.__file__ = str(ROOT/'backend/app/services/qmo/qmo_real_config.py')
    exec(compile(text,module.__file__,'exec'),module.__dict__)
    old = calculate_lanes(module)
    assert len(old)==len(now)
    metrics = {}
    for col in ['peak_factor','ideal_lanes','lanes_to_open','employees_assigned','vehicles_to_wait','sustained_peak','suggested_extra_staff']:
        if col not in old or col not in now: continue
        if pd.api.types.is_numeric_dtype(old[col]):
            delta = (old[col]-now[col]).abs().fillna(0)
            metrics[col]={'different_rows':int((delta > 1e-9).sum()),'max_absolute_difference':float(delta.max())}
        else:
            metrics[col]={'different_rows':int((old[col].fillna('')!=now[col].fillna('')).sum())}
    report['qmo_comparison'][ref]={'rows':len(now),'metrics':metrics}
# Actual full pipeline, including persisted lane/daily/shift metrics.
report['qmo_calculation'] = service.calculate(baseline,port_name=port)
# Match identical Map and QMO stream factors on the loaded data.
max_error = 0.0
checked = 0
for group in (1,2):
    for date in sorted(raw['DATE'].unique()):
        hourly = data_store.get_hourly_forecast(port_cd=35,group=group,date=str(date))
        factors = peak_hours.compute_peak_factors({r['hour']:r['predicted'] for r in hourly})
        direction = current.GROUP_DIR_MAP[group] if hasattr(current,'GROUP_DIR_MAP') else ('Arrival' if group == 1 else 'Departure')
        selected = now[(now[current.LANE_TYPE_COL]=='Passenger') & (now[current.DIRECTION_COL]==direction) & (now['date'].astype(str)==str(date))]
        for _, row in selected.iterrows():
            max_error=max(max_error,abs(row['peak_factor']-factors[int(row['hour'])]))
            checked+=1
assert checked and max_error < 1e-9
report['map_qmo_peak_comparison']={'checked_lane_rows':checked,'max_absolute_error':max_error}
# Full month, pool limits, exact coverage arithmetic, idempotency, export.
for pattern in ('fixed','rotate_after_rest'):
    service.update_roster_port_settings(port, {'work_days':12,'rest_days':6,'rotation_pattern':pattern,'cycle_start_date':'2026-08-01'})
    generated = service.generate_roster(port,'2026-09')
    grid = service.get_roster_grid(port,'2026-09')
    assert len(grid['rows'])==80 and len(grid['days'])==30
    assert all(len(row['cells'])==30 for row in grid['rows'])
    assert generated['assignmentsCreated']==2400
    for day in grid['dailySummary']:
        assert day['totalEmployees']==20
        assert day['resting']+day['available']==20
        assert day['available']-day['minimum']==day['surplus']-day['shortage']
        assert day['shortage']==sum(w['gap'] for w in grid['warnings'] if w['date']==day['date'] and w['ruleId']==day['ruleId'])
    service.generate_roster(port,'2026-09')
    assert service.get_roster_grid(port,'2026-09')==grid
    workbook = build_roster_xlsx(grid=grid,port_name=port,month='2026-09',lang='ar')
    load_workbook(BytesIO(workbook))
    (OUT/f'roster-{pattern}.xlsx').write_bytes(workbook)
    report[pattern]={'employees':80,'assignments':2400,'coverage_warning_count':len(grid['warnings']),'total_daily_gap':sum(d['shortage'] for d in grid['dailySummary']),'excel_bytes':len(workbook),'repeat_generation_identical':True}
report['peak_shifts']=[{'lane':r['laneType'],'role':r['jobFamily'],'shift':r['peakShift']} for r in service.list_roster_rules(port)]
# UI-equivalent save: invalidate results but preserve independent scenario snapshots.
scenario = service.create_scenario(owner_user_id='verification',port_cd=35,port_name=port)
from app.services.qmo.resource_upload import update_baseline_employee
row=service.list_roster_rules(port)[0]
update_baseline_employee(row['employeeId'],{'shift_1':6,'shift_2':4,'shift_3':2,'total_employees':21,'productivity_per_hour':35})
assert service.get_roster_grid(port,'2026-09')['rows']==[]
with factory() as session:
    assert session.query(QMOLanes).filter_by(scenario_id=baseline,port_name=port).count()==0
    assert all(e.total_employees==20 for e in session.query(Employee).filter_by(scenario_id=scenario['id']))
report['edit_invalidation_and_scenario_isolation']='passed'
(OUT/'report.json').write_text(json.dumps(report,indent=2,default=str)+'\n')
print(json.dumps(report,indent=2,default=str),flush=True)
