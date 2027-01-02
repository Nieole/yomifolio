"""Worktree-local checkpoints for check.sh and its merge-time verifier."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
import time


LOGS = Path(".tmp/check")
RECEIPT = LOGS / "receipt.json"
BASIC = "frontend web-smoke gofmt vet golangci-lint sqlc tsgen doc-style license scripts-test".split()
FULL = "go-test race cgo-build govulncheck actionlint".split()
RELEASE_FILES = {b"CHANGELOG.md", b"LICENSES/release-review.json"}


def output(*cmd, **kwargs):
    return subprocess.check_output(cmd, **kwargs).decode().strip()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(path):
    try:
        data = json.loads(path.read_bytes())
        return data if isinstance(data, dict) else {}
    except (FileNotFoundError, ValueError):
        return {}


def write(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    tmp.replace(path)


def snapshot():
    # Capture unstaged edits and new files without adding blobs to the user's object store.
    objects = output("git", "rev-parse", "--path-format=absolute", "--git-path", "objects")
    with tempfile.TemporaryDirectory(dir=LOGS.resolve()) as directory:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(directory) / "index"),
                   GIT_OBJECT_DIRECTORY=directory, GIT_ALTERNATE_OBJECT_DIRECTORIES=objects)
        subprocess.run(["git", "read-tree", "HEAD"], env=env, check=True)
        subprocess.run(["git", "add", "-A", "--", "."], env=env, check=True)
        tree = output("git", "write-tree", env=env)
        files = subprocess.check_output(["git", "ls-tree", "-rz", tree], env=env)
    code = b"\0".join(row for row in files.split(b"\0") if row.partition(b"\t")[2] not in RELEASE_FILES)
    return {"tree": tree, "code": digest(code)}


def installed_packages():
    # Include installed code without folding Vite's mutable caches into the inputs.
    base = Path("web/node_modules")
    h = hashlib.sha256()
    for root, dirs, names in os.walk(base):
        if Path(root) == base:
            dirs[:] = [d for d in dirs if d not in {".tmp", ".vite", ".vite-temp", ".vitest-cache"}]
        dirs.sort()
        for name in sorted(names):
            path = Path(root) / name
            h.update(os.fsencode(path))
            h.update(b"\0")
            h.update(hashlib.sha256(path.read_bytes()).digest())
    return h.hexdigest()


def environment():
    tools = ["go", "node", "npm", "golangci-lint", "sqlc", "python3", "git"]
    versions = {name: [shutil.which(name), output(name, "version" if name in ("go", "sqlc") else "--version")]
                for name in tools}
    versions["platform"] = platform.platform()
    versions["npm-install"] = installed_packages()
    versions["go-env"] = output("go", "env", "GOARCH", "GOOS", "CGO_ENABLED", "GOFLAGS", "GOWORK", "CC", "CXX")
    versions["env"] = {k: v for k, v in os.environ.items()
                       if k.startswith(("LC_", "VITE_", "CGO_", "GOEXPERIMENT", "GOAMD64"))
                       or k in ("TZ", "LANG", "NODE_OPTIONS", "NODE_ENV", "CI", "CHROME_PATH", "PYTHONPATH")}
    extras = sorted(Path("web").glob(".env*"))
    if os.environ.get("CHROME_PATH"):
        extras.append(Path(os.environ["CHROME_PATH"]))
        versions["chrome"] = output(os.environ["CHROME_PATH"], "--version")
    versions["files"] = {str(p): digest(p.read_bytes()) for p in extras if p.is_file()}
    return digest(json.dumps(versions, sort_keys=True).encode())


def inputs(stress):
    state = dict(snapshot(), environment=environment())
    if stress:
        state["selection"] = {
            "base": output("scripts/stress-web-tests.sh", "--print-base"),
            "rounds": int(os.environ.get("STRESS_ROUNDS") or 5),
            "burners": int(os.environ.get("STRESS_BURNERS") or 4),
        }
        if state["selection"]["rounds"] < 1 or state["selection"]["burners"] < 0:
            raise ValueError("invalid stress settings")
    return state


def fingerprint(name, state):
    source = state["tree"] if name in ("doc-style", "license", "scripts-test") else state["code"]
    key = [source, state["environment"]]
    if name == "stress":
        key.append(state["selection"])
    if name in ("frontend", "web-smoke", "go-test", "race", "cgo-build", "vet", "golangci-lint", "tsgen"):
        dist = Path("web/dist")
        if not (dist / "index.html").is_file():
            raise ValueError("missing web/dist/index.html")
        key.append([(str(p), digest(p.read_bytes())) for p in sorted(dist.rglob("*")) if p.is_file()])
    if name == "cgo-build":
        binary = Path(os.environ.get("GOTMPDIR") or ".tmp") / "yomifolio-ci"
        key.append(digest(binary.read_bytes()))
    return digest(json.dumps(key, sort_keys=True).encode())


def valid(name, state, record):
    # Expiry is measured from execution, never from the last cache hit.
    try:
        age = time.time() - record["completed"]
        return (0 <= age < (3600 if name == "govulncheck" else 86400)
                and record["key"] == fingerprint(name, state)
                and record["log"] == digest((LOGS / f"{name}.log").read_bytes()))
    except (KeyError, OSError, ValueError, TypeError):
        return False


def required(full, stress):
    return BASIC + (FULL if full else []) + (["stress"] if stress else [])


def validate(data, args):
    if type(data.get("schema")) is not int or data["schema"] != 1 or data.get("status") != "passed":
        raise ValueError("no completed check")
    for tier in ("full", "stress"):
        if type(data.get(tier)) is not bool or (getattr(args, tier) and not data[tier]):
            raise ValueError(f"missing or invalid {tier} tier")
    state = inputs(data["stress"])
    if data["tree"] != args.tree or any(data[k] != v for k, v in state.items()):
        raise ValueError("tree, environment or stress selection changed")
    for name in required(data["full"], data["stress"]):
        if not valid(name, state, data["steps"][name]):
            raise ValueError(f"missing, expired or stale evidence: {name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["start", "lookup", "record", "finish", "verify"])
    parser.add_argument("name", nargs="?", choices=BASIC + FULL + ["stress"])
    parser.add_argument("--tree")
    for flag in ("full", "stress", "fresh", "failed"):
        parser.add_argument("--" + flag, action="store_true")
    args = parser.parse_args()
    if args.action == "start":
        RECEIPT.unlink(missing_ok=True)
        write(RECEIPT, dict(inputs(args.stress), schema=1, status="running", steps={},
                            full=args.full, stress=args.stress, fresh=args.fresh))
        return
    data = read(RECEIPT)
    if args.action == "verify":
        validate(data, args)
        return
    if data.get("status") != "running":
        raise ValueError("no active check")
    if args.action == "finish":
        data["status"] = "failed" if args.failed else "passed"
        if not args.failed:
            args.tree = data["tree"]
            validate(data, args)
        write(RECEIPT, data)
        return
    name = args.name
    cache = LOGS / f"{name}.json"
    if args.action == "lookup":
        record = read(cache)
        if data["fresh"] or not valid(name, data, record):
            cache.unlink(missing_ok=True)
            return 1
    else:
        if snapshot()["tree"] != data["tree"]:
            raise ValueError("worktree changed during checks")
        record = dict(key=fingerprint(name, data), completed=time.time(),
                      log=digest((LOGS / f"{name}.log").read_bytes()))
        write(cache, record)
    data["steps"][name] = dict(record, reused=args.action == "lookup")
    write(RECEIPT, data)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, OSError, subprocess.CalledProcessError, ValueError, TypeError) as exc:
        print(f"check evidence: {exc}", file=sys.stderr)
        sys.exit(2)
