import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd
from sqlalchemy.exc import SQLAlchemyError

from app.services.qmo import service
from app.services.qmo.models import (
    Employee, PortConfig, QMORosterRule, QMOShiftSummary, Scenario, create_all_tables, get_engine, get_session_factory,
)
from app.services.qmo.resource_upload import EMPLOYEE_COLUMNS, PORT_COLUMNS, parse_csv, replace_resources


def csv_bytes(columns, values):
    return pd.DataFrame(values, columns=columns).to_csv(index=False).encode()


class ResourceUploadTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.engine = get_engine(str(Path(self.temp.name) / 'test.db'))
        create_all_tables(self.engine)
        self.factory = get_session_factory(self.engine)
        self.patch = patch.object(service, 'get_session', self.factory)
        self.patch.start()
        self.port = csv_bytes(PORT_COLUMNS, [
            ['Port A', 'Cargo', 'Inbound', 'Track', 'Stage', '50%', 4, 30, 10, 2, 'Officer'],
            ['Port B', 'Cargo', 'Inbound', 'Track', 'Stage', '.5', 6, 30, 10, 2, 'Officer'],
        ])
        # The "employee" file's shift counts write to Employee (baseline,
        # the one source of truth for both QMO and the roster);
        # productivity_per_hour writes to QMORosterRule's extras. See
        # resource_upload.py's module docstring.
        self.employee = csv_bytes(EMPLOYEE_COLUMNS, [
            ['Port A', 'Cargo', 'Officer', 1, 2, 3, 12, 20],
            ['Port B', 'Cargo', 'Officer', 4, 5, 6, 24, 15],
        ])

    def tearDown(self):
        self.patch.stop()
        self.engine.dispose()
        self.temp.cleanup()

    def test_replace_writes_employee_headcounts_and_roster_extras(self):
        result = replace_resources(self.port, self.employee)
        with self.factory() as session:
            emps = session.query(Employee).filter(
                Employee.scenario_id == result['baseline_id']
            ).order_by(Employee.port_name).all()
            self.assertEqual(
                [(e.port_name, e.lane_type, e.shift_1, e.shift_2, e.shift_3) for e in emps],
                [('Port A', 'Cargo', 1, 2, 3), ('Port B', 'Cargo', 4, 5, 6)],
            )
            rules = session.query(QMORosterRule).order_by(QMORosterRule.port_name).all()
            self.assertEqual(
                [(r.port_name, r.productivity_per_hour) for r in rules],
                [('Port A', 20.0), ('Port B', 15.0)],
            )
            # QMORosterRule no longer stores shift counts at all.
            self.assertFalse(hasattr(rules[0], 'shift_1_min'))

    def test_replace_is_scoped_to_touched_ports_preserving_others(self):
        replace_resources(self.port, self.employee)
        with self.factory() as session:
            custom = Scenario(is_baseline=False)
            session.add(custom)
            session.flush()
            session.add(Employee(
                scenario_id=custom.id, port_name='Custom', lane_type='Cargo',
                employee_role='Officer', shift_1=9,
            ))
            session.commit()
        # Second upload only mentions Port A -- Port B's Employee row and
        # roster extras must survive untouched (no global wipe).
        replacement = csv_bytes(EMPLOYEE_COLUMNS, [['Port A', 'Cargo', 'Officer', 8, 8, 8, 36, 25]])
        result = replace_resources(None, replacement)
        with self.factory() as session:
            emps = {
                e.port_name: e for e in session.query(Employee).filter(
                    Employee.scenario_id == result['baseline_id']
                ).all()
            }
            self.assertEqual(emps['Port A'].shift_1, 8)
            self.assertEqual(emps['Port B'].shift_1, 4)
            rules = {r.port_name: r for r in session.query(QMORosterRule).all()}
            self.assertEqual(rules['Port A'].productivity_per_hour, 25.0)
            self.assertEqual(rules['Port B'].productivity_per_hour, 15.0)
            self.assertEqual(session.query(PortConfig).count(), 2)
            self.assertEqual(session.query(Employee).filter(Employee.port_name == 'Custom').count(), 1)

    def test_invalid_second_file_preserves_both_datasets(self):
        replace_resources(self.port, self.employee)
        with self.assertRaises(ValueError):
            replace_resources(self.port, b'wrong\n1\n')
        with self.factory() as session:
            self.assertEqual(session.query(PortConfig).count(), 2)
            self.assertEqual(session.query(QMORosterRule).count(), 2)
            self.assertEqual(session.query(Employee).count(), 2)

    def test_clears_persisted_baseline_results(self):
        result = replace_resources(self.port, self.employee)
        with self.factory() as session:
            session.add(QMOShiftSummary(
                scenario_id=result['baseline_id'], port_name='Port A', lane_type='Cargo',
                direction='Inbound', date='2026-09-09', shift='Shift 1',
            ))
            session.commit()
        result = replace_resources(None, self.employee)
        self.assertEqual(result['cleared_results'], 1)
        with self.factory() as session:
            self.assertEqual(session.query(QMOShiftSummary).count(), 0)

    def test_failure_rolls_back_deletes(self):
        replace_resources(self.port, self.employee)
        with patch.object(service, '_clear_results', side_effect=SQLAlchemyError('failure')):
            with self.assertRaises(SQLAlchemyError):
                replace_resources(self.port, self.employee)
        with self.factory() as session:
            self.assertEqual(session.query(PortConfig).count(), 2)
            self.assertEqual(session.query(QMORosterRule).count(), 2)
            self.assertEqual(session.query(Employee).count(), 2)

    def test_rejects_invalid_counts_empty_and_duplicate_rows(self):
        for count in ['-1', '1.5', 'NaN', 'inf', '']:
            with self.subTest(count=count), self.assertRaises(ValueError):
                parse_csv(csv_bytes(EMPLOYEE_COLUMNS, [['Port A', 'Cargo', 'Officer', count, 2, 3, 12, 20]]), 'real_employee')
        for content in [b'', csv_bytes(EMPLOYEE_COLUMNS, []), csv_bytes(EMPLOYEE_COLUMNS, [['A', 'Cargo', 'Officer', 1, 2, 3, 12, 20]] * 2)]:
            with self.assertRaises(ValueError):
                parse_csv(content, 'real_employee')
        self.assertEqual(parse_csv(self.port, 'real_port')[0]['stage_pct'], .5)

    def test_job_family_must_match_a_configured_employee_role(self):
        bad = csv_bytes(EMPLOYEE_COLUMNS, [['Port A', 'Cargo', 'Ghost Role', 1, 2, 3, 12, 20]])
        with self.assertRaises(ValueError):
            replace_resources(self.port, bad)
        with self.factory() as session:
            # Validation runs before any writes -- nothing committed.
            self.assertEqual(session.query(PortConfig).count(), 0)
            self.assertEqual(session.query(QMORosterRule).count(), 0)
            self.assertEqual(session.query(Employee).count(), 0)

    def test_capacity_upload_preserves_other_ports(self):
        replace_resources(self.port, self.employee)
        only_a = csv_bytes(PORT_COLUMNS, [['Port A', 'Cargo', 'Inbound', 'Track', 'Stage', '.5', 8, 30, 10, 2, 'Officer']])
        replace_resources(only_a, None)
        with self.factory() as session:
            rows = {r.port_name:r.num_lanes for r in session.query(PortConfig).all()}
            self.assertEqual(rows, {'Port A':8, 'Port B':6})


    def test_capacity_cannot_orphan_existing_employee_group(self):
        replace_resources(self.port, self.employee)
        changed = csv_bytes(PORT_COLUMNS, [['Port A', 'Cargo', 'Inbound', 'Track', 'Stage', '.5', 8, 30, 10, 2, 'Different Role']])
        with self.assertRaisesRegex(ValueError, 'employee group'):
            replace_resources(changed, None)
        with self.factory() as session:
            self.assertEqual(session.query(PortConfig).filter_by(port_name='Port A').one().employee_role, 'Officer')


if __name__ == '__main__':
    unittest.main()
