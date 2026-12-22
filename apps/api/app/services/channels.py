import re

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import BadRequest, Forbidden, NotFound
from app.domain.conversations import ConversationKey
from app.models import Channel, ChannelKind, User
from app.repositories.channels import ChannelRepository
from app.repositories.messages import MessageRepository
from app.repositories.read_states import ReadStateRepository
from app.schemas.channels import ChannelCreate, ChannelOut, ChannelPatch
from app.services.ports import RealtimeGateway
from app.services.presenters import UserPresenter, present_channel

INVALID_TEXT_NAME_CHARS = re.compile(r"[^a-z0-9áéíóúñü_-]+")
IMPROVEMENTS_TOPIC = "Cuenta aquí las mejoras que se te ocurran y los fallos que encuentres"
DEFAULT_CHANNELS = (
    ("general", ChannelKind.TEXT, "Charla libre de la red local"),
    ("mejoras", ChannelKind.TEXT, IMPROVEMENTS_TOPIC),
    ("General", ChannelKind.VOICE, ""),
)


def clean_channel_name(name: str, kind: str) -> str:
    trimmed = (name or "").strip()[:50]
    if kind != ChannelKind.TEXT:
        return trimmed
    slug = re.sub(r"\s+", "-", trimmed.lower())
    slug = INVALID_TEXT_NAME_CHARS.sub("", slug)
    slug = re.sub(r"-+", "-", slug)
    return slug.strip("-")


class ChannelService:
    def __init__(self, session: AsyncSession, presenter: UserPresenter, gateway: RealtimeGateway) -> None:
        self.channels = ChannelRepository(session)
        self.messages = MessageRepository(session)
        self.reads = ReadStateRepository(session)
        self.presenter = presenter
        self.gateway = gateway

    async def list(self) -> list[ChannelOut]:
        return [present_channel(channel) for channel in await self.channels.list_ordered()]

    async def ensure_defaults(self) -> None:
        if await self.channels.count():
            return
        for position, (name, kind, topic) in enumerate(DEFAULT_CHANNELS):
            await self.channels.add(Channel(name=name, kind=kind, topic=topic, position=position))

    async def create(self, user: User, data: ChannelCreate) -> ChannelOut:
        kind = ChannelKind(data.kind) if data.kind in set(ChannelKind) else ChannelKind.TEXT
        name = clean_channel_name(data.name, kind)
        if not name:
            raise BadRequest("Escribe un nombre para el canal.")
        channel = await self.channels.add(
            Channel(
                name=name,
                kind=kind,
                topic=(data.topic or "")[:1024],
                position=await self.channels.next_position(),
                created_by=user.id,
            )
        )
        await self._broadcast()
        return present_channel(channel)

    async def update(self, user: User, channel_id: int, patch: ChannelPatch) -> None:
        channel = await self._manageable(user, channel_id, "editarlo")
        if patch.name is not None:
            name = clean_channel_name(patch.name, channel.kind)
            if not name:
                raise BadRequest("Escribe un nombre para el canal.")
            channel.name = name
        if patch.topic is not None:
            channel.topic = patch.topic[:1024]
        await self._broadcast()

    async def delete(self, user: User, channel_id: int) -> None:
        channel = await self._manageable(user, channel_id, "eliminarlo")
        if channel.kind == ChannelKind.TEXT and await self.channels.count(ChannelKind.TEXT) <= 1:
            raise BadRequest("Tiene que quedar al menos un canal de texto.")
        await self.messages.delete_conversation(str(ConversationKey.channel(channel.id)))
        await self.reads.delete_conversation(str(ConversationKey.channel(channel.id)))
        await self.channels.delete(channel)
        await self.gateway.close_voice_room(str(ConversationKey.voice(channel_id)), "deleted")
        await self._broadcast()

    async def _manageable(self, user: User, channel_id: int, action: str) -> Channel:
        channel = await self.channels.get(channel_id)
        if channel is None:
            raise NotFound("No existe")
        if not self.presenter.is_admin(user) and channel.created_by != user.id:
            raise Forbidden(f"Solo quien creó el canal o un administrador puede {action}.")
        return channel

    async def _broadcast(self) -> None:
        channels = [channel.to_payload() for channel in await self.list()]
        await self.gateway.broadcast({"type": "channels", "channels": channels})
