"""Release reuse tests using only synthetic GitHub responses."""

from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import ci_reuse
from ci_workflows_test import job, workflow


class ReuseTests(unittest.TestCase):
    def setUp(self):
        self.repo = "example/server"
        self.sha = "a" * 40
        self.now = datetime(2026, 3, 2, tzinfo=timezone.utc)
        self.run = dict(id=12, path=".github/workflows/ci.yml", event="push", run_attempt=1,
                        repository=dict(full_name=self.repo), head_repository=dict(full_name=self.repo),
                        head_branch="main", head_sha=self.sha, status="completed", conclusion="success",
                        created_at="2026-03-01T23:00:00Z", updated_at="2026-03-01T23:30:00Z")
        self.jobs = [dict(name=name, run_id=12, head_sha=self.sha, status="completed", conclusion="success",
                          steps=[dict(name="Confirm main branch validation for release", conclusion="success")])
                     for name in ci_reuse.REQUIRED]
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as archive:
            archive.writestr("index.html", b"verified")
        self.data = buf.getvalue()
        self.artifact = dict(id=34, name="server-web-dist", expired=False,
                             digest="sha256:" + hashlib.sha256(self.data).hexdigest(),
                             created_at="2026-03-01T23:15:00Z", expires_at="2026-03-03T00:00:00Z",
                             workflow_run=dict(id=12, head_sha=self.sha))
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dest = Path(temp.name) / "web"

    def attempt(self):
        responses = {
            f"workflows/ci.yml/runs?branch=main&head_sha={self.sha}&status=success":
                json.dumps(dict(workflow_runs=[self.run])),
            "runs/12/attempts/1/jobs?per_page=100": json.dumps(dict(total_count=len(self.jobs), jobs=self.jobs)),
            "runs/12/artifacts?name=server-web-dist": json.dumps(dict(total_count=1, artifacts=[self.artifact])),
            "artifacts/34/zip": self.data,
        }
        def request(path):
            result = responses[path]
            if isinstance(result, Exception):
                raise result
            return result

        with patch("ci_reuse.api", side_effect=request):
            return ci_reuse.reuse(self.repo, self.sha, self.now, self.dest)

    def test_full_push_and_manual_main(self):
        for event in ("push", "workflow_dispatch"):
            self.run["event"] = event
            self.dest = self.dest.parent / event
            self.assertTrue(self.attempt())
            self.assertEqual((self.dest / "index.html").read_bytes(), b"verified")

    def test_download_errors_never_produce_verified_assets(self):
        self.data = TimeoutError()
        with self.assertRaises(TimeoutError):
            self.attempt()
        self.assertFalse(self.dest.exists())
        self.data = b"corrupt"
        self.assertFalse(self.attempt())
        self.assertFalse(self.dest.exists())
        self.artifact["digest"] = "sha256:" + hashlib.sha256(self.data).hexdigest()
        with self.assertRaises(zipfile.BadZipFile):
            self.attempt()
        self.assertFalse(self.dest.exists())

    def test_ineligible_run_or_artifact(self):
        for target, changes in [
            (self.run, dict(event="pull_request", run_attempt=2, status="pending", conclusion="failure",
                            head_sha="b" * 40, head_branch="dev", path=".github/workflows/build.yml",
                            repository=dict(full_name="other"), head_repository=dict(full_name="fork"),
                            created_at="2026-02-01T00:00:00Z")),
            (self.artifact, dict(name="other", expired=True, digest="sha256:bad",
                                 expires_at="2026-03-01T23:59:59Z", workflow_run=dict(id=13, head_sha=self.sha),
                                 created_at="2026-03-01T23:45:00Z")),
        ]:
            for key, bad in changes.items():
                with self.subTest(field=key), patch.dict(target, {key: bad}):
                    self.assertFalse(self.attempt())
                    self.assertFalse(self.dest.exists())

    def test_skipped_missing_or_unconfirmed(self):
        for entry in self.jobs:
            with self.subTest(name=entry["name"]), patch.dict(entry, conclusion="skipped"):
                self.assertFalse(self.attempt())
        checks = next(entry for entry in self.jobs if entry["name"] == ci_reuse.CHECKS)
        with patch.dict(checks, steps=[]):
            self.assertFalse(self.attempt())
        self.jobs.pop()
        self.assertFalse(self.attempt())

    def test_workflow_fallback_and_downstream_gates(self):
        source = workflow("release.yml")
        resolve = job(source, "resolve")
        self.assertIn("github.workflow_sha == steps.tag.outputs.sha", resolve)
        self.assertIn("steps.import.outcome == 'success' && steps.import.outputs.artifact-id", resolve)
        for block in resolve.split("      - name: ")[-2:]:
            self.assertIn("continue-on-error: true", block)
        self.assertIn("if: needs.resolve.outputs.frontend == ''", job(source, "ci"))
        package = job(source, "package")
        self.assertIn("needs.ci.result == 'skipped' && needs.resolve.outputs.frontend == 'validated-web-dist'", package)
        self.assertIn("needs.ci.result == 'success' && needs.ci.outputs.frontend-artifact != ''", package)
        self.assertIn("needs.package.result == 'success'", job(source, "notices"))
        self.assertIn("needs.notices.result == 'success'", job(source, "publish"))
        ci = workflow("ci.yml")
        self.assertIn("github.ref == 'refs/heads/main' && github.workflow_sha == github.sha", ci)
        for name in ci_reuse.REQUIRED:
            self.assertIn("name: " + name.split(" (")[0], ci)
