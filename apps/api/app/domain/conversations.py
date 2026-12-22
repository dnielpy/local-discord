from dataclasses import dataclass
from enum import StrEnum


class ConversationKind(StrEnum):
    CHANNEL = "c"
    DIRECT = "d"
    GROUP = "g"
    VOICE = "v"


@dataclass(frozen=True, slots=True)
class ConversationKey:
    kind: ConversationKind
    ids: tuple[int, ...]

    @classmethod
    def parse(cls, raw: object) -> "ConversationKey | None":
        if not isinstance(raw, str) or ":" not in raw:
            return None
        prefix, _, rest = raw.partition(":")
        try:
            kind = ConversationKind(prefix)
            ids = tuple(int(part) for part in rest.split(":"))
        except ValueError:
            return None
        expected = 2 if kind is ConversationKind.DIRECT else 1
        if len(ids) != expected or any(i <= 0 for i in ids):
            return None
        return cls(kind, ids)

    @classmethod
    def channel(cls, channel_id: int) -> "ConversationKey":
        return cls(ConversationKind.CHANNEL, (channel_id,))

    @classmethod
    def voice(cls, channel_id: int) -> "ConversationKey":
        return cls(ConversationKind.VOICE, (channel_id,))

    @classmethod
    def group(cls, group_id: int) -> "ConversationKey":
        return cls(ConversationKind.GROUP, (group_id,))

    @classmethod
    def direct(cls, a: int, b: int) -> "ConversationKey":
        return cls(ConversationKind.DIRECT, (min(a, b), max(a, b)))

    @property
    def target_id(self) -> int:
        return self.ids[0]

    @property
    def is_private(self) -> bool:
        return self.kind in (ConversationKind.DIRECT, ConversationKind.GROUP)

    def __str__(self) -> str:
        return f"{self.kind.value}:{':'.join(str(i) for i in self.ids)}"
