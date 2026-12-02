"""Stress runs pin a core each and pick the tests the branch changed since the base it was cut from."""

import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().with_name("stress-web-tests.sh")
CORE = re.compile(r"核 (\d+)")


@unittest.skipUnless(shutil.which("taskset") and shutil.which("flock"), "needs Linux taskset and flock")
class CoreClaimTests(unittest.TestCase):
    def setUp(self):
        if int(subprocess.run(["nproc"], capture_output=True, text=True, check=True).stdout) < 2:
            self.skipTest("needs at least two cores")
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name) / "tree"
        (self.repo / "scripts").mkdir(parents=True)
        (self.repo / "web").mkdir()
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True)
        shutil.copy(SCRIPT, self.repo / "scripts")
        # The fake npx stands in for a vitest round that is still running when the second run starts.
        bin_dir = Path(tmp.name) / "bin"
        bin_dir.mkdir()
        (bin_dir / "npx").write_text("#!/bin/sh\nsleep 5\n", encoding="utf-8")
        (bin_dir / "npx").chmod(0o755)
        self.env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "STRESS_BURNERS": "0"}

    def start(self, rounds):
        return subprocess.Popen(
            ["bash", "scripts/stress-web-tests.sh", "--rounds", str(rounds), "src/a.test.ts"],
            cwd=self.repo, env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        )

    def core(self, run):
        for line in run.stdout:
            if match := CORE.match(line):
                return int(match.group(1))
        self.fail("the run never said which core it pinned")

    def test_overlapping_runs_from_one_tree_pin_different_cores(self):
        first = self.start(rounds=1)
        self.addCleanup(first.stdout.close)
        self.addCleanup(first.wait)
        self.addCleanup(first.kill)
        held = self.core(first)
        second = self.start(rounds=0)
        try:
            self.assertNotEqual(self.core(second), held)
        finally:
            second.kill()
            second.wait()
            second.stdout.close()


def git(repo, *args):
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)


@unittest.skipUnless(shutil.which("taskset") and shutil.which("flock"), "needs Linux taskset and flock")
class BaseTests(unittest.TestCase):
    """A ticket cut from an integration branch stresses its own tests, not the whole integration branch's."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name) / "tree"
        (self.repo / "scripts").mkdir(parents=True)
        (self.repo / "web" / "src").mkdir(parents=True)
        git(self.repo.parent, "init", "-q", "-b", "main", str(self.repo))
        git(self.repo, "config", "user.name", "test")
        git(self.repo, "config", "user.email", "test@example.invalid")
        shutil.copy(SCRIPT, self.repo / "scripts")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "main")
        git(self.repo, "switch", "-q", "-c", "integration")
        (self.repo / "web" / "src" / "integration.test.ts").write_text("", encoding="utf-8")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "integration")
        git(self.repo, "switch", "-q", "-c", "ticket")
        (self.repo / "web" / "src" / "ticket.test.ts").write_text("", encoding="utf-8")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-q", "-m", "ticket")
        # The fake npx lists every test file and runs none, since these runs ask for no rounds.
        bin_dir = Path(tmp.name) / "bin"
        bin_dir.mkdir()
        (bin_dir / "npx").write_text(
            "#!/bin/sh\nprintf 'src/integration.test.ts\\nsrc/ticket.test.ts\\n'\n", encoding="utf-8")
        (bin_dir / "npx").chmod(0o755)
        self.env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "STRESS_BURNERS": "0"}
        self.env.pop("STRESS_BASE", None)

    def stressed(self):
        run = subprocess.run(["bash", "scripts/stress-web-tests.sh", "--rounds", "0"],
                             cwd=self.repo, env=self.env, capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        for line in run.stdout.splitlines():
            if CORE.match(line):
                return sorted(line.split("：", 1)[1].split())
        self.fail(f"the run never listed its files:\n{run.stdout}")

    def test_a_branch_without_a_recorded_base_stresses_everything_since_main(self):
        self.assertEqual(self.stressed(), ["src/integration.test.ts", "src/ticket.test.ts"])

    def test_a_branch_stresses_only_what_it_changed_since_its_recorded_base(self):
        git(self.repo, "config", "branch.ticket.stressBase", "integration")
        self.assertEqual(self.stressed(), ["src/ticket.test.ts"])

    def test_a_recorded_base_that_is_gone_falls_back_to_main(self):
        git(self.repo, "config", "branch.ticket.stressBase", "deleted-integration")
        self.assertEqual(self.stressed(), ["src/integration.test.ts", "src/ticket.test.ts"])


if __name__ == "__main__":
    unittest.main()
