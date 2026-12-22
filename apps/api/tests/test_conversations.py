import pytest

from app.domain.conversations import ConversationKey, ConversationKind


@pytest.mark.parametrize(
    ("raw", "kind", "ids"),
    [
        ("c:3", ConversationKind.CHANNEL, (3,)),
        ("d:1:2", ConversationKind.DIRECT, (1, 2)),
        ("g:9", ConversationKind.GROUP, (9,)),
    ],
)
def test_parse_valid_keys(raw, kind, ids):
    key = ConversationKey.parse(raw)
    assert key is not None
    assert (key.kind, key.ids, str(key)) == (kind, ids, raw)


@pytest.mark.parametrize("raw", ["", "c", "x:1", "c:0", "c:a", "d:1", "g:1:2", None, 5])
def test_parse_rejects_invalid_keys(raw):
    assert ConversationKey.parse(raw) is None


def test_direct_key_is_order_independent():
    assert str(ConversationKey.direct(7, 2)) == "d:2:7"
