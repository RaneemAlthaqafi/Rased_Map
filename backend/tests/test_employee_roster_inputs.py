"""Upload facts, independent employee pools, and persisted roster coverage."""
import csv
import io
from types import SimpleNamespace

import pytest
import pandas as pd
from sqlalchemy import text

from app.services import data_store
from app.services.qmo import roster, service
from app.services.qmo.models import Employee, Scenario, QMORosterRule, create_all_tables, get_engine, get_session_factory
from app.services.qmo.resource_upload import EMPLOYEE_COLUMNS, PORT_COLUMNS, parse_csv, replace_resources, update_baseline_employee


def csv_data(columns, rows):
    stream = io.StringIO()
    writer = csv.writer(stream)
    writer.writerow(columns)
    writer.writerows(rows)
    return stream.getvalue().encode('utf-8-sig')


@pytest.fixture
def database(tmp_path, monkeypatch):
    engine = get_engine(str(tmp_path / 'roster.db'))
    create_all_tables(engine)
    factory = get_session_factory(engine)
    monkeypatch.setattr(service, 'get_session', factory)
    monkeypatch.setattr(data_store, '_df', pd.DataFrame([
        {'PORT_CD': 35, 'GROUP': group, 'DATE_STR': f'2026-09-{day:02d}',
         'HOUR': hour, 'PREDICT_HOUR': 30}
        for day in range(1, 31) for hour in range(24) for group in (1, 2)
    ]))
    yield factory
    engine.dispose()


def upload():
    return replace_resources(
        csv_data(PORT_COLUMNS, [['Al Raqee', 'Passenger', 'Arrival', 'Common', 'Inspection', 100, 4, 120, 15, 1, 'Inspector']]),
        csv_data(EMPLOYEE_COLUMNS, [['Al Raqee', 'Passenger', 'Inspector', 10, 7, 6, 42, 30]]),
    )


@pytest.mark.parametrize('index,value', [(3, -1), (3, 1.5), (3, '6%'), (6, 22), (6, 42.5), (6, 'NaN'), (6, 'inf'), (6, ''), (7, 0), (1, 'Trucks')])
def test_reject_invalid_employee_fields(index, value):
    row = ['Al Raqee', 'Passenger', 'Inspector', 10, 7, 6, 42, 30]
    row[index] = value
    with pytest.raises(ValueError):
        parse_csv(csv_data(EMPLOYEE_COLUMNS, [row]), 'real_employee')


def test_reject_missing_unknown_and_duplicate_headers():
    row = ['Al Raqee', 'Passenger', 'Inspector', 10, 7, 6, 42, 30]
    for columns, values in [
        ([k for k in EMPLOYEE_COLUMNS if k != 'Total Employees'], row[:6] + row[7:]),
        (list(EMPLOYEE_COLUMNS) + ['Total'], row + [42]),
        (list(EMPLOYEE_COLUMNS) + ['Shift 1'], row + [10]),
    ]:
        with pytest.raises(ValueError):
            parse_csv(csv_data(columns, [values]), 'real_employee')
    with pytest.raises(ValueError, match='duplicate entry'):
        parse_csv(csv_data(EMPLOYEE_COLUMNS, [row, row]), 'real_employee')


def test_upload_drives_roster_and_preserves_total_in_scenario(database):
    result = upload()
    rows = service.list_roster_rules('Al Raqee')
    assert len(rows) == 1
    assert (rows[0]['shift1Min'], rows[0]['totalEmployees'], rows[0]['productivityPerHour']) == (10, 42, 30)
    scenario = service.create_scenario(owner_user_id='test', port_cd=35, port_name='Al Raqee')
    with database() as session:
        employee = session.query(Employee).filter_by(scenario_id=scenario['id']).one()
        assert employee.total_employees == 42
    generated = service.generate_roster('Al Raqee', '2026-09')
    grid = service.get_roster_grid('Al Raqee', '2026-09')
    assert generated['assignmentsCreated'] == 42 * 30
    assert len(grid['rows']) == 42
    rest_ordinals = [
        row['restDayOrdinals'][day]
        for row in grid['rows']
        for day, code in row['cells'].items()
        if code == 'REST'
    ]
    assert set(rest_ordinals) == set(range(1, 7))
    assert generated['warnings'] == grid['warnings'] == []
    assert len(grid['dailySummary']) == 30
    for day in grid['dailySummary']:
        assert day['totalEmployees'] == day['resting'] + day['available'] == 42
        assert day['minimum'] == 6
        assert day['surplus'] == day['available'] - day['minimum']
    # Overriding coverage never changes the uploaded pool or baseline.
    service.generate_roster('Al Raqee', '2026-09', {rows[0]['id']: {'shift_1_min': 8}})
    assert len(service.get_roster_grid('Al Raqee', '2026-09')['rows']) == 42
    with database() as session:
        baseline = session.query(Employee).filter_by(scenario_id=result['baseline_id']).one()
        assert (baseline.shift_1, baseline.total_employees) == (10, 42)


