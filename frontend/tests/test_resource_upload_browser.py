"""Browser regression tests against a running frontend, with all API calls mocked.

Install tests/requirements-browser.txt and run from frontend:
    python -m playwright install chromium
    python -m unittest discover -s tests -p 'test_*_browser.py' -v

RASED_TEST_URL defaults to http://127.0.0.1:3000. Optional
RASED_TEST_CHROMIUM selects an existing Chromium executable.
These tests never upload to a real backend.
"""
import json
import os
from pathlib import Path
import re
import unittest
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect


class ResourceUploadBrowserTests(unittest.TestCase):
    def setUp(self):
        self.playwright = sync_playwright().start()
        self.addCleanup(self.playwright.stop)
        options = {'headless': True}
        if os.getenv('RASED_TEST_CHROMIUM'):
            options['executable_path'] = os.environ['RASED_TEST_CHROMIUM']
        self.browser = self.playwright.chromium.launch(**options)
        self.addCleanup(self.browser.close)
        self.page = self.browser.new_page()
        self.page_errors = []
        self.page.on('pageerror', lambda error: self.page_errors.append(str(error)))
        self.base = os.getenv('RASED_TEST_URL', 'http://127.0.0.1:3000').rstrip('/')
        self.uploads = []
        self.upload_status = 200
        self.hold_upload = False
        self.pending_upload = None
        self.qmo_reads = []
        self.qmo_scenarios = []
        user = {'id':'test-admin','email':'admin@example.test','name':'Test Admin','role':'admin','port_cd':None}
        self.user = user
        self.page.add_init_script('if (!localStorage.getItem("rased.auth.token")) localStorage.setItem("rased.auth.token", "browser-test-token"); if (!localStorage.getItem("rased.auth.user")) localStorage.setItem("rased.auth.user", '+json.dumps(json.dumps(user))+');')

        def api(route):
            path = urlparse(route.request.url).path
            body = {}
            status = 200
            if path.endswith('/api/auth/me'):
                body = user
            elif path.endswith('/api/qmo/scenarios'):
                body = self.qmo_scenarios
            elif '/api/qmo/scenarios/' in path:
                self.qmo_reads.append(path)
                body = []
            elif path.endswith('/api/health'):
                body = {'status':'ok','data_loaded':False,'rows':0}
            elif path.endswith('/api/upload/qmo-resources'):
                self.uploads.append(route.request)
                if self.hold_upload:
                    self.pending_upload = route
                    return
                status = self.upload_status
                body = {'baseline_id':1,'ports':['Al Raqee'],'port_config_rows':1,'employee_rows':1,'cleared_results':0} if status == 200 else {'detail':'Session expired' if status == 401 else 'Invalid CSV'}
            route.fulfill(status=status, json=body)

        self.page.route('**/api/**', api)
        self.page.goto(self.base + '/admin')
        expect(self.page.locator('#real-port')).to_be_visible()

    def check_qmo_role(self, role, expected_id):
        self.user['role'] = role
        self.user['port_cd'] = None if role == 'admin' else 35
        self.qmo_scenarios = [
            {'id':1,'is_baseline':True,'has_results':False},
            {'id':2,'is_baseline':False,'owner_user_id':'test-admin','port_cd':35,'has_results':False},
        ]
        # Both rows are deliberately returned to check frontend role filtering.
        self.page.evaluate('(user) => localStorage.setItem("rased.auth.user", JSON.stringify(user))',self.user)
        with self.page.expect_response('**/api/qmo/scenarios/' + str(expected_id) + '/port-config'):
            self.page.goto(self.base + '/qmo')
        self.assertTrue(self.qmo_reads)
        self.assertTrue(all('/scenarios/' + str(expected_id) + '/' in path for path in self.qmo_reads))

    def test_admin_qmo_screen_selects_only_baseline(self):
        self.check_qmo_role('admin',1)

    def test_port_user_qmo_screen_selects_only_custom_scenario(self):
        self.check_qmo_role('operator',2)

    def select_files(self):
        self.page.locator('#real-port').set_input_files({'name':'real_port.csv','mimeType':'text/csv','buffer':b'port-content'})
        self.page.locator('#real-employee').set_input_files({'name':'real_employee.csv','mimeType':'text/csv','buffer':b'employee-content'})

    def submit(self):
        self.upload_button().click()

    def upload_button(self):
        return self.page.get_by_role('button',name=re.compile('رفع واستبدال البيانات|Upload & overwrite defaults'))

    def upload_success(self):
        return self.page.get_by_role('status').filter(has_text=re.compile('تم تحديث الإعدادات|Defaults updated'))

    def test_upload_includes_auth_and_both_multipart_files(self):
        self.select_files()
        self.submit()
        expect(self.upload_success()).to_be_visible()
        self.assertEqual(len(self.uploads),1)
        request = self.uploads[0]
        self.assertEqual(request.headers.get('authorization'),'Bearer browser-test-token')
        self.assertIn('multipart/form-data; boundary=',request.headers['content-type'])
        body = request.post_data_buffer
        for value in [b'name="real_port"',b'name="real_employee"',b'port-content',b'employee-content']:
            self.assertIn(value,body)

    def test_expired_session_redirects_to_login(self):
        self.upload_status = 401
        self.select_files()
        self.submit()
        self.page.wait_for_url(self.base + '/login')

    def test_invalid_upload_displays_error_without_success(self):
        self.upload_status = 400
        self.select_files()
        self.submit()
        expect(self.page.get_by_role('alert').filter(has_text='Invalid CSV')).to_be_visible()
        expect(self.upload_success()).to_have_count(0)
        self.assertTrue(self.page.url.endswith('/admin'))

    def test_no_files_disables_upload_and_employee_only_is_supported(self):
        button = self.upload_button()
        expect(button).to_be_disabled()
        self.page.locator('#real-employee').set_input_files({'name':'employee.csv','mimeType':'text/csv','buffer':b'employee-only'})
        self.submit()
        expect(self.upload_success()).to_be_visible()
        body = self.uploads[0].post_data_buffer
        self.assertIn(b'name="real_employee"',body)
        self.assertNotIn(b'name="real_port"',body)

    def test_upload_is_under_qmo_with_responsive_arabic_layout(self):
        section = self.page.locator('section').filter(has=self.page.get_by_role('heading', name='5. Upload QMO Resource Status'))
        resource = section.locator('#qmo-resources')
        expect(resource).to_have_count(1)
        expect(resource).to_have_attribute('dir', 'rtl')
        expect(resource.get_by_role('heading', name='إعدادات السعة والموظفين')).to_be_visible()
        qmo_input = section.locator('[aria-label="Upload QMO resource plan"]')
        self.assertTrue(qmo_input.evaluate('(e) => !!(e.compareDocumentPosition(document.querySelector("#qmo-resources")) & Node.DOCUMENT_POSITION_FOLLOWING)'))
        long_name = 'real_port_' + 'all_ports_2026_' * 8 + '.csv'
        self.page.locator('#real-port').set_input_files({'name':long_name,'mimeType':'text/csv','buffer':b'port-content'})
        for width, height in [(1440, 900), (1920, 1080), (390, 844)]:
            with self.subTest(width=width):
                self.page.set_viewport_size({'width':width, 'height':height})
                resource.scroll_into_view_if_needed()
                self.page.evaluate('document.fonts.ready')
                fields = resource.locator('.rased-admin-qmo-picker')
                first, second = fields.nth(0).bounding_box(), fields.nth(1).bounding_box()
                self.assertGreaterEqual(first['height'], 44)
                if width > 640:
                    self.assertAlmostEqual(first['y'], second['y'], delta=1)
                    self.assertAlmostEqual(first['width'], second['width'], delta=1)
                    self.assertAlmostEqual(first['height'], second['height'], delta=1)
                else:
                    self.assertGreater(second['y'], first['y'] + first['height'])
                self.assertLessEqual(resource.evaluate('(e) => e.scrollWidth - e.clientWidth'), 1)
                if os.getenv('RASED_TEST_SCREENSHOTS'):
                    output = Path(os.environ['RASED_TEST_SCREENSHOTS'])
                    output.mkdir(parents=True, exist_ok=True)
                    section.screenshot(path=str(output / f'qmo-upload-ar-{width}.png'))
        self.page.locator('#real-port').focus()
        self.assertEqual(self.page.locator('.rased-admin-qmo-picker').first.evaluate('(e) => getComputedStyle(e).outlineStyle'), 'solid')
        resource.get_by_text('متطلبات الملفات', exact=True).click()
        expect(resource.locator('details')).to_have_attribute('open', '')
        self.assertLessEqual(resource.evaluate('(e) => e.scrollWidth - e.clientWidth'), 1)
        self.assertEqual(self.page_errors, [])

    def test_language_follows_existing_provider(self):
        self.page.get_by_role('link', name='QMO Manager').click()
        self.page.get_by_role('button', name='English', exact=True).click()
        self.page.go_back()
        resource = self.page.locator('#qmo-resources')
        expect(resource).to_have_attribute('dir', 'ltr')
        expect(resource.get_by_role('heading', name='Port Capacity & Employee Defaults')).to_be_visible()
        expect(self.page.locator('#real-port')).to_have_accessible_name('Port capacity and processing times')
        if os.getenv('RASED_TEST_SCREENSHOTS'):
            output = Path(os.environ['RASED_TEST_SCREENSHOTS'])
            output.mkdir(parents=True, exist_ok=True)
            resource.screenshot(path=str(output / 'qmo-upload-en.png'))

    def test_invalid_extension_never_sends_a_request(self):
        self.page.locator('#real-port').set_input_files({'name':'wrong.txt','mimeType':'text/plain','buffer':b'not-csv'})
        self.submit()
        expect(self.page.locator('#qmo-resources').get_by_role('alert')).to_contain_text('CSV')
        self.assertEqual(self.uploads, [])

    def test_upload_locks_inputs_until_response(self):
        self.hold_upload = True
        self.select_files()
        self.submit()
        expect(self.page.get_by_role('button', name='جارٍ الرفع...')).to_be_disabled()
        expect(self.page.locator('#real-port')).to_be_disabled()
        expect(self.page.locator('#real-employee')).to_be_disabled()
        self.assertEqual(len(self.uploads), 1)
        self.pending_upload.fulfill(status=200, json={'baseline_id':1,'ports':['Al Raqee'],'port_config_rows':1,'employee_rows':1,'cleared_results':0})
        expect(self.upload_success()).to_be_visible()
        expect(self.page.locator('#real-port')).to_be_enabled()
        expect(self.page.get_by_role('link', name='فتح QMO لإعادة الحساب')).to_have_attribute('href', urlparse(self.base).path + '/qmo')


if __name__ == '__main__':
    unittest.main()
