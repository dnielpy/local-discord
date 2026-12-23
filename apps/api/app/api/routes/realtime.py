import asyncio
import contextlib
import json

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.api.container import Container
from app.api.deps import client_ip
from app.core import clock
from app.core.ice import ice_servers
from app.realtime.client import Client
from app.realtime.commands import SocketCommands
from app.repositories.bans import BanRepository
from app.repositories.users import UserRepository
from app.services.auth import AuthService
from app.services.channels import ChannelService
from app.services.groups import GroupService
from app.services.users import UserService

router = APIRouter()

UNAUTHORIZED_CLOSE_CODE = 4001
MAX_TEXT_FRAME = 256 * 1024


async def _authenticate(websocket: WebSocket, container: Container, ip: str) -> int | None:
    token = websocket.cookies.get(container.settings.cookie_name)
    async with container.database.session() as session:
        user = await AuthService(session, container.users, container.hub).resolve(token)
        if user is None:
            return None
        if await BanRepository(session).is_banned(ip) and not container.users.is_admin(user):
            return None
        await UserRepository(session).touch(user.id, ip, clock.now())
        return user.id


async def _hello(container: Container, user_id: int, restart_notice: dict | None) -> dict:
    settings = container.settings
    async with container.database.session() as session:
        users_service = UserService(session, container.users, container.hub, settings.upload_dir)
        me = await UserRepository(session).get(user_id)
        users = await users_service.list_public()
        channels = await ChannelService(session, container.users, container.hub).list()
        groups = await GroupService(session, container.users, container.hub, settings.max_group_size).list_for(user_id)
    return {
        "type": "hello",
        "me": container.users.present(me).to_payload() if me else None,
        "users": [user.to_payload() for user in users],
        "channels": [channel.to_payload() for channel in channels],
        "groups": [group.to_payload() for group in groups],
        "online": sorted(container.hub.online_user_ids()),
        "voice": await container.hub.voice_snapshot(user_id),
        "iceServers": ice_servers(settings, user_id),
        "restartAt": restart_notice["restartAt"] if restart_notice else None,
        "rulesAccepted": bool(me and me.rules_accepted_at),
        "canReadAllChats": bool(me and me.username.lower() == settings.owner_username.lower()),
    }


async def _mark_offline(container: Container, user_id: int) -> None:
    now = clock.now()
    async with container.database.session() as session:
        await UserRepository(session).mark_offline(user_id, now)
    await container.hub.broadcast(
        {"type": "presence", "userId": user_id, "online": False, "lastSeen": clock.to_millis(now)}
    )


@router.websocket("/ws")
async def realtime(websocket: WebSocket) -> None:
    container: Container = websocket.app.state.container
    ip = client_ip(websocket, container)
    user_id = await _authenticate(websocket, container, ip)
    if user_id is None:
        await websocket.close(UNAUTHORIZED_CLOSE_CODE)
        return
    await websocket.accept()
    client = Client(websocket, user_id, ip)
    hub = container.hub
    commands = SocketCommands(container)
    writer = asyncio.create_task(client.run_writer())
    was_online = hub.register(client)
    try:
        client.send_json(await _hello(container, user_id, websocket.app.state.restart_notices.current_notice()))
        if not was_online:
            await hub.broadcast({"type": "presence", "userId": user_id, "online": True}, exclude=client)
        while not client.closed:
            frame = await websocket.receive()
            if frame["type"] == "websocket.disconnect":
                break
            if frame.get("bytes") is not None:
                hub.relay_media(client, frame["bytes"])
            elif frame.get("text") is not None and len(frame["text"]) <= MAX_TEXT_FRAME:
                with contextlib.suppress(json.JSONDecodeError):
                    await commands.dispatch(client, json.loads(frame["text"]))
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        await hub.leave_voice(client)
        client.close()
        writer.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await writer
        if hub.unregister(client):
            await _mark_offline(container, user_id)
