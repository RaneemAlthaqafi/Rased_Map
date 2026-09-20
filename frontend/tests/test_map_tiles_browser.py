"""Exercise real Next routing, not just the tile handler in isolation."""
import os
import unittest

from playwright.sync_api import sync_playwright


class MapTileRoutingTest(unittest.TestCase):
    def test_dynamic_tile_route_precedes_backend_proxy(self):
        base = os.environ.get("RASED_TEST_URL", "http://127.0.0.1:3107/staging").rstrip("/")
        with sync_playwright() as playwright:
            client = playwright.request.new_context()
            try:
                for theme in ("dark", "light"):
                    response = client.get(
                        f"{base}/api/map-tiles/{theme}/5/20/13.png",
                        max_redirects=0,
                    )
                    self.assertEqual(response.status, 307)
                    self.assertEqual(
                        response.headers["location"],
                        f"https://basemaps.cartocdn.com/{theme}_nolabels/5/20/13.png?key=ci-map-route-test-key",
                    )
            finally:
                client.dispose()
