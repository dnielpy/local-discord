from app.schemas.base import CamelModel


class ChannelOut(CamelModel):
    id: int
    name: str
    kind: str
    topic: str
    position: int
    created_by: int | None


class ChannelEnvelope(CamelModel):
    channel: ChannelOut


class ChannelCreate(CamelModel):
    name: str = ""
    kind: str = "text"
    topic: str | None = None


class ChannelPatch(CamelModel):
    name: str | None = None
    topic: str | None = None
