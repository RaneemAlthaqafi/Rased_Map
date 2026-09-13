from datetime import date, timedelta
from io import BytesIO
import json
from pathlib import Path
import sys
import unittest
import os
import zipfile
import copy
from email.parser import BytesParser
from email import policy
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from app.services.newsletter_remote import ProductionNewsletterSource, SourceError
from app.services.weekly_newsletter import (build_weekly_newsletter, render_png, render_svg, render_bundle, render_eml, poster_height, NewsletterEvent, PosterCapacityError, AR_DAYS)
from export import next_week


START = date(2026, 9, 20)


class ApiFixture(ProductionNewsletterSource):
    """Test-only transport; the released CLI never imports this module."""
    def _rows(self, path, params):
        if path == "/forecast":
            rows = [{"port_cd": 83, "group": params["group"],
                     "date": (START + timedelta(days=day)).isoformat(),
                     "predicted": 2400} for day in range(7)]
        elif path == "/forecast/hourly":
            rows = [{"port_cd": 83, "group": params["group"], "date": params["date"],
                     "hour": hour, "predicted": 100} for hour in range(24)]
        else:
            rows = []
        self.responses.append({"path": path, "params": params, "rows": rows})
        return rows


class Response(BytesIO):
    pass


class NewsletterExportTests(unittest.TestCase):
    def make_source(self):
        source = ApiFixture("http://example.test", token="not-a-real-token")
        digest = build_weekly_newsletter(port_cd=83, week_start=START.isoformat(), data_source=source)
        return source, digest


    def test_outlook_classic_draft_headers_and_arabic(self):
        _, digest = self.make_source()
        png = b"test-inline-image"
        raw = render_eml(digest, png_data=png)
        self.assertTrue(raw.startswith(b"X-Unsent: 1\r\n"))
        self.assertNotIn(b"\n", raw.replace(b"\r\n", b""))
        message = BytesParser(policy=policy.default).parsebytes(raw)
        self.assertEqual(message.get_all("X-Unsent"), ["1"])
        self.assertIsNone(message["To"])
        self.assertIsNone(message["From"])
        self.assertEqual(str(message["Subject"]), f"\u0631\u0627\u0635\u062f | {digest.port_name} | {digest.week_label_ar}")
        self.assertIn(digest.port_name, message.get_body(preferencelist=("plain",)).get_content())
        parts = list(message.walk())
        image = next(part for part in parts if part.get_content_type() == "image/png")
        self.assertEqual(image.get_payload(decode=True), png)
        self.assertEqual(image["Content-ID"], "<rased-weekly-image>")
        self.assertEqual(image.get_content_disposition(), "inline")
        self.assertIn("cid:rased-weekly-image", message.get_body(preferencelist=("html",)).get_content())

    def test_draft_preserves_explicit_addresses(self):
        _, digest = self.make_source()
        message = BytesParser(policy=policy.default).parsebytes(render_eml(
            digest, sender="sender@example.test", recipient="team@example.test",
            png_data=b"test-inline-image"))
        self.assertEqual(str(message["From"]), "sender@example.test")
        self.assertEqual(str(message["To"]), "team@example.test")
        self.assertEqual(message["X-Unsent"], "1")

    def test_next_week_on_sunday_and_saturday(self):
        self.assertEqual(next_week(date(2026, 9, 13)), "2026-09-20")
        self.assertEqual(next_week(date(2026, 9, 19)), "2026-09-20")
        self.assertEqual(next_week(date(2026, 12, 31)), "2027-01-03")

    def test_builder_and_complete_week(self):
        source, digest = self.make_source()
        self.assertEqual(source.validate_week(START.isoformat()), [])
        self.assertEqual([section.group for section in digest.sections], [1, 2, 3, 4])
        self.assertEqual(len(source.responses), 33)
        self.assertTrue(all(section.quality == "complete" for section in digest.sections))
        self.assertNotIn(source.token, json.dumps(source.responses))

    def test_missing_hours_rejected_even_with_seven_days(self):
        source, _ = self.make_source()
        hourly = next(row for row in source.responses if row["path"] == "/forecast/hourly")
        hourly["rows"].pop()
        self.assertIn("incomplete hourly", " ".join(source.validate_week(START.isoformat())))

    def test_missing_group_rejected(self):
        source, _ = self.make_source()
        source.responses = [row for row in source.responses if row["params"].get("group") != 4]
        self.assertIn("Group 4", " ".join(source.validate_week(START.isoformat())))

    def test_daily_mismatch_and_zero_handling(self):
        source, _ = self.make_source()
        daily = next(row for row in source.responses if row["path"] == "/forecast")
        daily["rows"][0]["predicted"] = 0
        self.assertIn("disagree", " ".join(source.validate_week(START.isoformat())))
        for row in source.responses:
            if row["path"] == "/forecast/hourly" and row["params"]["group"] == 1 and row["params"]["date"] == START.isoformat():
                for point in row["rows"]:
                    point["predicted"] = 0
        self.assertEqual(source.validate_week(START.isoformat()), [])

    def test_actual_values_never_replace_predictions(self):
        source, _ = self.make_source()
        daily = next(row for row in source.responses if row["path"] == "/forecast")
        daily["rows"][0].update(predicted=None, actual=2400)
        self.assertIn("daily forecasts missing", " ".join(source.validate_week(START.isoformat())))

    def test_scope_is_not_silently_changed(self):
        params = {"port_cd": 83, "group": 1, "date": "2026-09-20"}
        for overrides in ({"port_cd": 35}, {"group": 2}, {"date": "2026-05-20"}):
            with self.assertRaises(SourceError):
                ProductionNewsletterSource._scope([{**params, **overrides}], params)

    def test_api_errors_are_not_empty_data(self):
        source = ProductionNewsletterSource("http://example.test", "secret")
        class Denied:
            def open(self, request, **kwargs):
                raise HTTPError(request.full_url, 403, "Forbidden", {}, None)
        source.opener = Denied()
        with self.assertRaisesRegex(SourceError, "HTTP 403"):
            source.get_events_for_port(port_cd=83, date_from="2026-09-20", date_to="2026-09-26")
        self.assertEqual(source.responses, [])

    def test_only_login_posts_and_never_records_secrets(self):
        source = ProductionNewsletterSource("http://example.test")
        requests = []
        class Opener:
            def open(self, request, **kwargs):
                requests.append(request)
                return Response(b'{"token":"secret-token"}' if request.get_method() == "POST" else b'[]')
        source.opener = Opener()
        source.login("example@example.test", "secret-password")
        source.get_forecast_rows(port_cd=83, group=1, date_from="2026-09-20", date_to="2026-09-26")
        self.assertEqual([request.get_method() for request in requests], ["POST", "GET"])
        self.assertEqual(requests[1].headers["Authorization"], "Bearer secret-token")
        self.assertNotIn("secret", json.dumps(source.responses))

    def test_url_validation(self):
        for url in ("file:///data", "http://user:password@example.test", "http://example.test?token=secret"):
            with self.assertRaises(SourceError):
                ProductionNewsletterSource(url)

    def test_duplicate_hours_and_rows_rejected(self):
        source = ProductionNewsletterSource("http://example.test")
        params = {"port_cd": 83, "group": 1, "date": "2026-09-20"}
        source._rows = lambda *args: [{**params, "hour": 1}] * 2
        with self.assertRaisesRegex(SourceError, "duplicated"):
            source.get_hourly_forecast(**params)
        with self.assertRaisesRegex(SourceError, "Duplicate daily"):
            source.get_forecast_rows(port_cd=83, group=1, date_from=params["date"], date_to=params["date"])

    def test_events_outside_week_rejected(self):
        source = ProductionNewsletterSource("http://example.test")
        source._rows = lambda *args: [{"date": "2026-05-01", "name": "Old event"}]
        with self.assertRaisesRegex(SourceError, "outside"):
            source.get_events_for_port(port_cd=83, date_from="2026-09-20", date_to="2026-09-26")

    def test_king_fahd_render_size(self):
        from PIL import Image
        _, digest = self.make_source()
        png = render_png(digest)
        image = Image.open(BytesIO(png))
        self.assertEqual(image.size, (1097, 2031))


    def busy_digest(self, count):
        _, digest = self.make_source()
        digest.events = [
            NewsletterEvent(
                date=(START + timedelta(days=i % 7)).isoformat(),
                day_ar=AR_DAYS[(START + timedelta(days=i % 7)).weekday()],
                name="\u0641\u0639\u0627\u0644\u064a\u0629 " + str(i + 1),
            ) for i in range(count)
        ]
        return digest

    def test_adaptive_quiet_weeks_keep_original_size(self):
        for count in (0, 1, 8, 9, 12):
            self.assertEqual(poster_height(self.busy_digest(count), expand_events=True), 2031)
        digest = self.busy_digest(12)
        self.assertEqual(render_png(digest), render_png(digest, expand_events=True))
        self.assertEqual(render_svg(digest), render_svg(digest, expand_events=True))

    def test_busy_week_keeps_all_events_and_embeds_same_png(self):
        from PIL import Image
        digest = self.busy_digest(16)
        self.assertEqual(poster_height(digest, expand_events=True), 2171)
        with self.assertRaises(PosterCapacityError):
            render_png(digest)
        data = render_bundle(digest, expand_events=True)
        stem = f"rased-weekly-83-{START.isoformat()}"
        with zipfile.ZipFile(BytesIO(data)) as archive:
            png = archive.read(stem + ".png")
            svg = archive.read(stem + ".svg")
            self.assertEqual(Image.open(BytesIO(png)).size, (1097, 2171))
            self.assertIn(b'viewBox="0 0 1097 2171"', svg)
            saved = json.loads(archive.read(stem + ".json"))
            self.assertEqual(saved["events"], [
                {"date": event.date, "day_ar": event.day_ar, "name": event.name}
                for event in digest.events
            ])
            for event in digest.events:
                self.assertIn((">" + event.name + "</text>").encode(), svg)
            eml = BytesParser(policy=policy.default).parsebytes(archive.read(stem + ".eml"))
            attachment = next(part for part in eml.walk() if part.get_content_type() == "image/png")
            self.assertEqual(attachment.get_payload(decode=True), png)
            qa = os.getenv("NEWSLETTER_QA_DIR")
            if qa:
                output = Path(qa)
                output.mkdir(parents=True, exist_ok=True)
                (output / "16-events.png").write_bytes(png)
                (output / "16-events.svg").write_bytes(svg)
        quiet = copy.deepcopy(digest)
        quiet.events = quiet.events[:12]
        with Image.open(BytesIO(render_png(quiet))) as before, Image.open(BytesIO(png)) as after:
            box = (0, 0, 1097, 1500)
            self.assertEqual(before.crop(box).tobytes(), after.crop(box).tobytes())

    def test_more_busy_weeks_and_allocation_bound(self):
        self.assertEqual(poster_height(self.busy_digest(13), expand_events=True), 2101)
        self.assertEqual(poster_height(self.busy_digest(20), expand_events=True), 2241)
        with self.assertRaisesRegex(PosterCapacityError, "safety limit"):
            poster_height(self.busy_digest(1000), expand_events=True)


if __name__ == "__main__":
    unittest.main()
