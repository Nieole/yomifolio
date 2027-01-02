import json
from pathlib import Path
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().with_name("merge-ticket.sh")


def git(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], check=True,
                          capture_output=True, text=True).stdout.strip()


VERIFY = """
import json
import sys
from pathlib import Path

with open(".tmp/check/receipt.json") as f:
    data = json.load(f)
assert sys.argv[1:4] == ["verify", "--tree", data["tree"]]
assert type(data["schema"]) is int and data["schema"] == 1
assert data["status"] == "passed"
for tier in ("full", "stress"):
    assert type(data[tier]) is bool
    assert "--" + tier not in sys.argv or data[tier]
if data.get("dirty_during_check"):
    Path("extra").touch()
"""


class MergeTicketTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name) / "repo"
        self.ticket = Path(temp.name) / "my ticket"
        scripts = self.repo / "scripts"
        scripts.mkdir(parents=True)
        self.script = scripts / SCRIPT.name
        self.script.write_bytes(SCRIPT.read_bytes())
        (scripts / "check_evidence.py").write_text(VERIFY)
        git(self.repo, "init", "-q", "-b", "integration")
        git(self.repo, "config", "user.name", "test")
        git(self.repo, "config", "user.email", "test@example.invalid")
        git(self.repo, "config", "commit.gpgSign", "false")
        git(self.repo, "config", "core.hooksPath", str(self.repo / ".git/hooks"))
        (self.repo / ".gitignore").write_text(".tmp/\n")
        git(self.repo, "add", ".gitignore", "scripts")
        git(self.repo, "commit", "-qm", "initial")
        self.base = git(self.repo, "rev-parse", "HEAD")
        git(self.repo, "worktree", "add", "-qb", "ticket", str(self.ticket))
        (self.ticket / "feature").write_text("new")
        git(self.ticket, "add", "feature")
        self.tree = git(self.ticket, "write-tree")
        self.receipt = self.ticket / ".tmp/check/receipt.json"
        self.receipt.parent.mkdir(parents=True)
        self.record()
        git(self.ticket, "commit", "-qm", "feature")
        self.tip = git(self.ticket, "rev-parse", "HEAD")

    def record(self, **updates):
        data = dict(schema=1, tree=self.tree, status="passed", full=False, stress=False)
        data.update(updates)
        self.receipt.write_text(json.dumps(data))

    def merge(self, *flags, expected=True, phase="precheck"):
        before = git(self.repo, "rev-parse", "HEAD")
        run = subprocess.run(["bash", self.script, "--integration", "integration",
                              "--integration-sha", self.base, "--ticket", self.ticket,
                              "--ticket-sha", self.tip, *flags], cwd=self.repo,
                             capture_output=True, text=True)
        self.assertEqual(run.returncode == 0, expected, run.stdout + run.stderr)
        result = json.loads(run.stdout)
        self.assertEqual(result["status"], "merged" if expected else "failed")
        if not expected:
            self.assertEqual(result["phase"], phase)
            if phase == "precheck":
                self.assertEqual(git(self.repo, "rev-parse", "HEAD"), before)
        return result

    def test_precommit_receipt_and_merge(self):
        result = self.merge()
        self.assertEqual(result["merge_sha"], git(self.repo, "rev-parse", "HEAD"))
        self.assertEqual(git(self.repo, "show", "-s", "--format=%P %T"),
                         f"{self.base} {self.tip} {self.tree}")
        self.assertEqual(git(self.repo, "status", "--porcelain"), "")
        self.merge(expected=False)

    def test_tiers(self):
        self.merge("--full", expected=False)
        self.merge("--stress", expected=False)
        self.record(full=True, stress=True)
        self.merge("--full", "--stress")

    def test_bad_receipt(self):
        self.receipt.unlink()
        self.merge(expected=False)
        self.receipt.write_text("{")
        self.merge(expected=False)
        for bad in [dict(tree=self.base), dict(schema=True), dict(status="failed"),
                    dict(full="true"), dict(stress=1)]:
            with self.subTest(bad=bad):
                self.record(**bad)
                self.merge(expected=False)

    def test_dirty_worktrees(self):
        for path in [self.repo, self.ticket]:
            with self.subTest(path=path):
                (path / "extra").touch()
                self.merge(expected=False)
                git(path, "add", "extra")
                self.merge(expected=False)
                git(path, "rm", "-qf", "extra")

    def test_branch_and_sha_drift(self):
        git(self.repo, "branch", "-m", "other")
        self.merge(expected=False)
        git(self.repo, "branch", "-m", "integration")
        git(self.ticket, "commit", "--allow-empty", "-qm", "moved")
        self.merge(expected=False)
        self.tip = git(self.ticket, "rev-parse", "HEAD")
        git(self.repo, "commit", "--allow-empty", "-qm", "diverged")
        self.merge(expected=False)
        self.base = git(self.repo, "rev-parse", "HEAD")
        self.merge(expected=False)

    def test_locked_or_in_progress(self):
        for marker in ["merge-ticket.lock", "CHERRY_PICK_HEAD"]:
            path = self.repo / ".git" / marker
            path.write_text(self.tip + "\n")
            self.merge(expected=False)
            self.assertTrue(path.exists())
            path.unlink()

    def test_change_during_verification(self):
        self.record(dirty_during_check=True)
        self.merge(expected=False)
        self.assertTrue((self.ticket / "extra").exists())

    def test_dirty_after_merge_reports_failure_without_rollback(self):
        hook = self.repo / ".git/hooks/post-merge"
        hook.parent.mkdir(exist_ok=True)
        hook.write_text("#!/bin/sh\ntouch extra\n")
        hook.chmod(0o755)
        result = self.merge(expected=False, phase="postcheck")
        self.assertEqual(result["merge_sha"], git(self.repo, "rev-parse", "HEAD"))
        self.assertNotEqual(result["merge_sha"], self.base)
        self.assertTrue((self.repo / "extra").exists())


if __name__ == "__main__":
    unittest.main()