def test_invalid_upload_is_atomic_and_checks_lane_role_pair(database):
    result = upload()
    for lane, total in [('Cargo', 42), ('Passenger', 22)]:
        with pytest.raises(ValueError):
            replace_resources(None, csv_data(EMPLOYEE_COLUMNS, [['Al Raqee', lane, 'Inspector', 10, 7, 6, total, 30]]))
    with database() as session:
        employee = session.query(Employee).filter_by(scenario_id=result['baseline_id']).one()
        assert employee.total_employees == 42
        assert employee.lane_type == 'Passenger'


def test_unknown_legacy_total_requires_upload(database):
    upload()
    with database() as session:
        session.query(Employee).update({'total_employees': None})
        session.commit()
    assert service.list_roster_rules('Al Raqee')[0]['totalEmployees'] is None
    with pytest.raises(ValueError, match='Total Employees'):
        service.generate_roster('Al Raqee', '2026-09')


def test_shortage_is_preserved_after_reload(database, monkeypatch):
    upload()
    forecast = data_store.get_forecast_dataframe()
    forecast['PREDICT_HOUR'] = 180
    monkeypatch.setattr(data_store, '_df', forecast)
    with database() as session:
        session.query(Employee).update({'total_employees': 23})
        session.commit()
    generated = service.generate_roster('Al Raqee', '2026-09')
    grid = service.get_roster_grid('Al Raqee', '2026-09')
    assert len(grid['rows']) == 23
    assert generated['warnings']
    assert generated['warnings'] == grid['warnings']
    assert any(day['shortage'] > 0 for day in grid['dailySummary'])
    recalled = [row for row in grid['rows'] if row['recalledDays']]
    assert recalled
    assert any(row['overtimeDays'] for row in grid['rows'])
    assert all(row['recalledDays'] == row['compensatoryRestDays'] for row in recalled)
    assert all(row['restCompliance'] == 'balanced' for row in grid['rows'])
    assert all(row['maxConsecutiveWorkDays'] <= 12 for row in grid['rows'])


def test_overlap_v2_moves_only_working_surplus_without_ot_or_recall(database, monkeypatch):
    result = upload()
    with database() as session:
        employee = session.query(Employee).filter_by(scenario_id=result['baseline_id']).one()
        original_staffing = (
            employee.shift_1, employee.shift_2, employee.shift_3,
            employee.total_employees, employee.productivity_per_hour,
        )
    forecast = data_store.get_forecast_dataframe()
    forecast['PREDICT_HOUR'] = 30
    # A sharp early-morning peak requires flexible starts from surplus staff.
    forecast.loc[forecast['HOUR'].isin([5, 6]), 'PREDICT_HOUR'] = 600
    monkeypatch.setattr(data_store, '_df', forecast)

    generated = service.generate_roster('Al Raqee', '2026-09', version='overlap_v2')
    grid = service.get_roster_grid('Al Raqee', '2026-09')

    statuses = [status for row in grid['rows'] for status in row['cellStatuses'].values()]
    assert generated['version'] == grid['version'] == 'overlap_v2'
    assert all(day['shortage'] >= 0 and day['surplus'] >= 0 for day in grid['dailySummary'])
    assert any(status.startswith('OVERLAP:') for status in statuses)
    overlap_windows = [status for status in statuses if status.startswith('OVERLAP:')]
    assert all((int(status.split(':')[2]) - int(status.split(':')[1])) % 24 == 8
               for status in overlap_windows)
    overlap_employees = {
        row['employeeCode'] for row in grid['rows']
        if any(status.startswith('OVERLAP:') for status in row['cellStatuses'].values())
    }
    assert len(overlap_employees) > 1
    # An overlap day is always followed by at least one base-shift day.
    for row in grid['rows']:
        active_start = None
        consecutive = 0
        for day in grid['days']:
            if row['cells'][day] == 'REST':
                active_start = None
                consecutive = 0
                continue
            status = row['cellStatuses'].get(day)
            start = int(status.split(':')[1]) if status and status.startswith('OVERLAP:') else None
            if start is not None and active_start is not None:
                assert start == active_start
            if start is not None:
                active_start = start
                consecutive += 1
                assert consecutive <= roster.MAX_CONSECUTIVE_OVERLAP_DAYS
            else:
                active_start = None
                consecutive = 0
        worked_days = sum(row['cells'][day] != 'REST' for day in grid['days'])
        overlap_days = sum(status.startswith('OVERLAP:') for status in row['cellStatuses'].values())
        assert overlap_days <= max(1, int(worked_days * roster.MAX_OVERLAP_WORKDAY_SHARE))
    assert not any(status == 'RECALLED' or status == 'COMP_REST' or status.startswith('OVERTIME:') for status in statuses)
    assert all(row['recalledDays'] == row['compensatoryRestDays'] == row['overtimeDays'] == 0 for row in grid['rows'])
    with database() as session:
        employee = session.query(Employee).filter_by(scenario_id=result['baseline_id']).one()
        assert (
            employee.shift_1, employee.shift_2, employee.shift_3,
            employee.total_employees, employee.productivity_per_hour,
        ) == original_staffing
    # Overlap is metadata only: every underlying working/rest cell remains a
    # normal base-roster code and can be recovered by dropping cellStatuses.
    assert {code for row in grid['rows'] for code in row['cells'].values()} <= {'D', 'S', 'N', 'REST'}


