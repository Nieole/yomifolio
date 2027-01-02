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
        second = self.start(rounds=1)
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
        self.bin = Path(tmp.name) / "bin"
        self.bin.mkdir()
        self.stub("npx", """#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

if sys.argv[2] == 'list':
    print(json.dumps([{'file': str(p.resolve())} for p in Path('src').glob('*.test.ts')]))
    sys.exit(int(os.getenv('LIST_STATUS', '0')))
flag = next(arg for arg in sys.argv if arg.startswith('--outputFile='))
out = Path(flag.split('=', 1)[1])
files = sys.argv[sys.argv.index(flag) + 1:]
if out.name == 'r2.json' and 'OMIT' in os.environ:
    files = files[:-int(os.environ['OMIT']):]
    if 'REPLACE' in os.environ:
        files.append('src/unrelated.test.ts')
results = [{'name': str(Path(f).resolve()), 'status': 'passed', 'assertionResults': []} for f in files]
out.write_text(json.dumps({'testResults': results, 'success': True}))
sys.exit(int(os.getenv('RUN_STATUS', '0')))
""")
        self.stub("taskset", '#!/bin/sh\nshift 2\nexec "$@"\n')
        self.env = {**os.environ, "PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}", "STRESS_BURNERS": "0"}
        self.env.pop("STRESS_BASE", None)

    def stub(self, name, content):
        path = self.bin / name
        path.write_text(content, encoding="utf-8")
        path.chmod(0o755)

    def stress(self, *files, rounds=2, **env):
        return subprocess.run(["bash", "scripts/stress-web-tests.sh", "--rounds", str(rounds), *files],
                              cwd=self.repo, env={**self.env, **env}, capture_output=True, text=True)

    def test_changed_files_include_untracked_and_modified_in_stable_order(self):
        src = self.repo / "web/src"
        (src / "integration.test.ts").write_text("changed")
        (src / "ignored.ts").touch()
        names = ["Z.test.ts", "a.test.ts", "空 格.test.ts", "a-B.test.ts"]
        for name in names:
            (src / name).touch()
        run = self.stress("--base", "integration", LC_ALL="C")
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        out, = (self.repo / ".tmp/stress").iterdir()
        expected = sorted("src/" + n for n in names + ["ticket.test.ts", "integration.test.ts"])
        for manifest in ["expected.txt", "r1.txt", "r2.txt"]:
            self.assertEqual((out / manifest).read_text().splitlines(), expected)

    def test_partial_enumeration_is_fatal(self):
        real_git = shutil.which("git")
        for command in ["diff", "ls-files", "list"]:
            with self.subTest(command=command):
                self.stub("git", f"""#!/bin/sh
"{real_git}" "$@" || exit $?
if [ "$1" = "{command}" ]; then exit 17; fi
""")
                run = self.stress(LIST_STATUS="17" if command == "list" else "0")
                self.assertEqual(run.returncode, 2, run.stdout + run.stderr)
                self.assertIn("STRESS DONE exit=2", run.stdout)
                self.assertNotIn("轮全绿", run.stdout)

    def test_missing_three_of_twenty_two_in_second_round(self):
        for i in range(20):
            (self.repo / f"web/src/test{i}.test.ts").touch()
        run = self.stress(OMIT="3")
        self.assertEqual(run.returncode, 1, run.stdout + run.stderr)
        self.assertIn("第 2 轮漏测", run.stdout)
        out, = (self.repo / ".tmp/stress").iterdir()
        self.assertEqual(len((out / "expected.txt").read_text().splitlines()), 22)
        self.assertEqual(len((out / "r2.txt").read_text().splitlines()), 19)

    def test_explicit_files_bypass_discovery_and_verify_names_even_when_counts_match(self):
        run = self.stress("web/src/ticket.test.ts", LIST_STATUS="17", OMIT="1", REPLACE="1")
        self.assertEqual(run.returncode, 1, run.stdout + run.stderr)
        self.assertIn("第 2 轮漏测：src/ticket.test.ts", run.stdout)
        self.assertIn("第 2 轮额外执行：src/unrelated.test.ts", run.stdout)

    def test_successful_report_does_not_hide_runner_error(self):
        run = self.stress(RUN_STATUS="17")
        self.assertEqual(run.returncode, 1, run.stdout + run.stderr)
        self.assertIn("退出码 17", run.stdout)

    def test_zero_rounds_cannot_look_like_a_success(self):
        self.assertEqual(self.stress(rounds=0).returncode, 2)

    def stressed(self):
        run = self.stress(rounds=1)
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
