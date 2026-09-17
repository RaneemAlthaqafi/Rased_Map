"""HTTP permission matrix and persisted baseline/scenario lifecycle."""
import csv
import io
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.router import router
from app.services.qmo import service
from app.services.qmo.models import Employee, PortConfig, Scenario, create_all_tables, get_engine, get_session_factory
from app.services.qmo.resource_upload import EMPLOYEE_COLUMNS, PORT_COLUMNS


def csv_file(columns, rows):
    stream = io.StringIO()
    writer = csv.writer(stream)
    writer.writerow(columns)
    writer.writerows(rows)
    return stream.getvalue().encode()


@pytest.fixture
def flow(tmp_path, monkeypatch):
    engine = get_engine(str(tmp_path / 'flow.db'))
    create_all_tables(engine)
    factory = get_session_factory(engine)
    monkeypatch.setattr(service, 'get_session', factory)
    with factory() as session:
        baseline = Scenario(is_baseline=True)
        session.add(baseline)
        session.flush()
        baseline_id = baseline.id
        for name in ('Al Raqee', 'Al Khafji'):
            session.add(PortConfig(scenario_id=baseline_id, port_name=name, lane_type='Passenger', direction='Arrival', type_track='Common', stage='Registration', stage_pct=1, num_lanes=4, process_time_sec=60, max_wait_min=15, lanes_per_employee=1, employee_role='Inspector'))
            session.add(Employee(scenario_id=baseline_id, port_name=name, lane_type='Passenger', employee_role='Inspector', shift_1=10, shift_2=10, shift_3=10))
        session.commit()
    own = service.create_scenario(owner_user_id='owner', port_cd=35, port_name='Al Raqee')['id']
    other = service.create_scenario(owner_user_id='other', port_cd=35, port_name='Al Raqee')['id']
    wrong_port = service.create_scenario(owner_user_id='owner', port_cd=44, port_name='Al Khafji')['id']
    app = FastAPI()

    @app.middleware('http')
    async def identity(request, call_next):
        role = request.headers.get('x-test-role')
        if role:
            request.state.current_user = SimpleNamespace(id='admin' if role == 'admin' else 'owner', role=role, port_cd=None if role == 'admin' else 35)
        return await call_next(request)

    app.include_router(router)
    with TestClient(app) as client:
        yield SimpleNamespace(client=client, factory=factory, ids={'baseline': baseline_id, 'own': own, 'other': other, 'wrong_port': wrong_port})
    engine.dispose()


# Each entry is an independently asserted policy decision at the HTTP boundary.
# Baseline is read-only now (confirmed business decision: baseline data
# changes only via an explicit admin file upload, never direct edits) --
# admin+baseline staff/capacity are no longer 200. staff=403 (blocked at
# the router -- admins have no direct-edit path at all now); capacity=400
# (PortConfig's baseline_only=True still lets admin+baseline through the
# router, same as always, but the service layer now rejects it).
@pytest.mark.parametrize('role,target,read,staff,capacity,calculate', [
    ('admin', 'baseline', 200, 403, 400, 200),
    ('admin', 'own', 200, 403, 403, 403),
    ('operator', 'baseline', 403, 403, 403, 403),
    ('operator', 'own', 200, 200, 403, 200),
    ('operator', 'other', 403, 403, 403, 403),
    ('operator', 'wrong_port', 403, 403, 403, 403),
    ('manager', 'own', 200, 200, 403, 200),
    ('manager', 'other', 403, 403, 403, 403),
    (None, 'baseline', 401, 401, 401, 401),
])
def test_permission_matrix(flow, monkeypatch, role, target, read, staff, capacity, calculate):
    sid = flow.ids[target]
    headers = {'x-test-role': role} if role else {}
    with flow.factory() as session:
        employee = session.query(Employee).filter_by(scenario_id=sid).first().id
        config = session.query(PortConfig).filter_by(scenario_id=sid).first().id
    calls = []
    monkeypatch.setattr(service, 'calculate', lambda scenario_id, **kw: calls.append((scenario_id, kw)) or {'scenario_id': scenario_id})
    root = f'/api/qmo/scenarios/{sid}'
    assert flow.client.get(root + '/employees', headers=headers).status_code == read
    assert flow.client.get(root + '/port-config', headers=headers).status_code == read
    assert flow.client.patch(root + f'/employees/{employee}', headers=headers, json={'shift_1': 15}).status_code == staff
    assert flow.client.patch(root + f'/port-config/{config}', headers=headers, json={'num_lanes': 6}).status_code == capacity
    assert flow.client.post(root + '/calculate', headers=headers, params={'date': '2026-03-18'}).status_code == calculate
    assert len(calls) == (1 if calculate == 200 else 0)
    if calls:
        assert calls[0][1] == {'port_name': None if role == 'admin' else 'Al Raqee', 'date': '2026-03-18'}
    with flow.factory() as session:
        assert session.get(Employee, employee).shift_1 == (15 if staff == 200 else 10)
        assert session.get(PortConfig, config).num_lanes == (6 if capacity == 200 else 4)


