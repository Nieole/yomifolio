"""Run check.sh in a small git repository with local stand-ins for the build tools."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import unittest


SCRIPTS = Path(__file__).resolve().parent


def git(cwd, *args):
    return subprocess.check_output(["git", *args], cwd=cwd, text=True).strip()


class EvidenceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.base = root / "integration"
        self.ticket = root / "ticket"
        tools = root / "tools"
        tools.mkdir()
        self.base.mkdir()
        (self.base / "scripts").mkdir()
        (self.base / ".github/workflows").mkdir(parents=True)
        (self.base / ".github/workflows/ci.yml").write_text("govulncheck@v1.2.3\nactionlint/cmd/actionlint@v1.0.0\n")
        (self.base / ".gitignore").write_text(".tmp/\nweb/dist/\n.gocache/\n")
        (self.base / "web").mkdir()
        (self.base / "web/app.ts").touch()
        for name in ("check.sh", "check_evidence.py", "merge-ticket.sh", "stress-web-tests.sh"):
            shutil.copy(SCRIPTS / name, self.base / "scripts")
        self.stub(self.base / "scripts/check-doc-style.sh", "exit 0")
        (self.base / "scripts/check-license-notices.py").touch()
        (self.base / "scripts/example_test.py").write_text(
            "import unittest\nclass Test(unittest.TestCase):\n    def test_example(self): pass\n")
        for name in ("golangci-lint", "sqlc", "go", "gofmt", "node", "npm"):
            self.stub(tools / name, """
case "$1" in
  version|--version) echo test ;;
  run) if [ "$2" = build ]; then mkdir -p dist; echo built >dist/index.html; fi ;;
  build) echo binary >"$GOTMPDIR/yomifolio-ci" ;;
  vet) if [ -f .tmp/fail ]; then exit 1; fi ;;
esac
""")
        self.env = dict(os.environ, PATH=f"{tools}{os.pathsep}{os.environ['PATH']}")
        for k in ("GOTMPDIR", "GOCACHE", "GOLANGCI_LINT_CACHE", "STRESS_BASE", "CHROME_PATH"):
            self.env.pop(k, None)
        git(self.base, "init", "-q", "-b", "main")
        git(self.base, "config", "user.email", "test@example.org")
        git(self.base, "config", "user.name", "test")
        git(self.base, "config", "commit.gpgSign", "false")
        git(self.base, "add", ".")
        git(self.base, "commit", "-qm", "base")
        git(self.base, "worktree", "add", "-qb", "ticket", str(self.ticket))
        self.logs = self.ticket / ".tmp/check"
        self.receipt = self.logs / "receipt.json"

    def stub(self, path, command):
        path.write_text("#!/bin/sh\n" + command + "\n")
        path.chmod(0o755)

    def check(self, *flags, expected=0):
        result = subprocess.run(["bash", "scripts/check.sh", *flags], cwd=self.ticket, env=self.env,
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        self.assertTrue(result.stdout.endswith(f"CHECK DONE exit={expected}\n"), result.stdout)
        data = json.loads(self.receipt.read_text())
        self.assertEqual(data["status"], "passed" if not expected else "failed")
        return {key for key, value in data["steps"].items() if not value["reused"]}

    def test_interrupt_failure_and_expiry(self):
        self.check()
        # A killed run leaves a running receipt and no checkpoint for its unfinished step.
        receipt = json.loads(self.receipt.read_text())
        receipt["status"] = "running"
        self.receipt.write_text(json.dumps(receipt))
        (self.logs / "vet.json").unlink()
        (self.ticket / ".tmp/fail").touch()
        self.check(expected=1)
        (self.ticket / ".tmp/fail").unlink()
        self.assertEqual(self.check(), {"vet"})
        (self.logs / "frontend.log").unlink()
        (self.logs / "sqlc.json").write_text("{")
        lint = self.logs / "golangci-lint.json"
        record = json.loads(lint.read_text())
        record["completed"] = time.time() - 90000
        lint.write_text(json.dumps(record))
        self.assertEqual(self.check(), {"frontend", "sqlc", "golangci-lint"})

    def test_content_tools_outputs_and_release_metadata(self):
        initial = self.check("--full")
        self.assertIn("race", initial)
        self.assertEqual(self.check("--full"), set())
        (self.ticket / "CHANGELOG.md").write_text("changes")
        (self.ticket / "LICENSES").mkdir()
        (self.ticket / "LICENSES/release-review.json").write_text("{}")
        self.assertEqual(self.check("--full"), {"license", "doc-style", "scripts-test"})
        (self.ticket / ".tmp/yomifolio-ci").unlink()
        (self.ticket / "web/dist/index.html").write_text("broken")
        self.assertEqual(self.check("--full"), {"frontend", "cgo-build"})
        (self.ticket / "web/new.ts").touch()
        self.assertEqual(self.check("--full"), initial)
        self.env["LC_ALL"] = "C" if self.env.get("LC_ALL") != "C" else "C.UTF-8"
        self.assertEqual(self.check("--full"), initial)
        self.assertEqual(self.check("--fresh", "--full"), initial)

    def test_stress_scope_and_parameters(self):
        self.stub(self.ticket / "scripts/stress-web-tests.sh",
                  'if [ "$1" = --print-base ]; then echo "$STRESS_BASE"; fi')
        self.env["STRESS_BASE"] = "one"
        self.check("--stress")
        self.assertEqual(self.check("--stress"), set())
        self.env["STRESS_BASE"] = "two"
        self.assertEqual(self.check("--stress"), {"stress"})
        self.env["STRESS_ROUNDS"] = "6"
        self.assertEqual(self.check("--stress"), {"stress"})

    def test_real_precommit_receipt_and_local_merge(self):
        (self.ticket / "web/app.ts").write_text("changed")
        before = git(self.ticket, "write-tree")
        self.check()
        self.assertEqual(git(self.ticket, "write-tree"), before)
        git(self.ticket, "commit", "-qam", "ticket")
        self.assertEqual(json.loads(self.receipt.read_text())["tree"], git(self.ticket, "rev-parse", "HEAD^{tree}"))
        command = ["scripts/merge-ticket.sh", "--integration", "main", "--ticket", str(self.ticket),
                   "--integration-sha", git(self.base, "rev-parse", "HEAD"),
                   "--ticket-sha", git(self.ticket, "rev-parse", "HEAD")]
        def merge(*flags):
            return subprocess.run(command + list(flags), cwd=self.base, env=self.env,
                                  capture_output=True, text=True)
        self.assertNotEqual(merge("--full").returncode, 0)
        (self.logs / "vet.log").write_text("bad")
        self.assertNotEqual(merge().returncode, 0)
        self.assertEqual(self.check(), {"vet"})
        result = merge()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(json.loads(result.stdout)["status"], "merged")


if __name__ == "__main__":
    unittest.main()
