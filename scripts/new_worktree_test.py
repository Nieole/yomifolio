"""A worktree branch cut from a base remembers it, so the stress tier compares against that base."""

import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().with_name("new-worktree.sh")


def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, text=True).stdout.strip()


class NewWorktreeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name) / "main"
        (self.repo / "scripts").mkdir(parents=True)
        (self.repo / "web" / "dist").mkdir(parents=True)
        subprocess.run(["git", "init", "-q", "-b", "main", str(self.repo)], check=True)
        git(self.repo, "config", "user.name", "test")
        git(self.repo, "config", "user.email", "test@example.invalid")
        shutil.copy(SCRIPT, self.repo / "scripts")
        (self.repo / "web" / "web.go").write_text("package web\n", encoding="utf-8")
        git(self.repo, "add", "scripts", "web/web.go")
        git(self.repo, "commit", "-q", "-m", "main")
        git(self.repo, "branch", "integration")

    def create(self, *args):
        run = subprocess.run(["bash", "scripts/new-worktree.sh", *args], cwd=self.repo,
                             env=os.environ, capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)

    def test_a_new_branch_records_the_base_it_was_cut_from(self):
        self.create("t01", "ticket-01", "integration")
        self.assertEqual(git(self.repo, "config", "branch.ticket-01.stressBase"), "integration")

    def test_a_new_branch_without_a_base_records_main(self):
        self.create("fix", "fix-thing")
        self.assertEqual(git(self.repo, "config", "branch.fix-thing.stressBase"), "main")


if __name__ == "__main__":
    unittest.main()
