"""Builds the universal release APK and publishes it to the release channel, where the app picks it up as an update.

Run from the repo root (httpx comes from the API's dev dependencies):

    $env:CHARLA_USER = "..."; $env:CHARLA_PASSWORD = "..."
    uv run --project apps/api python apps/mobile/tool/publish_release.py "app mobile lista, qa pendiente"

It bumps the build number in pubspec.yaml (commit that change afterwards), builds with the release key from
apps/mobile/android/key.properties and uploads the APK as charla-<version>+<build>.apk.
"""

import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import httpx

MOBILE = Path(__file__).resolve().parents[1]
PUBSPEC = MOBILE / "pubspec.yaml"
APK = MOBILE / "build/app/outputs/flutter-apk/app-release.apk"
VERSION_LINE = re.compile(r"^version:\s*(\d+\.\d+\.\d+)\+(\d+)\s*$", re.MULTILINE)


def bump_build() -> tuple[str, int]:
    text = PUBSPEC.read_text(encoding="utf-8")
    match = VERSION_LINE.search(text)
    if not match:
        sys.exit("pubspec.yaml needs a version like 0.2.0+2")
    version, build = match.group(1), int(match.group(2)) + 1
    PUBSPEC.write_text(VERSION_LINE.sub(f"version: {version}+{build}", text, count=1), encoding="utf-8")
    return version, build


def current_version() -> tuple[str, int]:
    match = VERSION_LINE.search(PUBSPEC.read_text(encoding="utf-8"))
    if not match:
        sys.exit("pubspec.yaml needs a version like 0.2.0+2")
    return match.group(1), int(match.group(2))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("message", help="text posted with the APK")
    parser.add_argument("--server", default="https://10.40.43.100:8000")
    parser.add_argument("--channel", default="c:5", help="release channel; must match releaseChannel in the app")
    parser.add_argument("--no-bump", action="store_true", help="publish the current build number as is")
    parser.add_argument("--no-build", action="store_true", help="upload the APK that is already built")
    args = parser.parse_args()

    if not (MOBILE / "android/key.properties").exists():
        sys.exit("android/key.properties is missing: a debug-signed APK cannot update the installed app.")
    user, password = os.environ.get("CHARLA_USER"), os.environ.get("CHARLA_PASSWORD")
    if not user or not password:
        sys.exit("Set CHARLA_USER and CHARLA_PASSWORD.")

    version, build = current_version() if args.no_bump else bump_build()
    if not args.no_build:
        flutter = shutil.which("flutter") or sys.exit("flutter is not on PATH")
        subprocess.run([flutter, "build", "apk", "--release"], cwd=MOBILE, check=True)
    name = f"charla-{version}+{build}.apk"
    data = APK.read_bytes()
    print(f"Publishing {name} ({len(data) / 1024 / 1024:.1f} MB) to {args.channel}")

    # The LAN server uses a self-signed certificate.
    with httpx.Client(base_url=args.server, verify=False, timeout=600) as http:
        login = http.post("/api/login", json={"username": user, "password": password})
        if login.status_code != 200:
            sys.exit(f"Login failed: {login.text}")
        upload = http.post(
            "/api/upload",
            params={"name": name},
            headers={"content-type": "application/vnd.android.package-archive"},
            content=data,
        )
        if upload.status_code != 200:
            sys.exit(f"Upload failed ({upload.status_code}): {upload.text[:300]}")
        attachment = {"file": upload.json()["file"], "name": name, "size": len(data)}
        message = {"channel": args.channel, "content": args.message, "attachment": attachment}
        sent = http.post("/api/messages", json=message)
        if sent.status_code != 200:
            sys.exit(f"Message failed ({sent.status_code}): {sent.text}")
    print(f"Published {name}. Commit the version bump in apps/mobile/pubspec.yaml.")


if __name__ == "__main__":
    main()