@pytest.mark.parametrize('role,status', [('admin',403),('operator',200),('manager',200),(None,401)])
def test_create_scenario_permissions(flow, role, status):
    headers = {'x-test-role':role} if role else {}
    with flow.factory() as session:
        before = session.query(Scenario).count()
    response = flow.client.post('/api/qmo/scenarios', headers=headers)
    assert response.status_code == status
    with flow.factory() as session:
        assert session.query(Scenario).count() == before + (status == 200)
        if status == 200:
            scenario = session.get(Scenario, response.json()['id'])
            assert (scenario.owner_user_id, scenario.port_cd) == ('owner',35)
            rows = session.query(Employee).filter_by(scenario_id=scenario.id).all()
            assert [(r.port_name,r.shift_1) for r in rows] == [('Al Raqee',10)]


@pytest.mark.parametrize('role,status', [('admin',200),('operator',403),('manager',403),(None,401)])
def test_upload_permissions_and_port_scoped_replacement(flow, role, status):
    employee = csv_file(EMPLOYEE_COLUMNS, [['Al Raqee','Passenger','Inspector',22,23,24,104,20]])
    port = csv_file(PORT_COLUMNS, [['Al Raqee','Passenger','Arrival','Common','Registration',1,8,60,15,1,'Inspector']])
    response = flow.client.post('/api/upload/qmo-resources', headers={'x-test-role':role} if role else {}, files={'real_port':('port.csv',port,'text/csv'),'real_employee':('employee.csv',employee,'text/csv')})
    assert response.status_code == status
    with flow.factory() as session:
        # Both uploads replace only the ports mentioned; other ports survive.
        ports = session.query(PortConfig).filter_by(scenario_id=flow.ids['baseline']).all()
        assert len(ports) == 2
        assert next(p for p in ports if p.port_name == 'Al Raqee').num_lanes == (8 if status == 200 else 4)
        raqee = session.query(Employee).filter_by(scenario_id=flow.ids['baseline'], port_name='Al Raqee').one()
        khafji = session.query(Employee).filter_by(scenario_id=flow.ids['baseline'], port_name='Al Khafji').one()
        assert raqee.shift_1 == (22 if status == 200 else 10)
        assert khafji.shift_1 == 10
        assert session.query(Employee).filter_by(scenario_id=flow.ids['own']).one().shift_1 == 10
        assert session.query(PortConfig).filter_by(scenario_id=flow.ids['own']).one().num_lanes == 4


