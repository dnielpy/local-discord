from dataclasses import dataclass

from app.core.config import Settings
from app.core.database import Database
from app.domain.conversations import ConversationKey
from app.realtime.hub import RealtimeHub
from app.services.access import ConversationAccess
from app.services.presenters import UserPresenter
from app.services.uploads import UploadService


@dataclass(slots=True)
class Container:
    settings: Settings
    database: Database
    hub: RealtimeHub
    users: UserPresenter
    uploads: UploadService


def build_container(settings: Settings, database: Database) -> Container:
    async def resolve_audience(room: str) -> list[int] | None:
        key = ConversationKey.parse(room)
        if key is None:
            return []
        async with database.session() as session:
            return await ConversationAccess(session).audience(key)

    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    return Container(
        settings=settings,
        database=database,
        hub=RealtimeHub(resolve_audience),
        users=UserPresenter(settings.admin_usernames),
        uploads=UploadService(settings.upload_dir, settings.max_upload_bytes),
    )