def test_generate_blocks_without_complete_monthly_rased_forecast(database, monkeypatch):
    upload()
    monkeypatch.setattr(data_store, '_df', pd.DataFrame())
    with pytest.raises(ValueError, match='No Rased forecast data'):
        service.generate_roster('Al Raqee', '2026-09')


def test_generate_stops_at_last_contiguous_forecast_day(database, monkeypatch):
    upload()
    forecast = data_store.get_forecast_dataframe()
    monkeypatch.setattr(data_store, '_df', forecast[forecast['DATE_STR'] <= '2026-09-10'])
    generated = service.generate_roster('Al Raqee', '2026-09')
    grid = service.get_roster_grid('Al Raqee', '2026-09')
    assert generated['assignmentsCreated'] == 42 * 10
    assert grid['days'] == [f'2026-09-{day:02d}' for day in range(1, 11)]
    assert all(set(row['cells']) == set(grid['days']) for row in grid['rows'])


def test_work_cycle_validation_and_invalidation(database):
    upload()
    service.generate_roster('Al Raqee', '2026-09')
    for value in [0, -1, 1.5, True, 366]:
        with pytest.raises(ValueError):
            service.update_roster_port_settings('Al Raqee', {'work_days': value})
    assert len(service.get_roster_grid('Al Raqee', '2026-09')['rows']) == 42
    service.update_roster_port_settings('Al Raqee', {'work_days': 4, 'rest_days': 2})
    assert service.get_roster_grid('Al Raqee', '2026-09')['rows'] == []


def test_migration_keeps_unknown_pool_unknown_and_is_repeatable(tmp_path):
    engine = get_engine(str(tmp_path / 'old.db'))
    create_all_tables(engine)
    with engine.begin() as conn:
        conn.execute(text('ALTER TABLE employees DROP COLUMN total_employees'))
        conn.execute(text('ALTER TABLE employees DROP COLUMN productivity_per_hour'))
        conn.execute(text('ALTER TABLE qmo_roster_assignments DROP COLUMN required_staff'))
        conn.execute(text('INSERT INTO scenarios (id, is_baseline) VALUES (1, 1)'))
        conn.execute(text("INSERT INTO employees (scenario_id,port_name,lane_type,employee_role,shift_1,shift_2,shift_3) VALUES (1,'Al Raqee','Passenger','Inspector',10,7,6)"))
    create_all_tables(engine)
    create_all_tables(engine)
    with get_session_factory(engine)() as session:
        employee = session.query(Employee).one()
        assert employee.shift_1 == 10
        assert employee.total_employees is None
    engine.dispose()


