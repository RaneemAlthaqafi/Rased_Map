import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pandas as pd
from sqlalchemy.exc import SQLAlchemyError

from app.services.qmo import service
from app.services.qmo.models import Employee, PortConfig, QMOShiftSummary, Scenario, create_all_tables, get_engine, get_session_factory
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
            ['Port A', 'Trucks', 'Inbound', 'Track', 'Stage', '50%', 4, 30, 10, 2, 'Officer'],
            ['Port B', 'Trucks', 'Inbound', 'Track', 'Stage', '.5', 6, 30, 10, 2, 'Officer'],
        ])
        self.employee = csv_bytes(EMPLOYEE_COLUMNS, [['Port A', 'Officer', 1, 2, 3], ['Port B', 'Officer', 4, 5, 6]])

    def tearDown(self):
        self.patch.stop()
        self.engine.dispose()
        self.temp.cleanup()

    def test_replaces_all_ports_and_preserves_custom_scenarios(self):
        replace_resources(self.port, self.employee)
        with self.factory() as session:
            custom = Scenario(is_baseline=False)
            session.add(custom)
            session.flush()
            session.add(Employee(scenario_id=custom.id, port_name='Custom', employee_role='Officer', shift_1=9))
            session.commit()
        replacement = csv_bytes(EMPLOYEE_COLUMNS, [['Port C', 'Officer', 8, 8, 8]])
        result = replace_resources(None, replacement)
        with self.factory() as session:
            rows = session.query(Employee).filter(Employee.scenario_id == result['baseline_id']).all()
            self.assertEqual([(r.port_name, r.shift_1) for r in rows], [('Port C', 8)])
            self.assertEqual(session.query(PortConfig).count(), 2)
            self.assertEqual(session.query(Employee).filter(Employee.port_name == 'Custom').count(), 1)

    def test_invalid_second_file_preserves_both_datasets(self):
        replace_resources(self.port, self.employee)
        with self.assertRaises(ValueError):
            replace_resources(self.port, b'wrong\n1\n')
        with self.factory() as session:
            self.assertEqual(session.query(PortConfig).count(), 2)
            self.assertEqual(session.query(Employee).count(), 2)

    def test_clears_persisted_baseline_results(self):
        result = replace_resources(self.port, self.employee)
        with self.factory() as session:
            session.add(QMOShiftSummary(scenario_id=result['baseline_id'], port_name='Port A', lane_type='Trucks', direction='Inbound', date='2026-09-09', shift='Shift 1'))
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
            self.assertEqual(session.query(Employee).count(), 2)

    def test_rejects_invalid_counts_empty_and_duplicate_rows(self):
        for count in ['-1', '1.5', 'NaN', 'inf', '']:
            with self.subTest(count=count), self.assertRaises(ValueError):
                parse_csv(csv_bytes(EMPLOYEE_COLUMNS, [['Port A', 'Officer', count, 2, 3]]), 'real_employee')
        for content in [b'', csv_bytes(EMPLOYEE_COLUMNS, []), csv_bytes(EMPLOYEE_COLUMNS, [['A', 'Officer', 1, 2, 3]] * 2)]:
            with self.assertRaises(ValueError):
                parse_csv(content, 'real_employee')
        self.assertEqual(parse_csv(self.port, 'real_port')[0]['stage_pct'], .5)


if __name__ == '__main__':
    unittest.main()
