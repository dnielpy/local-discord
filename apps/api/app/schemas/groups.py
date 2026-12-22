from pydantic import Field

from app.schemas.base import CamelModel


class GroupOut(CamelModel):
    id: int
    name: str
    owner_id: int
    color: str
    created_at: int
    members: list[int]


class GroupEnvelope(CamelModel):
    group: GroupOut


class GroupCreate(CamelModel):
    members: list[int] = Field(default_factory=list)
    name: str = ""


class GroupPatch(CamelModel):
    name: str | None = None
    add: list[int] | None = None
    remove: int | None = None