def test_total_pool_rest_cycle_continues_between_months():
    rule = SimpleNamespace(id=1, job_family='Inspector', lane_type='Passenger', shift_1_min=10, shift_2_min=7, shift_3_min=6, total_employees=42, surplus_count=999, peak_shift=2)
    august = roster.generate_month(rule, '2026-08')
    september = roster.generate_month(rule, '2026-09')
    assert len({row.employee_code for row in september.rows}) == 42
    by_employee = {}
    for row in august.rows + september.rows:
        by_employee.setdefault(row.employee_code, []).append(row.code)
    for cells in by_employee.values():
        # A full interior work/rest run must remain 12/6 across the month boundary.
        runs = []
        for code in cells:
            working = code != 'REST'
            if runs and runs[-1][0] == working:
                runs[-1][1] += 1
            else:
                runs.append([working, 1])
        assert all(length == (12 if working else 6) for working, length in runs[1:-1])


def test_migration_recovers_only_matching_legacy_baseline_productivity(tmp_path):
    engine = get_engine(str(tmp_path / 'legacy-productivity.db'))
    create_all_tables(engine)
    factory = get_session_factory(engine)
    with factory() as session:
        baseline = Scenario(is_baseline=True)
        scenario = Scenario(is_baseline=False)
        session.add_all([baseline, scenario])
        session.flush()
        for sid, port, lane, value in [
            (baseline.id, 'Al Raqee', 'Passenger', None),
            (baseline.id, 'Al Raqee', 'Cargo', 45),
            (baseline.id, 'Al Khafji', 'Passenger', None),
            (scenario.id, 'Al Raqee', 'Passenger', None),
        ]:
            session.add(Employee(scenario_id=sid, port_name=port, lane_type=lane,
                                 employee_role='Inspector', shift_1=6, shift_2=4, shift_3=2,
                                 productivity_per_hour=value))
        session.add_all([
            QMORosterRule(port_name='Al Raqee', lane_type='Passenger', job_family='Inspector', productivity_per_hour=30),
            QMORosterRule(port_name='Al Raqee', lane_type='Cargo', job_family='Inspector', productivity_per_hour=60),
        ])
        session.commit()
        baseline_id, scenario_id = baseline.id, scenario.id
    create_all_tables(engine)
    create_all_tables(engine)
    with factory() as session:
        rows = {(e.scenario_id, e.port_name, e.lane_type): e for e in session.query(Employee).all()}
        assert rows[baseline_id, 'Al Raqee', 'Passenger'].productivity_per_hour == 30
        assert rows[baseline_id, 'Al Raqee', 'Cargo'].productivity_per_hour == 45
        assert rows[baseline_id, 'Al Khafji', 'Passenger'].productivity_per_hour is None
        assert rows[scenario_id, 'Al Raqee', 'Passenger'].productivity_per_hour is None
        assert all(row.total_employees is None for row in rows.values())
    engine.dispose()


def test_ui_edit_updates_employee_and_invalidates_saved_roster(database):
    result = upload()
    scenario = service.create_scenario(owner_user_id='owner', port_cd=35, port_name='Al Raqee')
    service.generate_roster('Al Raqee', '2026-09')
    row = service.list_roster_rules('Al Raqee')[0]
    result = update_baseline_employee(row['employeeId'], {
        'shift_1': 10, 'shift_2': 8, 'shift_3': 6,
        'total_employees': 45, 'productivity_per_hour': 35,
    })
    assert result['cleared_assignments'] == 42 * 30
    assert service.get_roster_grid('Al Raqee', '2026-09')['rows'] == []
    updated = service.list_roster_rules('Al Raqee')[0]
    assert (updated['shift2Min'], updated['totalEmployees'], updated['productivityPerHour']) == (8, 45, 35)
    with database() as session:
        copy = session.query(Employee).filter_by(scenario_id=scenario['id']).one()
        assert (copy.shift_2, copy.total_employees, copy.productivity_per_hour) == (7, 42, 30)
    service.generate_roster('Al Raqee', '2026-09')
    assert len(service.get_roster_grid('Al Raqee', '2026-09')['rows']) == 45


