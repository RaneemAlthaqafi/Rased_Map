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
        self.base = os.getenv('RASED_TEST_URL', 'http://127.0.0.1:3000').rstrip('/')
        self.uploads = []
        self.upload_status = 200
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
        self.page.get_by_role('button',name='Upload & overwrite defaults').click()

    def test_upload_includes_auth_and_both_multipart_files(self):
        self.select_files()
        self.submit()
        expect(self.page.get_by_role('status').filter(has_text='Defaults updated')).to_be_visible()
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
        expect(self.page.get_by_role('status').filter(has_text='Defaults updated')).to_have_count(0)
        self.assertTrue(self.page.url.endswith('/admin'))

    def test_no_files_disables_upload_and_employee_only_is_supported(self):
        button = self.page.get_by_role('button',name='Upload & overwrite defaults')
        expect(button).to_be_disabled()
        self.page.locator('#real-employee').set_input_files({'name':'employee.csv','mimeType':'text/csv','buffer':b'employee-only'})
        self.submit()
        expect(self.page.get_by_role('status').filter(has_text='Defaults updated')).to_be_visible()
        body = self.uploads[0].post_data_buffer
        self.assertIn(b'name="real_employee"',body)
        self.assertNotIn(b'name="real_port"',body)


if __name__ == '__main__':
    unittest.main()
