# CLAUDE.md

## Commits

- Always write commit messages in **English**, even when the conversation is in another language.
- Subject line: a concrete action in the imperative mood, starting with a capitalized verb.
  - Good: `Add server audio relay fallback when direct call fails`
  - Good: `Fix video disappearing on call redraw`
  - Bad: `Fixed stuff`, `Changes`, `Llamadas: arreglos`, `feat: video`
- Common verbs: `Add`, `Fix`, `Update`, `Remove`, `Refactor`, `Rename`, `Move`, `Resize`, `Improve`.
- Keep the subject at 72 characters or fewer, with no trailing period.
- One logical change per commit. If the subject needs "and" to list unrelated changes, split the commit.
- Use an optional body, separated by a blank line, to explain *why* or list extra details.

## Python backend (`apps/api`)

- Always work inside the uv-managed venv at `apps/api/.venv`: run `uv sync` first if it is missing, and run tools with `uv run ...`.
- Add dependencies with `uv add` / `uv add --dev`, never `pip install`, so `pyproject.toml` and `uv.lock` stay in sync.
- Never commit `.venv/`.
- Before committing, run `uv run ruff check .`, `uv run ruff format --check .` and `uv run pytest`.

## Mobile app (`apps/mobile`)

- Flutter (Dart). Run `flutter analyze` and `flutter test` before committing.
- Release APKs are universal (`flutter build apk --release`, no `--split-per-abi`) and signed with the release key from `android/key.properties`, which is never committed. Publish with `tool/publish_release.py`, never by hand, so the `charla-<version>+<build>.apk` name the in-app updater relies on is kept.
