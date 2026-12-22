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
    response = await client.delete("/api/channels/1", cookies=admin)
    assert response.status_code == 400


async def test_admin_overview_requires_admin(client):
    await register(client, "admin")
    bob = await register(client, "bob")
    assert (await client.get("/api/admin/overview", cookies=bob)).status_code == 403