@pytest.mark.parametrize('patch', [
    {'total_employees': 22}, {'shift_1': 1.5}, {'shift_2': -1},
    {'productivity_per_hour': 0}, {'total_employees': True}, {'employee_role': 'Other'},
])
def test_ui_edit_shares_csv_validation_and_is_atomic(database, patch):
    upload()
    row = service.list_roster_rules('Al Raqee')[0]
    values = {'shift_1': 10, 'shift_2': 7, 'shift_3': 6, 'total_employees': 42, 'productivity_per_hour': 30}
    with pytest.raises(ValueError):
        update_baseline_employee(row['employeeId'], {**values, **patch})
    assert service.list_roster_rules('Al Raqee')[0] == row

from app.services.qmo.roster_upload import ROSTER_COLUMNS, import_roster_csv


def roster_csv(**changes):
    record = dict(zip(ROSTER_COLUMNS, ['Al Raqee', 'Passenger', 'Inspector', 6, 4, 2, 20, 35, 12, 6]))
    record.update(changes)
    return csv_data(ROSTER_COLUMNS, [[record[k] for k in ROSTER_COLUMNS]])


def test_roster_csv_preview_save_and_generate(database):
    upload()
    before = service.list_roster_rules('Al Raqee')
    assert not import_roster_csv(roster_csv(), 'Al Raqee')['saved']
    assert service.list_roster_rules('Al Raqee') == before
    assert import_roster_csv(roster_csv(), 'Al Raqee', preview=False)['saved']
    row = service.list_roster_rules('Al Raqee')[0]
    assert (row['totalEmployees'], row['productivityPerHour'], row['shift1Min']) == (20, 35, 6)
    service.generate_roster('Al Raqee', '2026-09')
    assert len(service.get_roster_grid('Al Raqee', '2026-09')['rows']) == 20


@pytest.mark.parametrize('changes', [
    {'Port Name': 'Al Khafji'}, {'Employee Roles': 'Unknown'},
    {'Work Days': 0}, {'Rest Days': 1.5}, {'Total Employees': 11},
    {'Productivity per Hour': 0}, {'Shift 1': -1},
])
def test_roster_csv_rejects_invalid_without_mutation(database, changes):
    upload()
    before = service.list_roster_rules('Al Raqee')
    with pytest.raises(ValueError):
        import_roster_csv(roster_csv(**changes), 'Al Raqee', preview=False)
    assert service.list_roster_rules('Al Raqee') == before


def test_roster_csv_rolls_back_employee_when_save_fails(database, monkeypatch):
    upload()
    before = service.list_roster_rules('Al Raqee')
    def fail(*args, **kwargs):
        raise RuntimeError('simulated failure')
    monkeypatch.setattr(service, '_clear_results', fail)
    with pytest.raises(RuntimeError):
        import_roster_csv(roster_csv(), 'Al Raqee', preview=False)
    assert service.list_roster_rules('Al Raqee') == before


def test_legacy_rule_productivity_edit_uses_employee_authority(database):
    upload()
    row = service.list_roster_rules('Al Raqee')[0]
    updated = service.update_roster_rule(row['id'], {'productivity_per_hour': 40})
    assert updated['totalEmployees'] == 42
    assert updated['productivityPerHour'] == 40
    assert service.list_roster_rules('Al Raqee')[0]['productivityPerHour'] == 40
    with database() as session:
        assert session.query(Employee).one().productivity_per_hour == 40
    with pytest.raises(ValueError):
        service.update_roster_rule(row['id'], {'productivity_per_hour': float('nan')})
    assert service.list_roster_rules('Al Raqee')[0]['productivityPerHour'] == 40


def test_daily_shortage_does_not_hide_uncovered_shift_with_other_shift_surplus(database, monkeypatch):
    upload()
    forecast = data_store.get_forecast_dataframe()
    forecast.loc[forecast['HOUR'].between(15, 22), 'PREDICT_HOUR'] = 240
    monkeypatch.setattr(data_store, '_df', forecast)
    service.update_roster_port_settings('Al Raqee', {'rotation_pattern':'rotate_after_rest'})
    generated = service.generate_roster('Al Raqee', '2026-09')
    grid = service.get_roster_grid('Al Raqee', '2026-09')
    assert grid['warnings']
    for day in grid['dailySummary']:
        gaps = sum(w['gap'] for w in grid['warnings'] if w['date'] == day['date'])
        assert day['shortage'] == gaps
        assert day['available'] - day['minimum'] == day['surplus'] - day['shortage']
    assert sorted(generated['warnings'], key=lambda w:(w['date'],w['shift'])) == sorted(grid['warnings'], key=lambda w:(w['date'],w['shift']))
