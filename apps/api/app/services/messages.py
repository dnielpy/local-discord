import re
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import clock
from app.core.errors import BadRequest, Forbidden, NotFound
from app.domain.conversations import ConversationKey
from app.models import Message
from app.repositories.groups import GroupRepository
from app.repositories.messages import MessageRepository
from app.repositories.read_states import ReadStateRepository
from app.repositories.users import UserRepository
from app.schemas.messages import (
    ConversationSummary,
    Inbox,
    MessageCreate,
    MessageOut,
    MessagePage,
    MessagePatch,
)
from app.services.access import ConversationAccess
from app.services.ports import Payload, RealtimeGateway
from app.services.presenters import MessagePresenter

MAX_CONTENT = 4000
UPLOAD_NAME = re.compile(r"^[a-f0-9]{32}\.(png|jpg|gif|webp|avif|apk|pdf|zip|txt)$")


class MessageService:
    def __init__(
        self,
        session: AsyncSession,
        gateway: RealtimeGateway,
        upload_dir: Path,
        page_size: int,
    ) -> None:
        self.messages = MessageRepository(session)
        self.groups = GroupRepository(session)
        self.users = UserRepository(session)
        self.reads = ReadStateRepository(session)
        self.access = ConversationAccess(session)
        self.presenter = MessagePresenter(self.messages)
        self.gateway = gateway
        self.upload_dir = upload_dir
        self.page_size = page_size

    async def page(self, user_id: int, raw_key: str, before: int | None) -> MessagePage:
        key = await self._readable(user_id, raw_key)
        rows = await self.messages.page(str(key), before, self.page_size)
        reads = None if before else await self.reads.for_conversation(str(key))
        return MessagePage(
            messages=await self.presenter.present(rows), has_more=len(rows) == self.page_size, reads=reads
        )

    async def mark_read(self, user_id: int, raw_key: str, message_id: int) -> None:
        key = ConversationKey.parse(raw_key)
        if key is None or not await self.access.can_read(user_id, key):
            return
        if not await self.messages.exists_in(message_id, str(key)):
            return
        if await self.reads.advance(user_id, str(key), message_id, clock.now()):
            await self._deliver(key, {"type": "read", "channel": str(key), "userId": user_id, "messageId": message_id})

    async def search(self, user_id: int, raw_key: str, text: str) -> list[MessageOut]:
        key = ConversationKey.parse(raw_key)
        text = text.strip()
        if not text or not await self.access.can_read(user_id, key):
            return []
        return await self.presenter.present(await self.messages.search(str(key), text))

    async def pinned(self, user_id: int, raw_key: str) -> list[MessageOut]:
        key = await self._readable(user_id, raw_key)
        return await self.presenter.present(await self.messages.pinned(str(key)))

    async def create(self, user_id: int, data: MessageCreate) -> MessageOut:
        key = ConversationKey.parse(data.channel)
        if not await self.access.can_read(user_id, key):
            raise Forbidden("Sin acceso")
        content = data.content[:MAX_CONTENT]
        attachment = self._attachment(data)
        if not content.strip() and attachment is None:
            raise BadRequest("Mensaje vacío")
        reply_to = data.reply_to if data.reply_to and await self.messages.exists_in(data.reply_to, str(key)) else None
        now = clock.now()
        message = await self.messages.add(
            Message(
                conversation=str(key),
                author_id=user_id,
                content=content,
                attachment=attachment,
                reply_to_id=reply_to,
                pinned=False,
                created_at=now,
            )
        )
        await self.users.touch(user_id, None, now)
        public = await self.presenter.present_one(message)
        await self._deliver(key, {"type": "message", "message": public.to_payload(), "nonce": data.nonce})
        return public

    async def update(self, user_id: int, message_id: int, patch: MessagePatch) -> MessageOut:
        message = await self._accessible(user_id, message_id)
        if patch.pinned is not None:
            message.pinned = patch.pinned
        if patch.content is not None:
            if message.author_id != user_id:
                raise Forbidden("Solo puedes editar tus mensajes")
            content = patch.content[:MAX_CONTENT]
            if not content.strip() and message.attachment is None:
                raise BadRequest("Mensaje vacío")
            message.content = content
            message.edited_at = clock.now()
        return await self._publish_update(message)

    async def delete(self, user_id: int, message_id: int) -> None:
        message = await self.messages.get(message_id)
        if message is None or message.author_id != user_id:
            raise NotFound("No existe")
        conversation = message.conversation
        await self.messages.delete(message)
        key = ConversationKey.parse(conversation)
        if key:
            await self._deliver(key, {"type": "message_delete", "channel": conversation, "id": message_id})

    async def toggle_reaction(self, user_id: int, message_id: int, emoji: str) -> MessageOut:
        message = await self._accessible(user_id, message_id)
        if not emoji or len(emoji) > 16:
            raise BadRequest("Emoji inválido")
        await self.messages.toggle_reaction(message.id, user_id, emoji, clock.now())
        return await self._publish_update(message)

    async def inbox(self, user_id: int) -> Inbox:
        direct = [
            activity
            for activity in await self.messages.direct_activity(user_id)
            if (key := ConversationKey.parse(activity.conversation)) and user_id in key.ids
        ]
        groups = await self.groups.groups_for_user(user_id)
        group_keys = {str(ConversationKey.group(group.id)): group for group in groups}
        group_activity = await self.messages.activity_for(list(group_keys))
        last_ids = await self.messages.channel_last_ids()
        for key in group_keys:
            last_ids[key] = group_activity[key].last_id if key in group_activity else 0
        return Inbox(
            dms=[
                ConversationSummary(channel=a.conversation, last_id=a.last_id, last_at=clock.to_millis(a.last_at) or 0)
                for a in direct
            ],
            last_ids=last_ids,
            group_activity={
                key: clock.to_millis(group_activity[key].last_at if key in group_activity else group.created_at) or 0
                for key, group in group_keys.items()
            },
        )

    async def _publish_update(self, message: Message) -> MessageOut:
        public = await self.presenter.present_one(message)
        key = ConversationKey.parse(message.conversation)
        if key:
            await self._deliver(key, {"type": "message_update", "message": public.to_payload()})
        return public

    async def _readable(self, user_id: int, raw_key: str) -> ConversationKey:
        key = ConversationKey.parse(raw_key)
        if key is None or not await self.access.can_read(user_id, key):
            raise Forbidden("Sin acceso")
        return key

    async def _accessible(self, user_id: int, message_id: int) -> Message:
        message = await self.messages.get(message_id)
        if message is None or not await self.access.can_read(user_id, ConversationKey.parse(message.conversation)):
            raise NotFound("No existe")
        return message

    def _attachment(self, data: MessageCreate) -> dict | None:
        upload = data.attachment
        if upload is None or not UPLOAD_NAME.match(upload.file) or not (self.upload_dir / upload.file).is_file():
            return None
        return {
            "url": f"/uploads/{upload.file}",
            "name": (upload.name or "imagen")[:200],
            "size": max(0, int(upload.size or 0)),
            "width": int(upload.width) if upload.width else None,
            "height": int(upload.height) if upload.height else None,
        }

    async def _deliver(self, key: ConversationKey, payload: Payload) -> None:
        audience = await self.access.audience(key)
        if audience is None:
            await self.gateway.broadcast(payload)
        else:
            await self.gateway.send_to_users(audience, payload)
