"""Import a complete main CI frontend, or leave release to run full validation."""

from datetime import datetime, timedelta, timezone
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import zipfile


CHECKS = "Server / required checks"
REQUIRED = {
    "Select checks", "Frontend / lint, test and static build", "Go / static analysis",
    "Go / Linux race tests", "Security / Go vulnerabilities",
    "Generated / SQL and TypeScript drift", "Documentation / style",
    "Workflows / regression tests and actionlint", CHECKS,
    *(f"Go / native vet, tests and CGO build ({os})"
      for os in ("ubuntu-latest", "windows-latest", "macos-15")),
}


def api(path):
    return subprocess.check_output(
        ["gh", "api", f"repos/{os.environ['GITHUB_REPOSITORY']}/actions/{path}"], timeout=45)


def complete(response, run_id, sha):
    jobs = response["jobs"]
    if (response["total_count"] != len(jobs) or len(jobs) != len(REQUIRED)
            or {job["name"] for job in jobs} != REQUIRED):
        return False
    for job in jobs:
        if (job["run_id"] != run_id or job["head_sha"] != sha
                or job["status"] != "completed" or job["conclusion"] != "success"):
            return False
        if job["name"] == CHECKS and not any(
                step["name"] == "Confirm main branch validation for release"
                and step["conclusion"] == "success" for step in job["steps"]):
            return False
    return True


def reuse(repo, sha, now, destination):
    runs = json.loads(api(f"workflows/ci.yml/runs?branch=main&head_sha={sha}&status=success"))
    for run in runs["workflow_runs"]:
        # Never mix jobs and artifacts across attempts of a partially rerun workflow.
        if (run["path"] != ".github/workflows/ci.yml" or run["run_attempt"] != 1
                or run["repository"]["full_name"] != repo or run["head_repository"]["full_name"] != repo
                or run["event"] not in ("push", "workflow_dispatch") or run["head_branch"] != "main"
                or run["head_sha"] != sha or run["status"] != "completed" or run["conclusion"] != "success"
                or not timedelta() <= now - datetime.fromisoformat(run["created_at"]) <= timedelta(days=1)):
            continue
        run_id = int(run["id"])
        jobs = json.loads(api(f"runs/{run_id}/attempts/1/jobs?per_page=100"))
        if not complete(jobs, run_id, sha):
            continue
        result = json.loads(api(f"runs/{run_id}/artifacts?name=server-web-dist"))
        if result["total_count"] != 1:
            continue
        artifact, = result["artifacts"]
        if (artifact["expired"] is not False or artifact["name"] != "server-web-dist"
                or artifact["workflow_run"]["id"] != run_id or artifact["workflow_run"]["head_sha"] != sha
                or datetime.fromisoformat(artifact["expires_at"]) <= now
                or datetime.fromisoformat(artifact["created_at"]) > datetime.fromisoformat(run["updated_at"])):
            continue
        data = api(f"artifacts/{int(artifact['id'])}/zip")
        if artifact["digest"] != "sha256:" + hashlib.sha256(data).hexdigest():
            continue
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if not archive.read("index.html"):
                continue
            destination.mkdir()
            archive.extractall(destination)
        print(f"Verified main CI run {run_id} for {sha}")
        return True
    return False


if __name__ == "__main__":
    if reuse(os.environ["GITHUB_REPOSITORY"], os.environ["RELEASE_SHA"],
             datetime.now(timezone.utc), Path(os.environ["RUNNER_TEMP"]) / "validated-web-dist"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            print("verified=true", file=output)
    else:
        print("No reusable full validation. Running full release checks.")
