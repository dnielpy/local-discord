"""Watches GitHub and republishes the app whenever someone pushes changes to apps/mobile.

Run from the repo root and leave it open (Ctrl+C stops it):

    $env:CHARLA_USER = "..."; $env:CHARLA_PASSWORD = "..."
    uv run --project apps/api python apps/mobile/tool/watch_releases.py

Every --interval seconds it fetches origin/main. When there are new commits it pulls them, and if any touch
apps/mobile it runs the tests, bumps the build number, builds the universal release APK, publishes it to the
release channel (like publish_release.py) and pushes the "Bump mobile app version" commit, so every device
gets the update. Commits that only touch the API or the web are pulled but do not trigger a release.

It needs a clean working tree on main: it never touches uncommitted work, it waits until there is none.
"""

import argparse
import os
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from publish_release import MOBILE, PUBSPEC, build_apk, bump_build, credentials, publish

REPO = MOBILE.parents[1]
MOBILE_PREFIX = "apps/mobile/"
GIT_ENV = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never"}


def log(text: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {text}", flush=True)


def git(*args: str) -> str:
    result = subprocess.run(
        ["git", *args],
        check=False,
        cwd=REPO,
        env=GIT_ENV,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if result.returncode != 0:
        raise RuntimeError(
            f"git {' '.join(args)} failed: {result.stderr.strip() or result.stdout.strip()}"
        )
    return result.stdout.strip()


def flutter(*args: str) -> None:
    subprocess.run(
        ["flutter", *args], cwd=MOBILE, check=True, shell=sys.platform == "win32"
    )


def new_commits() -> tuple[str, list[str], list[str]] | None:
    """Pulls origin/main; returns (old head, commit subjects, changed paths) or None when there is nothing new."""
    git("fetch", "--quiet", "origin", "main")
    if git("rev-list", "--count", "HEAD..origin/main") == "0":
        return None
    if git("rev-parse", "--abbrev-ref", "HEAD") != "main":
        raise RuntimeError("the repo is not on main")
    if git("status", "--porcelain", "--untracked-files=no"):
        raise RuntimeError(
            "there are uncommitted changes; commit or stash them so it can pull"
        )
    old = git("rev-parse", "HEAD")
    git("pull", "--quiet", "--rebase", "origin", "main")
    subjects = git("log", "--format=%s", f"{old}..HEAD").splitlines()
    paths = git("diff", "--name-only", old, "HEAD").splitlines()
    return old, subjects, paths


def release(
    args: argparse.Namespace, user: str, password: str, subjects: list[str]
) -> None:
    flutter("pub", "get")
    flutter("test")
    version, build = bump_build()
    name = f"charla-{version}+{build}.apk"
    log(f"Building {name}")
    changes = "\n".join(f"- {subject}" for subject in subjects[:10])
    try:
        build_apk()
        publish(
            args.server,
            args.channel,
            user,
            password,
            name,
            f"Charla {version}+{build}\n{changes}".strip(),
        )
    except BaseException:
        # Leave the tree clean so the next check can still pull.
        git("checkout", "--", str(PUBSPEC.relative_to(REPO)))
        raise
    git("add", str(PUBSPEC.relative_to(REPO)))
    git("commit", "--quiet", "-m", f"Bump mobile app version to {version}+{build}")
    try:
        git("push", "--quiet", "origin", "main")
    except RuntimeError:
        # Someone pushed meanwhile: put the bump on top of their work and try once more.
        git("pull", "--quiet", "--rebase", "origin", "main")
        git("push", "--quiet", "origin", "main")
    log(f"Published {name} and pushed the version bump")


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--interval", type=int, default=60, help="seconds between checks (default 60)"
    )
    parser.add_argument("--server", default="https://10.40.43.100:8000")
    parser.add_argument(
        "--channel",
        default="c:5",
        help="release channel; must match releaseChannel in the app",
    )
    parser.add_argument(
        "--now",
        action="store_true",
        help="publish a release right away, then keep watching",
    )
    parser.add_argument(
        "--once", action="store_true", help="check a single time and exit"
    )
    args = parser.parse_args()
    user, password = credentials()

    if args.now:
        release(args, user, password, git("log", "-1", "--format=%s").splitlines())
    log(f"Watching origin/main every {args.interval}s (Ctrl+C to stop)")
    while True:
        try:
            pulled = new_commits()
            if pulled:
                old, subjects, paths = pulled
                log(f"Pulled {len(subjects)} commit(s) since {old[:7]}: {subjects[0]}")
                if any(path.startswith(MOBILE_PREFIX) for path in paths):
                    release(args, user, password, subjects)
                else:
                    log("No changes in apps/mobile, nothing to publish")
        except (RuntimeError, subprocess.CalledProcessError) as error:
            log(f"Skipped: {error}")
        if args.once:
            break
        time.sleep(args.interval)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        log("Stopped")
