#!/usr/bin/env bash
set -euo pipefail

exec python3 -I - "$@" <<'PY'
import argparse
import json
from pathlib import Path
import subprocess
import sys


def run(path, *args):
    result = subprocess.run(args, cwd=path, capture_output=True, text=True, errors="replace")
    if result.returncode:
        detail = result.stderr.strip() or result.stdout.strip()
        raise RuntimeError(f"{path}: {' '.join(map(str, args))} failed ({result.returncode}) {detail}")
    return result.stdout.rstrip("\n")


def git(path, *args):
    return run(path, "git", *args)


def branch(path):
    ref = git(path, "symbolic-ref", "--quiet", "HEAD")
    if not ref.startswith("refs/heads/"):
        raise RuntimeError(f"{path}: expected a local branch")
    return ref[len("refs/heads/"):]


def check(path, name, sha):
    if branch(path) != name or git(path, "rev-parse", "HEAD") != sha:
        raise RuntimeError(f"{path}: expected {name} at {sha}")
    if git(path, "status", "--porcelain", "-uall", "--ignore-submodules=none"):
        raise RuntimeError(f"{path}: dirty worktree")
    git_dir = Path(git(path, "rev-parse", "--absolute-git-dir"))
    for marker in ("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-apply",
                   "rebase-merge", "sequencer", "BISECT_START", "index.lock"):
        if (git_dir / marker).exists():
            raise RuntimeError(f"{path}: operation in progress ({marker})")


def merge(args, result):
    repo = Path(git(".", "rev-parse", "--show-toplevel"))
    ticket = args.ticket.resolve()
    if ticket != Path(git(ticket, "rev-parse", "--show-toplevel")).resolve():
        raise RuntimeError("expected ticket worktree root")
    if not (repo / ".git").exists() or repo.resolve() == ticket:
        raise RuntimeError("expected separate worktrees")
    if git(repo, "rev-parse", "--path-format=absolute", "--git-common-dir") != git(
            ticket, "rev-parse", "--path-format=absolute", "--git-common-dir"):
        raise RuntimeError("worktrees belong to different repositories")

    lock = Path(git(repo, "rev-parse", "--absolute-git-dir")) / "merge-ticket.lock"
    lock.mkdir()
    try:
        name = branch(ticket)
        if name == args.integration or args.ticket_sha == args.integration_sha:
            raise RuntimeError("expected a distinct ticket branch ahead of integration")
        check(repo, args.integration, args.integration_sha)
        check(ticket, name, args.ticket_sha)
        git(repo, "merge-base", "--is-ancestor", args.integration_sha, args.ticket_sha)
        tree = git(repo, "rev-parse", args.ticket_sha + "^{tree}")
        result.update(ticket_branch=name, tree=tree)
        flags = [f"--{tier}" for tier in ("full", "stress") if getattr(args, tier)]
        run(ticket, sys.executable, "-B", repo / "scripts/check_evidence.py", "verify", "--tree", tree, *flags)

        check(ticket, name, args.ticket_sha)
        check(repo, args.integration, args.integration_sha)
        result["phase"] = "merge"
        git(repo, "merge", "--no-ff", "--no-edit", "--no-autostash", "--no-overwrite-ignore",
            "--no-squash", "--commit", "-m", f"merge: integrate {name} into {args.integration}", args.ticket_sha)
        result["phase"] = "postcheck"
        merged = git(repo, "rev-parse", "HEAD")
        result["merge_sha"] = merged
        if git(repo, "show", "-s", "--format=%P %T", merged) != f"{args.integration_sha} {args.ticket_sha} {tree}":
            raise RuntimeError("unexpected merge parents or tree")
        check(ticket, name, args.ticket_sha)
        check(repo, args.integration, merged)
    finally:
        lock.rmdir()


parser = argparse.ArgumentParser(
    prog="scripts/merge-ticket.sh",
    description="在集成工作树用已验证的工单创建本地 --no-ff 合并。两个 SHA 均须完整。",
    epilog="输出 JSON。merge 或 postcheck 阶段失败时请检查 Git 状态，脚本不自动回滚。")
parser.add_argument("--integration", required=True, help="当前集成分支名")
parser.add_argument("--integration-sha", required=True, help="预期集成提交")
parser.add_argument("--ticket", type=Path, required=True, help="同仓库工单工作树根目录")
parser.add_argument("--ticket-sha", required=True, help="预期工单提交")
parser.add_argument("--full", action="store_true", help="要求检查记录包含全量验证")
parser.add_argument("--stress", action="store_true", help="要求检查记录包含压力验证")
args = parser.parse_args()
result = dict(vars(args), ticket=str(args.ticket), phase="precheck")
try:
    merge(args, result)
except (RuntimeError, OSError) as error:
    print(json.dumps(dict(result, status="failed", error=str(error)), ensure_ascii=False))
    sys.exit(1)
print(json.dumps(dict(result, status="merged", phase="done"), ensure_ascii=False))
PY
