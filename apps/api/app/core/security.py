import hashlib
import hmac
import ipaddress
import re
import secrets

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_KEY_LENGTH = 64
DOCKER_GATEWAY = re.compile(r"^172\.(1[6-9]|2\d|3[01])\.\d+\.1$")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt)
    return f"{salt.hex()}:{digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, digest_hex = stored.split(":")
        expected = bytes.fromhex(digest_hex)
        actual = _scrypt(password, bytes.fromhex(salt_hex))
    except ValueError:
        return False
    return hmac.compare_digest(expected, actual)


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(
        password.encode(),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_KEY_LENGTH,
        maxmem=64 * 1024 * 1024,
    )


def new_session_token() -> str:
    return secrets.token_hex(32)


def hash_session_token(token: str) -> str:
    """Only this digest is stored, so a leaked sessions table cannot be replayed as cookies.

    The token already carries 256 random bits, so a fast unsalted hash is enough.
    """
    return hashlib.sha256(token.encode()).hexdigest()


def normalize_ip(raw: str | None) -> str:
    value = (raw or "").strip()
    if value.startswith("::ffff:"):
        value = value[7:]
    return value


def is_internal_ip(ip: str) -> bool:
    if not ip:
        return True
    if DOCKER_GATEWAY.match(ip):
        return True
    try:
        return ipaddress.ip_address(ip).is_loopback
    except ValueError:
        return False
