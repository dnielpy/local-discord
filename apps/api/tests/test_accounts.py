from tests.conftest import register


async def _login(client, username, password):
    client.cookies.clear()
    return await client.post("/api/login", json={"username": username, "password": password})


async def test_account_locks_after_five_failed_logins(client):
    await register(client, "bob")
    for remaining in (4, 3, 2, 1):
        response = await _login(client, "bob", "wrong")
        assert response.status_code == 401
        assert f"Te quedan {remaining}" in response.json()["error"]
    locked = await _login(client, "bob", "wrong")
    assert locked.status_code == 423
    assert locked.json()["locked"] is True
    still_locked = await _login(client, "bob", "secret123")
    assert still_locked.status_code == 423


async def test_successful_login_resets_failures(client):
    await register(client, "bob")
    for _ in range(4):
        await _login(client, "bob", "wrong")
    assert (await _login(client, "bob", "secret123")).status_code == 200
    assert (await _login(client, "bob", "wrong")).json()["error"].endswith("Te quedan 4 intentos.")


async def test_unlock_request_reaches_admin_who_resets_password(client):
    admin = await register(client, "admin")
    await register(client, "bob")
    for _ in range(5):
        await _login(client, "bob", "wrong")
    client.cookies.clear()
    sent = await client.post("/api/unlock-request", json={"username": "bob", "message": "me equivoqué"})
    assert sent.status_code == 200
    overview = (await client.get("/api/admin/overview", cookies=admin)).json()
    [alert] = overview["alerts"]
    assert (alert["username"], alert["message"]) == ("bob", "me equivoqué")
    assert next(user for user in overview["users"] if user["username"] == "bob")["locked"] is True
    reset = await client.post(
        f"/api/admin/users/{alert['userId']}/password", json={"password": "nueva123"}, cookies=admin
    )
    assert reset.status_code == 200
    assert (await _login(client, "bob", "nueva123")).status_code == 200
    client.cookies.clear()
    assert (await client.get("/api/admin/overview", cookies=admin)).json()["alerts"] == []


async def test_unlock_request_ignores_unlocked_accounts(client):
    admin = await register(client, "admin")
    await register(client, "bob")
    client.cookies.clear()
    await client.post("/api/unlock-request", json={"username": "bob", "message": "hola"})
    assert (await client.get("/api/admin/overview", cookies=admin)).json()["alerts"] == []


async def test_video_channels_can_be_created(client):
    admin = await register(client, "admin")
    created = await client.post("/api/channels", json={"name": "Cine", "kind": "video"}, cookies=admin)
    assert created.json()["channel"]["kind"] == "video"


async def test_deploy_requires_admin_and_agent(client):
    admin = await register(client, "admin")
    bob = await register(client, "bob")
    assert (await client.get("/api/admin/deploy", cookies=bob)).status_code == 403
    status = (await client.get("/api/admin/deploy", cookies=admin)).json()
    assert status["available"] is False
    assert (await client.post("/api/admin/deploy", cookies=admin)).status_code == 409


async def test_rules_acceptance_is_recorded(client):
    alice = await register(client, "alice")
    assert (await client.post("/api/me/rules", cookies=alice)).status_code == 200
    assert (await client.post("/api/me/rules", cookies=alice)).status_code == 200


async def test_only_the_owner_can_read_every_chat(client):
    admin = await register(client, "admin")
    roger = await register(client, "roger")
    bob = await register(client, "bob")
    roger_id = (await client.get("/api/me", cookies=roger)).json()["user"]["id"]
    bob_id = (await client.get("/api/me", cookies=bob)).json()["user"]["id"]
    low, high = sorted((roger_id, bob_id))
    direct = f"d:{low}:{high}"
    sent = await client.post("/api/messages", json={"channel": direct, "content": "secreto"}, cookies=bob)
    assert sent.status_code == 200
    assert (await client.get("/api/admin/chats", cookies=roger)).status_code == 403
    chats = (await client.get("/api/admin/chats", cookies=admin)).json()["chats"]
    summary = next(chat for chat in chats if chat["conversation"] == direct)
    assert summary["kind"] == "direct" and summary["messageCount"] == 1
    page = (await client.get(f"/api/admin/chats/{direct}/messages", cookies=admin)).json()
    assert [m["content"] for m in page["messages"]] == ["secreto"]
    assert (await client.get(f"/api/admin/chats/{direct}/messages", cookies=bob)).status_code == 403
