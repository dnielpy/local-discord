from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://localdiscord:localdiscord@localhost:5432/localdiscord"
    data_dir: Path = Path("data")
    admin_users: str = "admin"
    cookie_name: str = "charla_session"
    cookie_secure: bool = True
    trust_proxy_headers: bool = False
    max_upload_bytes: int = 100 * 1024 * 1024
    message_page_size: int = 50
    max_group_size: int = 25
    cors_origins: list[str] = Field(default_factory=list)

    @property
    def upload_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def deploy_dir(self) -> Path:
        return self.data_dir / "deploy"

    @property
    def admin_usernames(self) -> frozenset[str]:
        return frozenset(name.strip().lower() for name in self.admin_users.split(",") if name.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
