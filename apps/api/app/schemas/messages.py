from pydantic import Field

from app.schemas.base import CamelModel


class AttachmentOut(CamelModel):
    url: str
    name: str
    size: int
    width: int | None
    height: int | None


class ReplyPreview(CamelModel):
    id: int
    author_id: int | None = None
    content: str | None = None
    has_attachment: bool | None = None
    deleted: bool | None = None


class ReactionOut(CamelModel):
    emoji: str
    users: list[int]


class MessageOut(CamelModel):
    id: int
    channel: str
    author_id: int
    content: str
    attachment: AttachmentOut | None
    reply_to: ReplyPreview | None
    pinned: bool
    edited_at: int | None
    created_at: int
    reactions: list[ReactionOut]


class MessageEnvelope(CamelModel):
    message: MessageOut


class MessagePage(CamelModel):
    messages: list[MessageOut]
    has_more: bool = False
    reads: dict[int, int] | None = None


class MessageList(CamelModel):
    messages: list[MessageOut]


class AttachmentIn(CamelModel):
    file: str
    name: str = "imagen"
    size: int = 0
    width: int | None = None
    height: int | None = None


class MessageCreate(CamelModel):
    channel: str
    content: str = ""
    attachment: AttachmentIn | None = None
    reply_to: int | None = None
    nonce: str | None = None


class MessagePatch(CamelModel):
    content: str | None = None
    pinned: bool | None = None


class ReactionIn(CamelModel):
    emoji: str = Field(default="")


class ConversationSummary(CamelModel):
    channel: str
    last_id: int
    last_at: int


class Inbox(CamelModel):
    dms: list[ConversationSummary]
    last_ids: dict[str, int]
    group_activity: dict[str, int]


class UploadOut(CamelModel):
    file: str
    size: int
    type: str
