"""The headless-Chrome smoke check ends with a verdict even when Chrome itself never comes up."""

import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().with_name("web-smoke.mjs")


@unittest.skipUnless(shutil.which("node") and os.name == "posix", "needs node and a POSIX shell for the fake Chrome")
class ChromeStartupTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dist = Path(tmp.name) / "dist"
        (self.dist / "assets").mkdir(parents=True)
        (self.dist / "index.html").write_text("<!doctype html><div id=root></div>", encoding="utf-8")
        self.chrome = Path(tmp.name) / "bin" / "chrome"
        self.chrome.parent.mkdir()

    def smoke(self, chrome_body):
        self.chrome.write_text(f"#!/bin/sh\n{chrome_body}\n", encoding="utf-8")
        self.chrome.chmod(0o755)
        return subprocess.run(
            ["node", str(SCRIPT), str(self.dist)], env={**os.environ, "CHROME_PATH": str(self.chrome)},
            capture_output=True, text=True, timeout=30,
        )

    def test_chrome_that_exits_at_startup_fails_the_check_with_its_own_words(self):
        result = self.smoke("echo 'fake chrome: Missing X server or $DISPLAY' >&2\nexit 1")
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("Missing X server", result.stdout)


REAL_CHROME = os.environ.get("CHROME_PATH") or next(
    filter(None, map(shutil.which, ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"))), None
)


@unittest.skipUnless(shutil.which("node") and REAL_CHROME, "needs node and a real Chrome")
class ContentSecurityPolicyTests(unittest.TestCase):
    """The smoke serves the build under the server's own CSP, so whatever that policy blocks fails the check."""

    def smoke(self, body):
        with tempfile.TemporaryDirectory() as tmp:
            dist = Path(tmp) / "dist"
            (dist / "assets").mkdir(parents=True)
            (dist / "index.html").write_text(
                f"<!doctype html><div id=root><input type=password></div>{body}", encoding="utf-8"
            )
            return subprocess.run(
                ["node", str(SCRIPT), str(dist)], env={**os.environ, "CHROME_PATH": REAL_CHROME},
                capture_output=True, text=True, timeout=120,
            )

    def test_a_page_the_policy_allows_passes(self):
        result = self.smoke("")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_an_inline_style_attribute_fails_the_check(self):
        result = self.smoke('<p style="color:red">x</p>')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("style-src", result.stdout)

    def test_a_data_uri_image_fails_the_check(self):
        result = self.smoke('<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("img-src", result.stdout)


if __name__ == "__main__":
    unittest.main()
