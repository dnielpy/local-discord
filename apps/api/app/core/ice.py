import base64
import hashlib
import hmac
import time

from app.core.config import Settings


def turn_credentials(secret: str, user_id: int, ttl_seconds: int, now: float | None = None) -> tuple[str, str]:
    """Time-limited TURN credentials (the "TURN REST API" scheme coturn checks with --use-auth-secret)."""
    expires = int((now if now is not None else time.time()) + ttl_seconds)
    username = f"{expires}:{user_id}"
    digest = hmac.new(secret.encode(), username.encode(), hashlib.sha1).digest()
    return username, base64.b64encode(digest).decode()


def ice_servers(settings: Settings, user_id: int, now: float | None = None) -> list[dict]:
    """RTCIceServer entries for this user; TURN URLs are only listed when a secret signs their credentials."""
    urls = [url.strip() for url in settings.ice_urls.split(",") if url.strip()]
    stun = [url for url in urls if url.startswith("stun:")]
    turn = [url for url in urls if url.startswith(("turn:", "turns:"))]
    servers: list[dict] = []
    if stun:
        servers.append({"urls": stun})
    if turn and settings.turn_secret:
        username, credential = turn_credentials(settings.turn_secret, user_id, settings.turn_ttl_seconds, now)
        servers.append({"urls": turn, "username": username, "credential": credential})
    return servers
