from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path

from selenium import webdriver
from selenium.webdriver import ActionChains
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.remote.webdriver import WebDriver
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait


def _jobs() -> list[dict]:
    raw = os.getenv("RPA_JOBS_JSON", "").strip()
    if raw:
        return json.loads(raw)
    url = os.getenv("RPA_DASHBOARD_URL", "").strip()
    if not url:
        raise SystemExit("Set RPA_DASHBOARD_URL or RPA_JOBS_JSON in a local .env file.")
    return [{"name": "dashboard", "url": url, "steps": []}]


def _driver() -> WebDriver:
    opts = Options()
    opts.set_capability("browserName", "chrome")
    opts.add_experimental_option(
        "prefs",
        {
            "download.default_directory": "/home/seluser/Downloads",
            "download.prompt_for_download": False,
            "download.directory_upgrade": True,
            "safebrowsing.enabled": True,
        },
    )
    driver = webdriver.Remote(
        command_executor=os.getenv("RPA_WEBDRIVER_URL", "http://rpa-browser:4444/wd/hub"),
        options=opts,
    )
    width = int(os.getenv("RPA_WINDOW_WIDTH", "1920"))
    height = int(os.getenv("RPA_WINDOW_HEIGHT", "1080"))
    driver.set_window_size(width, height)
    return driver


def _by(kind: str) -> str:
    return {
        "css": By.CSS_SELECTOR,
        "xpath": By.XPATH,
        "id": By.ID,
        "name": By.NAME,
        "text": By.XPATH,
    }[kind]


def _locator(step: dict) -> tuple[str, str]:
    kind = step.get("by", "css")
    value = step["value"]
    if kind == "text":
        value = f"//*[contains(normalize-space(.), {json.dumps(value)})]"
    return _by(kind), value


def _run_step(driver: WebDriver, wait: WebDriverWait, step: dict) -> None:
    action = step.get("action", "click")
    if action == "sleep":
        time.sleep(float(step.get("seconds", 1)))
        return
    if action == "screenshot":
        path = step.get("path", f"/app/incoming/rpa-screenshot-{int(time.time())}.png")
        driver.save_screenshot(path)
        print(f"[rpa] screenshot saved to {path}")
        return
    if action == "coordinate_click":
        x = int(step["x"])
        y = int(step["y"])
        ActionChains(driver).move_by_offset(x, y).click().perform()
        ActionChains(driver).move_by_offset(-x, -y).perform()
        return
    if action == "keys":
        keys = step.get("keys", "")
        translated = {
            "ENTER": Keys.ENTER,
            "TAB": Keys.TAB,
            "ESC": Keys.ESCAPE,
            "ARROWDOWN": Keys.ARROW_DOWN,
            "ARROWUP": Keys.ARROW_UP,
            "ARROWRIGHT": Keys.ARROW_RIGHT,
            "ARROWLEFT": Keys.ARROW_LEFT,
        }
        sequence = translated.get(keys.upper(), keys)
        ActionChains(driver).send_keys(sequence).perform()
        return
    if action == "manual_wait":
        seconds = int(step.get("seconds", os.getenv("RPA_MANUAL_WAIT_SECONDS", "120")))
        print(f"[rpa] manual wait {seconds}s; use noVNC if needed")
        time.sleep(seconds)
        return

    element = wait.until(EC.element_to_be_clickable(_locator(step)))
    if action == "click":
        element.click()
    elif action == "type":
        element.clear()
        element.send_keys(step.get("text", ""))
    else:
        raise ValueError(f"Unsupported action: {action}")


def run() -> int:
    incoming = Path(os.getenv("RPA_INCOMING_DIR", "/app/incoming"))
    incoming.mkdir(parents=True, exist_ok=True)
    login_wait = int(os.getenv("RPA_LOGIN_WAIT_SECONDS", "180"))
    timeout = int(os.getenv("RPA_STEP_TIMEOUT_SECONDS", "60"))

    driver = _driver()
    wait = WebDriverWait(driver, timeout)
    try:
        for job in _jobs():
            print(f"[rpa] opening {job['name']}")
            driver.get(job["url"])
            if job.get("login_wait", True):
                print(f"[rpa] login/manual setup wait {login_wait}s; open http://localhost:7900 password: secret")
                time.sleep(login_wait)
            for step in job.get("steps", []):
                _run_step(driver, wait, step)
            settle = int(job.get("download_wait_seconds", os.getenv("RPA_DOWNLOAD_WAIT_SECONDS", "60")))
            print(f"[rpa] waiting {settle}s for downloads to finish in {incoming}")
            time.sleep(settle)
        return 0
    finally:
        if os.getenv("RPA_KEEP_BROWSER_OPEN", "0") != "1":
            driver.quit()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="rased_rpa_exporter")
    parser.add_argument("command", choices=["run"])
    args = parser.parse_args(argv)
    if args.command == "run":
        return run()
    raise AssertionError(args.command)
