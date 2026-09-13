"""Read-only newsletter input from the platform's existing authenticated APIs."""
from __future__ import annotations

from datetime import date, timedelta
import json
import math
from types import SimpleNamespace
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class SourceError(ValueError):
    pass


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # A token must never be forwarded to a different origin or login page.
        return None


class ProductionNewsletterSource:
    def __init__(self, base_url: str, token: str = "", *, timeout: int = 20):
        url = urlsplit(base_url)
        if (url.scheme not in {"http", "https"} or not url.hostname or url.username
                or url.password or url.query or url.fragment):
            raise SourceError("API base must be an HTTP(S) URL without credentials, query or fragment.")
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.timeout = timeout
        self.opener = build_opener(_NoRedirect())
        self.responses: list[dict] = []

    def _request(self, path: str, *, params: dict | None = None, login: dict | None = None):
        query = "?" + urlencode(params) if params else ""
        headers = {"Accept": "application/json"}
        body = None
        if login is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(login).encode("utf-8")
        elif self.token:
            headers["Authorization"] = "Bearer " + self.token
        request = Request(self.base_url + "/api" + path + query, data=body, headers=headers)
        try:
            with self.opener.open(request, timeout=self.timeout) as response:
                data = response.read(4_000_001)
                if len(data) > 4_000_000:
                    raise SourceError(f"{path}: response exceeds the export safety limit.")
                payload = json.loads(data.decode("utf-8-sig"))
        except HTTPError as exc:
            hint = "Check the account and its access to the selected port." if exc.code in {401, 403} else "Check the API route and server health."
            message = f"{path}: HTTP {exc.code}. {hint}"
            exc.close()
            raise SourceError(message) from None
        except (URLError, TimeoutError, OSError):
            raise SourceError(f"Cannot reach {self.base_url}/api{path}. Check network access.") from None
        except (UnicodeError, json.JSONDecodeError):
            raise SourceError(f"{path}: expected JSON, received an invalid response.") from None
        if login is None:
            self.responses.append({"path": path, "params": params or {}, "rows": payload})
        return payload

    def login(self, email: str, password: str) -> None:
        payload = self._request("/auth/login", login={"email": email, "password": password})
        token = payload.get("token") if isinstance(payload, dict) else None
        if not isinstance(token, str) or not token.strip():
            raise SourceError("Login did not return a valid token.")
        self.token = token

    def _rows(self, path: str, params: dict) -> list[dict]:
        payload = self._request(path, params=params)
        if not isinstance(payload, list) or any(not isinstance(row, dict) for row in payload):
            raise SourceError(f"{path}: expected a list of records.")
        return payload

    @staticmethod
    def _scope(rows: list[dict], params: dict) -> None:
        for row in rows:
            if row.get("port_cd") != params["port_cd"] or row.get("group") != params["group"]:
                raise SourceError("Forecast response does not match the requested port and movement.")
            day = row.get("date", "")
            start = params.get("date_from", params.get("date"))
            end = params.get("date_to", params.get("date"))
            if not isinstance(day, str) or not start <= day <= end:
                raise SourceError("Forecast response contains dates outside the requested week.")

    def get_forecast_rows(self, **kwargs) -> list[dict]:
        rows = self._rows("/forecast", kwargs)
        self._scope(rows, kwargs)
        if len({row["date"] for row in rows}) != len(rows):
            raise SourceError("Duplicate daily forecast records. Export stopped to avoid double counting.")
        return rows

    def get_hourly_forecast(self, **kwargs) -> list[dict]:
        rows = self._rows("/forecast/hourly", kwargs)
        self._scope(rows, kwargs)
        hours = [row.get("hour") for row in rows]
        if any(type(hour) is not int or not 0 <= hour <= 23 for hour in hours) or len(set(hours)) != len(hours):
            raise SourceError("Invalid or duplicated forecast hours.")
        return rows

    def get_events_for_port(self, **kwargs) -> list[dict]:
        rows = self._rows("/events", kwargs)
        for row in rows:
            try:
                day = date.fromisoformat(row["date"])
            except (KeyError, TypeError, ValueError):
                raise SourceError("An event has an invalid date.") from None
            if not kwargs["date_from"] <= day.isoformat() <= kwargs["date_to"]:
                raise SourceError("An event is outside the requested week.")
            if not str(row.get("name_ar") or row.get("name") or "").strip():
                raise SourceError("An event is missing its name.")
        return rows

    def get_ports(self) -> list:
        return [SimpleNamespace(**row) for row in self._rows("/ports", {})]

    def validate_week(self, week_start: str) -> list[str]:
        """Require complete hourly peaks and daily totals before publishing a weekly report."""
        issues = []
        start = date.fromisoformat(week_start)
        daily = {}
        hourly = {}
        for response in self.responses:
            params, rows = response["params"], response["rows"]
            if response["path"] == "/forecast":
                for row in rows:
                    daily[(row["group"], row["date"])] = row.get("predicted")
            elif response["path"] == "/forecast/hourly":
                hourly[(params["group"], params["date"])] = rows

        def valid(value):
            return type(value) in {int, float} and math.isfinite(value) and value >= 0

        for group in range(1, 5):
            missing_days = []
            missing_hours = []
            mismatches = []
            for offset in range(7):
                day = (start + timedelta(days=offset)).isoformat()
                total = daily.get((group, day))
                rows = hourly.get((group, day), [])
                if not valid(total):
                    missing_days.append(day)
                if len(rows) != 24 or any(not valid(row.get("predicted")) for row in rows):
                    missing_hours.append(day)
                elif valid(total) and abs(sum(row["predicted"] for row in rows) - total) > max(total, 1) * 0.08:
                    mismatches.append(day)
            if missing_days:
                issues.append(f"Group {group}: daily forecasts missing/invalid on {', '.join(missing_days)}")
            if missing_hours:
                issues.append(f"Group {group}: incomplete hourly forecasts on {', '.join(missing_hours)}")
            if mismatches:
                issues.append(f"Group {group}: hourly/daily totals disagree on {', '.join(mismatches)}")
        return issues
