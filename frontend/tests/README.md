# QMO browser regression tests

These tests run the real frontend in Chromium and intercept all API requests.
They do not require a backend or change saved data. The backend HTTP and database
suite separately checks permission enforcement, uploads and calculation behavior.

From the repository root, prepare the test environment:

```bash
python3 -m venv /tmp/rased-browser-tests
/tmp/rased-browser-tests/bin/pip install -r frontend/tests/requirements-browser.txt
/tmp/rased-browser-tests/bin/python -m playwright install chromium
```

Start the frontend in one terminal:

```bash
cd frontend
npm ci
WATCHPACK_POLLING=true npm run dev -- --webpack --hostname 127.0.0.1 --port 3000
```

Run the browser suite in another terminal:

```bash
cd frontend
/tmp/rased-browser-tests/bin/python -m unittest discover -s tests -p 'test_*_browser.py' -v
```

Set `RASED_TEST_URL` to test another local frontend URL (including its base path).
Set `RASED_TEST_CHROMIUM` to use an existing Chromium executable instead of the
Playwright-installed browser.

Coverage: authenticated multipart upload, both files and employee-only upload,
empty-form prevention, validation errors, expired-session redirect, and admin
baseline versus port-user scenario selection.

The suite also verifies that the baseline files remain inside section 5 (QMO),
Arabic/RTL and English/LTR, keyboard focus, long filenames, upload loading state,
and responsive layouts at 1440, 1920 and 390 pixels. Set `RASED_TEST_SCREENSHOTS`
to an output directory to capture the QMO section. CI runs these tests on the
compiled `/staging` frontend and attaches screenshots as `qmo-upload-ui`.

Run the backend suite with the backend requirements installed:

```bash
cd backend
RASED_DATA_DIR=/tmp/rased-backend-tests python -m pytest tests -q
```

`backend/tests/test_qmo_flow.py` uses a temporary SQLite database per test. Its
HTTP fixture injects test identities; the existing authentication tests cover
credential and token handling. Calculation permission tests stub the expensive
calculation, while lifecycle tests also run the real calculation engine twice.
