import argparse
import asyncio
import json
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import func, insert, select, text
from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from app.core.clock import from_millis
from app.core.config import get_settings
from app.core.security import hash_session_token
from app.models import Ban, Channel, Group, GroupMember, Message, Reaction, Session, User

REACTION_EPOCH = datetime(2000, 1, 1, tzinfo=UTC)
SEQUENCED_TABLES = ("users", "channels", "messages", "groups")


def _rows(source: sqlite3.Connection, query: str) -> list[sqlite3.Row]:
    return source.execute(query).fetchall()


def _columns(source: sqlite3.Connection, table: str) -> set[str]:
    return {row["name"] for row in source.execute(f"PRAGMA table_info({table})")}


def _users(source: sqlite3.Connection) -> list[dict]:
    columns = _columns(source, "users")
    return [
        {
            "id": row["id"],
            "username": row["username"],
            "display_name": row["display_name"],
            "password_hash": row["password_hash"],
            "avatar_color": row["avatar_color"],
            "avatar_path": row["avatar_path"],
            "banner_color": row["banner_color"],
            "about": row["about"] or "",
            "status": row["status"] or "online",
            "custom_status": row["custom_status"] or "",
            "register_ip": row["register_ip"] if "register_ip" in columns else None,
            "last_ip": row["last_ip"] if "last_ip" in columns else None,
            "banned": bool(row["banned"]) if "banned" in columns else False,
            "created_at": from_millis(row["created_at"]),
            "last_seen": from_millis(row["last_seen"]),
            "last_active": from_millis(row["last_active"]) if "last_active" in columns else None,
        }
        for row in _rows(source, "SELECT * FROM users ORDER BY id")
    ]


def _channels(source: sqlite3.Connection) -> list[dict]:
    has_creator = "created_by" in _columns(source, "channels")
    return [
        {
            "id": row["id"],
            "name": row["name"],
            "kind": row["kind"],
            "topic": row["topic"] or "",
            "position": row["position"] or 0,
            "created_by": row["created_by"] if has_creator else None,
        }
        for row in _rows(source, "SELECT * FROM channels ORDER BY id")
    ]


def _messages(source: sqlite3.Connection, user_ids: set[int]) -> list[dict]:
    return [
        {
            "id": row["id"],
            "conversation": row["channel"],
            "author_id": row["author_id"],
            "content": row["content"] or "",
            "attachment": json.loads(row["attachment"]) if row["attachment"] else None,
            "reply_to_id": row["reply_to"],
            "pinned": bool(row["pinned"]),
            "edited_at": from_millis(row["edited_at"]),
            "created_at": from_millis(row["created_at"]),
        }
        for row in _rows(source, "SELECT * FROM messages ORDER BY id")
        if row["author_id"] in user_ids
    ]


def _reactions(source: sqlite3.Connection, message_ids: set[int]) -> list[dict]:
    return [
        {
            "message_id": row["message_id"],
            "user_id": row["user_id"],
            "emoji": row["emoji"],
            "created_at": REACTION_EPOCH + timedelta(milliseconds=row["rowid"]),
        }
        for row in _rows(source, "SELECT rowid, * FROM reactions ORDER BY rowid")
        if row["message_id"] in message_ids
    ]


def _groups(source: sqlite3.Connection) -> list[dict]:
    return [
        {
            "id": row["id"],
            "name": row["name"] or "",
            "owner_id": row["owner_id"],
            "color": row["color"],
            "created_at": from_millis(row["created_at"]),
        }
        for row in _rows(source, "SELECT * FROM groups ORDER BY id")
    ]


def _group_members(source: sqlite3.Connection) -> list[dict]:
    return [
        {"group_id": row["group_id"], "user_id": row["user_id"], "joined_at": from_millis(row["joined_at"])}
        for row in _rows(source, "SELECT * FROM group_members")
    ]


def _sessions(source: sqlite3.Connection) -> list[dict]:
    return [
        {
            "token_hash": hash_session_token(row["token"]),
            "user_id": row["user_id"],
            "created_at": from_millis(row["created_at"]),
        }
        for row in _rows(source, "SELECT * FROM sessions")
    ]


def _bans(source: sqlite3.Connection, user_ids: set[int]) -> list[dict]:
    return [
        {
            "ip": row["ip"],
            "user_id": row["user_id"] if row["user_id"] in user_ids else None,
            "created_at": from_millis(row["created_at"]),
        }
        for row in _rows(source, "SELECT * FROM bans")
    ]


async def _ensure_empty(target: AsyncConnection, force: bool) -> None:
    existing = (await target.execute(select(func.count()).select_from(User))).scalar_one()
    if existing and not force:
        raise SystemExit("The target database already has users. Pass --force to replace its data.")
    await target.execute(
        text("TRUNCATE reactions, messages, group_members, groups, sessions, bans, channels, users CASCADE")
    )


async def _reset_sequences(target: AsyncConnection) -> None:
    for table in SEQUENCED_TABLES:
        await target.execute(
            text(
                f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                f"COALESCE((SELECT MAX(id) FROM {table}), 0) + 1, false)"
            )
        )


async def import_database(sqlite_path: Path, database_url: str, force: bool) -> dict[str, int]:
    source = sqlite3.connect(f"file:{sqlite_path}?mode=ro", uri=True)
    source.row_factory = sqlite3.Row
    users = _users(source)
    user_ids = {user["id"] for user in users}
    groups = _groups(source)
    group_ids = {group["id"] for group in groups if group["owner_id"] in user_ids}
    groups = [group for group in groups if group["id"] in group_ids]
    channels = _channels(source)
    for channel in channels:
        if channel["created_by"] not in user_ids:
            channel["created_by"] = None
    messages = _messages(source, user_ids)
    message_ids = {message["id"] for message in messages}
    plan = [
        (User, users),
        (Channel, channels),
        (Session, [s for s in _sessions(source) if s["user_id"] in user_ids]),
        (Group, groups),
        (GroupMember, [m for m in _group_members(source) if m["group_id"] in group_ids and m["user_id"] in user_ids]),
        (Message, messages),
        (Reaction, [r for r in _reactions(source, message_ids) if r["user_id"] in user_ids]),
        (Ban, _bans(source, user_ids)),
    ]
    source.close()

    engine = create_async_engine(database_url)
    counts: dict[str, int] = {}
    async with engine.begin() as target:
        await _ensure_empty(target, force)
        for model, rows in plan:
            if rows:
                await target.execute(insert(model), rows)
            counts[model.__tablename__] = len(rows)
        await _reset_sequences(target)
    await engine.dispose()
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description="Copy the legacy SQLite database into Postgres.")
    parser.add_argument("sqlite_path", type=Path)
    parser.add_argument("--database-url", default=get_settings().database_url)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    counts = asyncio.run(import_database(args.sqlite_path, args.database_url, args.force))
    for table, count in counts.items():
        print(f"{table}: {count}")


if __name__ == "__main__":
    main()
