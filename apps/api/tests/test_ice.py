import base64
import hashlib
import hmac

from app.core.config import Settings
from app.core.ice import ice_servers, turn_credentials


def test_turn_credentials_follow_the_turn_rest_scheme():
    username, credential = turn_credentials("s3cret", 7, ttl_seconds=60, now=1000)
    assert username == "1060:7"
    expected = base64.b64encode(hmac.new(b"s3cret", b"1060:7", hashlib.sha1).digest()).decode()
    assert credential == expected


def test_ice_servers_split_stun_and_signed_turn():
    settings = Settings(
        ice_urls="stun:10.0.0.1:3478, turn:10.0.0.1:3478?transport=udp,turn:10.0.0.1:3478?transport=tcp",
        turn_secret="s3cret",
    )
    servers = ice_servers(settings, 3, now=0)
    assert servers[0] == {"urls": ["stun:10.0.0.1:3478"]}
    assert servers[1]["urls"] == ["turn:10.0.0.1:3478?transport=udp", "turn:10.0.0.1:3478?transport=tcp"]
    assert servers[1]["username"].endswith(":3")


def test_turn_is_left_out_without_a_secret():
    assert ice_servers(Settings(ice_urls="turn:10.0.0.1:3478"), 3) == []
    assert ice_servers(Settings(), 3) == []
