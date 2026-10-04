"""Roster screen contracts; API requests are intercepted, no saved data changes."""
import json
import os
import unittest
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect


class RosterStaffingBrowserTests(unittest.TestCase):
    def setUp(self):
        self.pw = sync_playwright().start()
        self.addCleanup(self.pw.stop)
        options = {'headless': True}
        if os.getenv('RASED_TEST_CHROMIUM'):
            options['executable_path'] = os.environ['RASED_TEST_CHROMIUM']
        self.browser = self.pw.chromium.launch(**options)
        self.addCleanup(self.browser.close)
        self.page = self.browser.new_page(viewport={'width': 1440, 'height': 1000})
        self.errors = []
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.base = os.getenv('RASED_TEST_URL', 'http://127.0.0.1:3000').rstrip('/')
        self.base_path = urlparse(self.base).path.rstrip('/')
        self.user = {'id': 'test-admin', 'email': 'admin@example.test', 'name': 'Admin', 'role': 'admin', 'port_cd': None}
        self.page.add_init_script('localStorage.setItem("rased.auth.token", "test");localStorage.setItem("rased.auth.user", '+json.dumps(json.dumps(self.user))+');')
        self.total, self.generated, self.calls = 42, False, []
        self.productivity = 30
        self.group_pattern = "inherit"
        self.shift_counts = [10, 7, 6]
        self.empty = False
        self.extra_port = False
        self.rest_ordinal_grid = False
        self.cycle = {'portName': 'Al Raqee', 'workDays': 12, 'restDays': 6}
        self.page.route('**/api/**', self.api)

    def api(self, route):
        request = route.request
        path = urlparse(request.url).path
        self.calls.append((path, request.method, request.post_data))
        body = {}
        if path.endswith('/auth/me'):
            body = self.user
        elif path.endswith('/qmo/scenarios'):
            body = [{'id': 1, 'is_baseline': True, 'has_results': False}]
        elif path.endswith('/port-config'):
            body = [{'id': 1, 'portName': 'Al Raqee', 'laneType': 'Passenger', 'direction': 'Arrival', 'typeTrack': 'Common', 'stage': 'Inspection', 'stagePct': 1, 'numLanes': 4, 'processTimeSec': 120, 'maxWaitMin': 15, 'lanesPerEmployee': 1, 'employeeRole': 'Inspector'}]
        elif path.endswith('/employees'):
            body = [{'id': 1, 'portName': 'Al Raqee', 'laneType': 'Passenger', 'employeeRole': 'Inspector', 'shift1': 10, 'shift2': 7, 'shift3': 6}]
        elif '/forecast-dates/' in path:
            body = ['2026-09-17']
        elif path.endswith('/roster-rules'):
            body = [{'id': 1, 'employeeId': 1, 'portName': 'Al Raqee', 'laneType': 'Passenger', 'jobFamily': 'Inspector', 'shift1Min': self.shift_counts[0], 'shift2Min': self.shift_counts[1], 'shift3Min': self.shift_counts[2], 'totalEmployees': self.total, 'productivityPerHour': self.productivity, 'peakShift': 2, 'peakShiftSource': 'volume', 'rotationPattern': self.group_pattern}]
        elif '/roster-rules/' in path and request.method == 'PATCH':
            self.group_pattern = request.post_data_json['rotation_pattern']
            self.generated = False
            body = {}
        elif '/baseline-employees/' in path:
            data = request.post_data_json
            self.total = data['total_employees']
            self.productivity = data['productivity_per_hour']
            self.shift_counts = [data['shift_1'], data['shift_2'], data['shift_3']]
            self.generated = False
            body = {'id': 1, 'cleared_assignments': 1260, 'cleared_results': 0}
        elif path.endswith('/roster-port-settings'):
            if request.method == 'PATCH':
                data = request.post_data_json
                self.cycle.update(workDays=data['work_days'], restDays=data['rest_days'], rotationPattern=data.get('rotation_pattern', 'fixed'), cycleStartDate=data.get('cycle_start_date', '2026-01-01'))
                self.generated = False
            body = self.cycle
        elif path.endswith('/roster/import'):
            saved = parse_qs(urlparse(request.url).query).get('preview') == ['false']
            body = {'portName': 'Al Raqee', 'workDays': 10, 'restDays': 5, 'saved': saved, 'rows': [{'port_name': 'Al Raqee', 'lane_type': 'Passenger', 'job_family': 'Inspector', 'shift_1_min': 6, 'shift_2_min': 4, 'shift_3_min': 2, 'total_employees': 20, 'productivity_per_hour': 40}]}
            if saved:
                self.total, self.productivity, self.shift_counts = 20, 40, [6, 4, 2]
                self.cycle.update(workDays=10, restDays=5)
        elif path.endswith('/roster/generate'):
            self.generated = True
            body = {'portName': 'Al Raqee', 'month': '2026-09', 'rulesProcessed': 1, 'assignmentsCreated': 1260, 'warnings': []}
        elif path.endswith('/roster'):
            body = {'portName': 'Al Raqee', 'month': '2026-09', 'days': ['2026-09-17'], 'shiftHours': {'1': {'start': 7, 'end': 15}, '2': {'start': 15, 'end': 23}, '3': {'start': 23, 'end': 7}}, 'rows': [], 'warnings': [], 'dailySummary': []}
            if self.rest_ordinal_grid:
                days = [f'2026-02-{day:02d}' for day in range(1, 9)]
                body.update(days=days, rows=[{
                    'ruleId': 1, 'employeeCode': 'Inspector-Passenger Emp1',
                    'jobFamily': 'Inspector', 'laneType': 'Passenger',
                    'assignedShift': 1,
                    'cells': {day: 'REST' for day in days},
                    # The visible month begins in the middle of a 12-day rest
                    # block; labels must come from the backend, not local scan.
                    'restDayOrdinals': {day: index + 5 for index, day in enumerate(days)},
                }])
            if self.generated:
                body['rows'] = [{'ruleId': 1, 'employeeCode': 'Inspector-Passenger Emp1', 'jobFamily': 'Inspector', 'laneType': 'Passenger', 'assignedShift': 1, 'cells': {'2026-09-17': 'D'}}]
                body['dailySummary'] = [{'ruleId': 1, 'laneType': 'Passenger', 'jobFamily': 'Inspector', 'date': '2026-09-17', 'totalEmployees': 42, 'resting': 14, 'available': 28, 'minimum': 23, 'surplus': 5, 'shortage': 0}]
        if path.endswith('/roster-rules'):
            if self.extra_port:
                body.append({**body[0], 'id': 2, 'portName': 'Al Khafji'})
            selected = parse_qs(urlparse(request.url).query).get('port_name', [None])[0]
            if selected:
                body = [row for row in body if row['portName'] == selected]
            if self.empty:
                body = []
        route.fulfill(json=body)

    def open_roster(self):
        self.page.goto(self.base + '/roster')
        self.page.get_by_role('button', name='English', exact=True).click()
        self.roster = self.page.locator('.qmo-roster-table')
        expect(self.roster.get_by_role('heading', name='1. Review employee staffing — Al Raqee')).to_be_visible()
        expect(self.roster.get_by_role('cell', name='42' if self.total else 'Not uploaded', exact=True).first).to_be_visible()

    def test_single_readonly_table_cycle_and_daily_summary(self):
        self.open_roster()
        expect(self.page.locator('.qmo-admin-details')).to_have_count(0)
        self.assertFalse(any('/scenarios' in call[0] for call in self.calls))
        self.page.set_viewport_size({'width': 1920, 'height': 1080})
        header = self.page.locator('.qmo-header').bounding_box()
        panel = self.page.locator('.qmo-roster-section').bounding_box()
        self.assertAlmostEqual(header['x'], panel['x'], delta=1)
        self.assertAlmostEqual(header['width'], panel['width'], delta=1)
        expect(self.roster.get_by_role('cell', name='30', exact=True)).to_be_visible()
        expect(self.roster.locator('tbody input')).to_have_count(0)
        expect(self.roster.locator('input[type=file]')).to_have_count(1)
        expect(self.roster.get_by_role('columnheader', name='Minimum — Shift 1', exact=True)).to_have_count(1)
        work = self.roster.get_by_label('Consecutive work days', exact=True)
        save = self.roster.get_by_role('button', name='Save work pattern')
        work.fill('1.5')
        expect(save).to_be_disabled()
        work.fill('10')
        save.click()
        expect(self.roster.get_by_text('Saved pattern: 10/6')).to_be_visible()
        self.roster.get_by_role('button', name='Generate roster', exact=True).click()
        expect(self.roster.get_by_text('Daily coverage summary', exact=False)).to_be_visible()
        expect(self.roster.get_by_role('cell', name='28', exact=True)).to_be_visible()
        generated = [call for call in self.calls if call[0].endswith('/roster/generate')]
        self.assertEqual(len(generated), 1)
        self.assertIn(generated[0][2], (None, 'null', '{}'))
        self.assertFalse(self.errors)
        self.roster.screenshot(path='/tmp/rased-roster-en.png')
        self.page.get_by_role('button', name='العربية', exact=True).click()
        expect(self.page.locator('main.qmo-page')).to_have_attribute('dir', 'rtl')
        self.page.set_viewport_size({'width': 390, 'height': 844})
        expect(self.roster.get_by_role('button', name='توليد الجدول', exact=True)).to_be_visible()
        self.roster.screenshot(path='/tmp/rased-roster-ar-mobile.png')

    def test_rest_labels_use_authoritative_non_six_cross_month_ordinals(self):
        self.rest_ordinal_grid = True
        self.cycle['restDays'] = 12
        self.open_roster()
        labels = self.roster.locator('.qmo-roster-grid tbody tr').filter(has_text='Inspector-Passenger Emp1').locator('td.qmo-roster-cell-rest')
        expect(labels).to_have_count(8)
        self.assertEqual(labels.all_text_contents(), [str(value) for value in range(5, 13)])
        self.assertFalse(self.errors)

    def test_unknown_total_requires_upload(self):
        self.total = None
        self.generated = True  # Saved legacy results must not look current.
        self.open_roster()
        expect(self.roster.get_by_role('button', name='Generate roster', exact=True)).to_be_disabled()
        expect(self.roster.get_by_role('alert')).to_contain_text('Total Employees')
        expect(self.roster.locator('.qmo-roster-grid')).to_have_count(0)
        expect(self.roster.get_by_role('button', name='Export to Excel')).to_have_count(0)
        expect(self.roster.get_by_role('button', name='Load CSV on this page')).to_be_visible()
        self.assertFalse(self.errors)

    def test_employee_template_has_required_total_column(self):
        self.page.goto(self.base + '/admin')
        self.page.locator('.rased-admin-qmo-details > summary').click()
        button = self.page.get_by_role('button', name='تنزيل نموذج الموظفين CSV').or_(self.page.get_by_role('button', name='Download employee CSV template'))
        with self.page.expect_download() as info:
            button.click()
        content = Path(info.value.path()).read_text(encoding='utf-8-sig')
        self.assertIn('Shift 3,Total Employees,Productivity per Hour', content)
        self.assertIn('10,7,6,42,30', content)

    def test_qmo_links_to_roster_without_embedding_it(self):
        self.page.goto(self.base + '/qmo')
        self.page.get_by_role('button', name='English', exact=True).click()
        link = self.page.get_by_role('link', name='Shift roster', exact=True)
        expect(link).to_have_attribute('href', self.base_path + '/roster?port=Al%20Raqee')
        expect(self.page.locator('.qmo-roster-table')).to_have_count(0)
        link.click()
        expect(self.page.get_by_role('heading', name='Shift roster', exact=True)).to_be_visible()
        expect(self.page.locator('.qmo-roster-table')).to_be_visible()

    def test_port_user_can_open_roster_without_a_scenario(self):
        self.user.update(role='operator', port_cd=35)
        self.page.goto(self.base + '/roster?port=OtherPort')
        self.page.get_by_role('button', name='English', exact=True).click()
        expect(self.page.get_by_role('heading', name='1. Review employee staffing — Al Raqee')).to_be_visible()
        expect(self.page.locator('.qmo-port-field select')).to_have_count(0)
        expect(self.page.get_by_label('Consecutive work days', exact=True)).to_be_disabled()
        expect(self.page.get_by_role('button', name='Edit', exact=True)).to_have_count(0)
        expect(self.page.get_by_role('button', name='Generate roster', exact=True)).to_be_enabled()
        self.assertFalse(any('/scenarios' in call[0] for call in self.calls))

    def test_empty_employee_data_has_upload_action(self):
        self.empty = True
        self.page.goto(self.base + '/roster')
        self.page.get_by_role('button', name='English', exact=True).click()
        expect(self.page.get_by_role('heading', name='No employee staffing to schedule')).to_be_visible()
        expect(self.page.get_by_role('link', name='Upload employee CSV')).to_have_attribute('href', self.base_path + '/admin#qmo-resources')
        expect(self.page.locator('.qmo-roster-table')).to_have_count(0)

    def test_admin_port_selection_survives_refresh(self):
        self.extra_port = True
        self.page.goto(self.base + '/roster?port=Al%20Raqee')
        self.page.get_by_role('button', name='English', exact=True).click()
        select = self.page.get_by_label('Selected port', exact=True)
        expect(select).to_have_value('Al Raqee')
        select.select_option('Al Khafji')
        expect(self.page.get_by_role('heading', name='1. Review employee staffing — Al Khafji')).to_be_visible()
        self.page.reload()
        self.page.get_by_role('button', name='English', exact=True).click()
        expect(self.page.get_by_role('heading', name='1. Review employee staffing — Al Khafji')).to_be_visible()
        expect(self.page.locator('.qmo-port-field select')).to_have_value('Al Khafji')

    def test_roster_requires_login(self):
        page = self.browser.new_page()
        page.goto(self.base + '/roster')
        page.wait_for_url('**/login**')
        expect(page.locator('.qmo-roster-table')).to_have_count(0)
        page.close()

    def test_admin_can_edit_productivity_and_total_from_ui(self):
        self.open_roster()
        self.roster.get_by_role('button', name='Edit', exact=True).click()
        expect(self.roster.get_by_role('button', name='Generate roster', exact=True)).to_be_disabled()
        total = self.roster.get_by_label('Total employees — Passenger / Inspector', exact=True)
        productivity = self.roster.get_by_label('Productivity/hr — Passenger / Inspector', exact=True)
        save = self.roster.get_by_role('button', name='Save staffing', exact=True)
        total.fill('22')
        expect(save).to_be_disabled()
        total.fill('45')
        productivity.fill('0')
        expect(save).to_be_disabled()
        productivity.fill('35')
        save.click()
        staffing_row = self.roster.locator('tbody tr').filter(has_text='Inspector').first
        expect(staffing_row.locator('td').nth(5)).to_have_text('45')
        expect(staffing_row.locator('td').nth(6)).to_have_text('35')
        expect(self.roster.locator('tbody input')).to_have_count(0)
        expect(self.roster.get_by_role('button', name='Generate roster', exact=True)).to_be_enabled()
        updates = [call for call in self.calls if '/baseline-employees/' in call[0]]
        self.assertEqual(len(updates), 1)
        self.assertEqual(json.loads(updates[0][2]), {'shift_1': 10, 'shift_2': 7, 'shift_3': 6, 'total_employees': 45, 'productivity_per_hour': 35})
        self.page.reload()
        self.page.get_by_role('button', name='English', exact=True).click()
        staffing_row = self.roster.locator('tbody tr').filter(has_text='Inspector').first
        expect(staffing_row.locator('td').nth(6)).to_have_text('35')
        self.assertFalse(self.errors)

    def test_missing_total_can_be_completed_without_csv(self):
        self.total = None
        self.open_roster()
        self.roster.get_by_role('button', name='Edit', exact=True).click()
        self.roster.get_by_label('Total employees — Passenger / Inspector', exact=True).fill('42')
        self.roster.get_by_role('button', name='Save staffing', exact=True).click()
        expect(self.roster.get_by_role('alert')).to_have_count(0)
        expect(self.roster.get_by_role('button', name='Generate roster', exact=True)).to_be_enabled()

    def test_cancel_edit_preserves_saved_data(self):
        self.open_roster()
        self.roster.get_by_role('button', name='Edit', exact=True).click()
        self.roster.get_by_label('Productivity/hr — Passenger / Inspector', exact=True).fill('100')
        self.roster.get_by_role('button', name='Cancel', exact=True).click()
        expect(self.roster.get_by_role('cell', name='30', exact=True)).to_be_visible()
        self.assertFalse(any('/baseline-employees/' in call[0] for call in self.calls))


    def test_csv_preview_save_on_same_page(self):
        self.open_roster()
        self.roster.locator('input[type=file]').set_input_files({'name': 'roster.csv', 'mimeType': 'text/csv', 'buffer': b'test'})
        expect(self.roster.get_by_text('Unsaved CSV preview:', exact=False)).to_be_visible()
        expect(self.roster.get_by_role('cell', name='20', exact=True)).to_be_visible()
        expect(self.roster.get_by_role('button', name='Generate roster', exact=True)).to_be_disabled()
        self.assertEqual(self.total, 42)
        self.roster.get_by_role('button', name='Save CSV changes').click()
        expect(self.roster.get_by_role('button', name='Generate roster', exact=True)).to_be_enabled()
        expect(self.roster.get_by_text('Saved pattern: 10/5')).to_be_visible()
        self.assertEqual(self.total, 20)
        self.assertFalse(self.errors)

    def test_csv_discard_restores_saved_values(self):
        self.open_roster()
        self.roster.locator('input[type=file]').set_input_files({'name': 'roster.csv', 'mimeType': 'text/csv', 'buffer': b'test'})
        self.roster.get_by_role('button', name='Discard CSV preview').click()
        expect(self.roster.get_by_role('cell', name='42', exact=True)).to_be_visible()
        expect(self.roster.get_by_text('Saved pattern: 12/6')).to_be_visible()
        self.assertEqual(self.total, 42)


    def test_rotation_and_reference_date_persist(self):
        self.open_roster()
        self.roster.get_by_label('Shift pattern', exact=True).select_option('rotate_after_rest')
        self.roster.get_by_label('Cycle reference date', exact=True).fill('2026-08-01')
        expect(self.roster.get_by_role('button', name='Generate roster', exact=True)).to_be_disabled()
        self.roster.get_by_role('button', name='Save work pattern').click()
        expect(self.roster.get_by_role('button', name='Generate roster', exact=True)).to_be_enabled()
        self.page.reload()
        self.page.get_by_role('button', name='English', exact=True).click()
        expect(self.roster.get_by_label('Shift pattern', exact=True)).to_have_value('rotate_after_rest')
        expect(self.roster.get_by_label('Cycle reference date', exact=True)).to_have_value('2026-08-01')


    def test_group_pattern_can_override_port_default(self):
        self.open_roster()
        field = self.roster.get_by_label('Group pattern — Passenger / Inspector', exact=True)
        field.select_option('fixed')
        expect(field).to_be_enabled()
        expect(field).to_have_value('fixed')
        self.page.reload()
        self.page.get_by_role('button', name='English', exact=True).click()
        expect(field).to_have_value('fixed')
        self.assertEqual(self.group_pattern, 'fixed')
