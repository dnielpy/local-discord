from tests.conftest import register


async def test_register_login_and_profile(client):
    admin = await register(client, "admin")
    response = await client.get("/api/me", cookies=admin)
    assert response.json()["user"]["isAdmin"] is True
    duplicate = await client.post("/api/register", json={"username": "ADMIN", "password": "secret123"})
    assert duplicate.status_code == 409
    assert duplicate.json()["field"] == "username"
    bad_login = await client.post("/api/login", json={"username": "admin", "password": "nope"})
    assert bad_login.status_code == 401


async def test_default_channels_exist_and_messages_flow(client):
    alice = await register(client, "alice")
    sent = await client.post("/api/messages", json={"channel": "c:1", "content": "hola"}, cookies=alice)
    assert sent.status_code == 200
    message_id = sent.json()["message"]["id"]
    reacted = await client.post(f"/api/messages/{message_id}/reactions", json={"emoji": "🔥"}, cookies=alice)
    assert reacted.json()["message"]["reactions"] == [{"emoji": "🔥", "users": [1]}]
    page = await client.get("/api/messages", params={"channel": "c:1"}, cookies=alice)
    assert [m["content"] for m in page.json()["messages"]] == ["hola"]
    assert page.json()["messages"][0]["attachment"] is None
    assert page.json()["reads"] == {}


async def test_direct_messages_are_private(client):
    alice = await register(client, "alice")
    await register(client, "bob")
    carol = await register(client, "carol")
    ok = await client.post("/api/messages", json={"channel": "d:1:2", "content": "hi"}, cookies=alice)
    assert ok.status_code == 200
    denied = await client.get("/api/messages", params={"channel": "d:1:2"}, cookies=carol)
    assert denied.status_code == 403


async def test_group_lifecycle(client):
    alice = await register(client, "alice")
    bob = await register(client, "bob")
    created = await client.post("/api/groups", json={"members": [2], "name": "amigos"}, cookies=alice)
    group = created.json()["group"]
    assert group["members"] == [1, 2]
    await client.post(f"/api/groups/{group['id']}/leave", cookies=alice)
    inbox = await client.get("/api/dms", cookies=bob)
    assert f"g:{group['id']}" in inbox.json()["groupActivity"]


async def test_last_text_channel_cannot_be_deleted(client):
    admin = await register(client, "admin")
    sent = await client.post("/api/messages", json={"channel": "c:2", "content": "idea"}, cookies=admin)
    assert sent.status_code == 200
    assert (await client.delete("/api/channels/1", cookies=admin)).status_code == 200
    assert (await client.delete("/api/channels/2", cookies=admin)).status_code == 400


async def test_admin_overview_requires_admin(client):
    await register(client, "admin")
    bob = await register(client, "bob")
    assert (await client.get("/api/admin/overview", cookies=bob)).status_code == 403


async def test_file_attachments_upload_and_download(client):
    alice = await register(client, "alice")
    apk = b"PK\x03\x04fake-apk"
    uploaded = await client.post(
        "/api/upload",
        content=apk,
        headers={"content-type": "application/vnd.android.package-archive"},
        cookies=alice,
    )
    assert uploaded.status_code == 200, uploaded.text
    name = uploaded.json()["file"]
    assert name.endswith(".apk")
    sent = await client.post(
        "/api/messages",
        json={"channel": "c:1", "content": "app", "attachment": {"file": name, "name": "charla.apk", "size": len(apk)}},
        cookies=alice,
    )
    assert sent.json()["message"]["attachment"]["name"] == "charla.apk"
    downloaded = await client.get(f"/uploads/{name}", cookies=alice)
    assert downloaded.content == apk
    assert downloaded.headers["content-type"] == "application/vnd.android.package-archive"
    assert downloaded.headers["content-disposition"].startswith("attachment")


async def test_generic_upload_type_uses_file_name(client):
    alice = await register(client, "alice")
    generic = {"content-type": "application/octet-stream"}
    by_name = await client.post("/api/upload?name=manual.pdf", content=b"%PDF-1.7", headers=generic, cookies=alice)
    assert by_name.status_code == 200
    assert by_name.json()["file"].endswith(".pdf")
    unknown = await client.post("/api/upload?name=run.exe", content=b"MZ", headers=generic, cookies=alice)
    assert unknown.status_code == 415


async def test_sessions_store_only_token_hashes(client):
    from sqlalchemy import select

    from app.core.database import Database
    from app.core.security import hash_session_token
    from app.models import Session
    from tests.conftest import TEST_DATABASE_URL

    alice = await register(client, "alice")
    token = alice["charla_session"]
    database = Database(TEST_DATABASE_URL)
    async with database.session() as session:
        stored = (await session.execute(select(Session.token_hash))).scalars().all()
    await database.engine.dispose()
    assert stored == [hash_session_token(token)]
    assert (await client.get("/api/me", cookies=alice)).status_code == 200
    await client.post("/api/logout", cookies=alice)
    assert (await client.get("/api/me", cookies=alice)).status_code == 401