def test_old_scenario_keeps_values_new_scenario_inherits_edits_and_upload(flow):
    baseline = flow.ids['baseline']
    # Baseline changes only via upload now (confirmed decision) -- not
    # service.update_employee/update_port_config, which are for what-if
    # scenarios only (baseline is read-only there, see service.py).
    port = csv_file(PORT_COLUMNS, [['Al Raqee', 'Passenger', 'Arrival', 'Common', 'Registration', 1, 6, 60, 15, 1, 'Inspector']])
    employee = csv_file(EMPLOYEE_COLUMNS, [['Al Raqee', 'Passenger', 'Inspector', 15, 15, 15, 68, 20]])
    resp = flow.client.post(
        '/api/upload/qmo-resources', headers={'x-test-role': 'admin'},
        files={'real_port': ('port.csv', port, 'text/csv'), 'real_employee': ('employee.csv', employee, 'text/csv')},
    )
    assert resp.status_code == 200, resp.text
    new = service.create_scenario(owner_user_id='owner',port_cd=35,port_name='Al Raqee')['id']
    with flow.factory() as session:
        assert session.query(Employee).filter_by(scenario_id=flow.ids['own']).one().shift_1 == 10
        assert session.query(PortConfig).filter_by(scenario_id=flow.ids['own']).one().num_lanes == 4
        assert session.query(Employee).filter_by(scenario_id=new).one().shift_1 == 15
        assert session.query(PortConfig).filter_by(scenario_id=new).one().num_lanes == 6
        eid = session.query(Employee).filter_by(scenario_id=new).one().id
    service.update_employee(new,eid,{'shift_1':7})
    replacement = csv_file(EMPLOYEE_COLUMNS,[['Al Raqee','Passenger','Inspector',20,20,20,90,20]])
    response = flow.client.post('/api/upload/qmo-resources',headers={'x-test-role':'admin'},files={'real_employee':('employee.csv',replacement,'text/csv')})
    assert response.status_code == 200
    newest = service.create_scenario(owner_user_id='owner',port_cd=35,port_name='Al Raqee')['id']
    with flow.factory() as session:
        for sid,expected in [(baseline,20),(flow.ids['own'],10),(new,7),(newest,20)]:
            assert session.query(Employee).filter_by(scenario_id=sid,port_name='Al Raqee').one().shift_1 == expected
        assert session.query(PortConfig).filter_by(scenario_id=newest).one().num_lanes == 6


def test_recalculation_preserves_saved_baseline_edits_and_scenario_inputs(flow, monkeypatch):
    import pandas as pd
    from app.services import data_store

    # Volume now comes from the canonical table data_store reads (shared
    # with Map/roster) -- no more QMO-specific volume_predictions snapshot.
    live_rows = [
        dict(PORT_CD=35, PORT_NAME='Al Raqee', GROUP=1, DATE_STR='2026-03-18', HOUR=hour, TOTAL_PREDICT=20.0, TRAN_TYPE_NAME='Common')
        for hour in range(24)
    ]
    monkeypatch.setattr(data_store, '_df', pd.DataFrame(live_rows))

    baseline = flow.ids['baseline']
    # Baseline changes only via upload now -- see the note in
    # test_old_scenario_keeps_values_new_scenario_inherits_edits_and_upload.
    port = csv_file(PORT_COLUMNS, [['Al Raqee', 'Passenger', 'Arrival', 'Common', 'Registration', 1, 6, 60, 15, 1, 'Inspector']])
    employee_csv = csv_file(EMPLOYEE_COLUMNS, [['Al Raqee', 'Passenger', 'Inspector', 15, 15, 15, 68, 20]])
    resp = flow.client.post(
        '/api/upload/qmo-resources', headers={'x-test-role': 'admin'},
        files={'real_port': ('port.csv', port, 'text/csv'), 'real_employee': ('employee.csv', employee_csv, 'text/csv')},
    )
    assert resp.status_code == 200, resp.text
    with flow.factory() as session:
        employee = session.query(Employee).filter_by(scenario_id=baseline,port_name='Al Raqee').one().id
        config = session.query(PortConfig).filter_by(scenario_id=baseline,port_name='Al Raqee').one().id
    for _ in range(2):
        result = service.calculate(baseline,port_name='Al Raqee',date='2026-03-18')
        assert result['lanes_rows'] > 0
        assert result['shift_summary_rows'] > 0
        with flow.factory() as session:
            assert session.get(Employee,employee).shift_1 == 15
            assert session.get(PortConfig,config).num_lanes == 6
            assert session.query(Employee).filter_by(scenario_id=flow.ids['own']).one().shift_1 == 10
    result = service.calculate(flow.ids['own'],port_name='Al Raqee',date='2026-03-18')
    assert result['lanes_rows'] > 0
    with flow.factory() as session:
        assert session.get(Employee,employee).shift_1 == 15
        assert session.query(Employee).filter_by(scenario_id=flow.ids['own']).one().shift_1 == 10


