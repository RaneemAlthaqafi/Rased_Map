"""Port-scoped roster CSV preview and atomic employee/settings update."""
import csv
import io

from . import service
from .models import Employee, QMORosterAssignment, QMORosterPortSettings, QMORosterRule
from .resource_upload import EMPLOYEE_COLUMNS, parse_csv

ROSTER_COLUMNS = [*EMPLOYEE_COLUMNS, 'Work Days', 'Rest Days']


def import_roster_csv(content: bytes, port_name: str, *, preview: bool = True) -> dict:
    try:
        reader = csv.reader(io.StringIO(content.decode('utf-8-sig')), strict=True)
        header = [value.strip() for value in next(reader)]
        if len(set(header)) != len(header) or set(header) != set(ROSTER_COLUMNS):
            raise ValueError('Roster CSV requires exactly: ' + ', '.join(ROSTER_COLUMNS))
        records = []
        for index, values in enumerate(reader, 2):
            if not values or all(not value.strip() for value in values):
                continue
            if len(values) != len(header):
                raise ValueError(f'Roster CSV row {index}: incorrect number of fields')
            records.append(dict(zip(header, [value.strip() for value in values])))
    except (UnicodeError, StopIteration, csv.Error) as exc:
        raise ValueError('Invalid or empty UTF-8 roster CSV') from exc
    if not records:
        raise ValueError('Roster CSV contains no employee rows')
    cycles = set()
    for index, record in enumerate(records, 2):
        if record['Port Name'] != port_name:
            raise ValueError(f'Row {index}: Port Name must match selected port {port_name}')
        cycle = []
        for field in ('Work Days', 'Rest Days'):
            value = record[field]
            if not value.isdecimal() or not 1 <= int(value) <= 365:
                raise ValueError(f'Row {index}: {field} must be a whole number between 1 and 365')
            cycle.append(int(value))
        cycles.add(tuple(cycle))
    if len(cycles) != 1:
        raise ValueError('Work Days and Rest Days must be the same on every row for this port')
    work, rest = cycles.pop()
    stream = io.StringIO()
    writer = csv.DictWriter(stream, fieldnames=list(EMPLOYEE_COLUMNS), extrasaction='ignore')
    writer.writeheader()
    writer.writerows(records)
    rows = parse_csv(stream.getvalue().encode(), 'real_employee')
    session = service.get_session()
    try:
        baseline = service.get_or_create_baseline(session)
        employees = {(e.lane_type, e.employee_role): e for e in session.query(Employee).filter_by(scenario_id=baseline.id, port_name=port_name)}
        for row in rows:
            if (row['lane_type'], row['job_family']) not in employees:
                raise ValueError(f"Employee group not found for selected port: {row['lane_type']} / {row['job_family']}. Add new groups through Admin first.")
        result = {'portName': port_name, 'workDays': work, 'restDays': rest, 'rows': rows, 'saved': False}
        if preview:
            return result
        for row in rows:
            employee = employees[row['lane_type'], row['job_family']]
            employee.shift_1, employee.shift_2, employee.shift_3 = (row[f'shift_{i}_min'] for i in (1, 2, 3))
            employee.total_employees = row['total_employees']
            employee.productivity_per_hour = row['productivity_per_hour']
            rule = session.query(QMORosterRule).filter_by(port_name=port_name, lane_type=row['lane_type'], job_family=row['job_family']).first()
            if rule is None:
                rule = QMORosterRule(port_name=port_name, lane_type=row['lane_type'], job_family=row['job_family'])
                session.add(rule)
            rule.productivity_per_hour = row['productivity_per_hour']
            rule.peak_shift, _ = service._derive_peak_shift(session, port_name, row['lane_type'], employee.shift_1, employee.shift_2, employee.shift_3)
        settings = session.query(QMORosterPortSettings).filter_by(port_name=port_name).first()
        if settings is None:
            settings = QMORosterPortSettings(port_name=port_name)
            session.add(settings)
        settings.work_days, settings.rest_days = work, rest
        result['cleared_results'] = service._clear_results(session, scenario_id=baseline.id, port_name=port_name)
        result['cleared_assignments'] = session.query(QMORosterAssignment).filter_by(port_name=port_name).delete(synchronize_session=False)
        session.commit()
        return {**result, 'saved': True}
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
