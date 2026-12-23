from app.schemas.base import CamelModel


class ChatSummaryOut(CamelModel):
    conversation: str
    kind: str
    title: str
    participants: list[int]
    color: str | None = None
    message_count: int
    last_at: int


class ChatList(CamelModel):
    chats: list[ChatSummaryOut]