@pytest.mark.parametrize('role', ['operator','manager'])
def test_staff_row_id_cannot_escape_owned_scenario(flow, role):
    with flow.factory() as session:
        row = session.query(Employee).filter_by(scenario_id=flow.ids['other']).one()
        employee_id = row.id
    response = flow.client.patch(f"/api/qmo/scenarios/{flow.ids['own']}/employees/{employee_id}",headers={'x-test-role':role},json={'shift_1':99})
    assert response.status_code == 400
    with flow.factory() as session:
        assert session.get(Employee,employee_id).shift_1 == 10


@pytest.mark.parametrize('role,expected', [('admin',{'baseline','own','other','wrong_port'}),('operator',{'own','wrong_port'}),('manager',{'own','wrong_port'}),(None,None)])
def test_scenario_listing_permissions(flow,role,expected):
    response = flow.client.get('/api/qmo/scenarios',headers={'x-test-role':role} if role else {})
    if expected is None:
        assert response.status_code == 401
    else:
        assert response.status_code == 200
        assert {s['id'] for s in response.json()} == {flow.ids[key] for key in expected}


def test_admin_selected_port_calculation_scope(flow,monkeypatch):
    calls = []
    monkeypatch.setattr(service,'calculate',lambda sid,**kw: calls.append((sid,kw)) or {})
    response = flow.client.post(f"/api/qmo/scenarios/{flow.ids['baseline']}/calculate",headers={'x-test-role':'admin'},params={'port_cd':44,'date':'2026-03-18'})
    assert response.status_code == 200
    assert calls == [(flow.ids['baseline'],{'port_name':'Al Khafji','date':'2026-03-18'})]


@pytest.mark.parametrize('role,status', [('admin', 200), ('operator', 403), ('manager', 403), (None, 401)])
def test_roster_baseline_employee_edit_permissions(flow, role, status):
    with flow.factory() as session:
        employee_id = session.query(Employee).filter_by(scenario_id=flow.ids['baseline'], port_name='Al Raqee').one().id
    response = flow.client.patch(
        f'/api/qmo/baseline-employees/{employee_id}',
        headers={'x-test-role': role} if role else {},
        json={'shift_1': 10, 'shift_2': 10, 'shift_3': 10, 'total_employees': 45, 'productivity_per_hour': 30},
    )
    assert response.status_code == status, response.text
    with flow.factory() as session:
        employee = session.get(Employee, employee_id)
        assert employee.total_employees == (45 if role == 'admin' else None)


def test_roster_baseline_edit_cannot_modify_a_custom_scenario(flow):
    with flow.factory() as session:
        employee_id = session.query(Employee).filter_by(scenario_id=flow.ids['own']).first().id
    response = flow.client.patch(
        f'/api/qmo/baseline-employees/{employee_id}', headers={'x-test-role': 'admin'},
        json={'shift_1': 10, 'shift_2': 10, 'shift_3': 10, 'total_employees': 45, 'productivity_per_hour': 30},
    )
    assert response.status_code == 400
