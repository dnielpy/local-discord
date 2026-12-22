import hashlib

from app.core.security import (
    hash_password,
    hash_session_token,
    is_internal_ip,
    new_session_token,
    normalize_ip,
    verify_password,
)


def test_password_round_trip():
    stored = hash_password("secret123")
    assert verify_password("secret123", stored)
    assert not verify_password("wrong", stored)


def test_verify_rejects_malformed_hash():
    assert not verify_password("x", "not-a-hash")


def test_internal_ips():
    assert is_internal_ip("127.0.0.1")
    assert is_internal_ip("::1")
    assert is_internal_ip("172.18.0.1")
    assert not is_internal_ip("192.168.20.50")


def test_normalize_ipv4_mapped():
    assert normalize_ip("::ffff:10.0.0.5") == "10.0.0.5"


def test_session_token_hash_is_sha256_hex():
    token = new_session_token()
    digest = hash_session_token(token)
    assert digest == hashlib.sha256(token.encode()).hexdigest()
    assert digest != token
    assert len(digest) == 64
