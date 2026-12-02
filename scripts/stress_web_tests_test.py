"""Stress runs that overlap each pin a core of their own instead of doubling the load on one."""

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


if __name__ == "__main__":
    unittest.main()
