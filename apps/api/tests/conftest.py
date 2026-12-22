import os
from collections.abc import AsyncIterator

import httpx
import pytest
from asgi_lifespan import LifespanManager
from sqlalchemy import text

from app.core.config import Settings
from app.core.database import Database
from app.main import create_app
from app.models import Base

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")


@pytest.fixture
async def client(tmp_path) -> AsyncIterator[httpx.AsyncClient]:
    if not TEST_DATABASE_URL:
        pytest.skip("TEST_DATABASE_URL is not set")
    settings = Settings(database_url=TEST_DATABASE_URL, data_dir=tmp_path, cookie_secure=False)
    database = Database(TEST_DATABASE_URL)
    async with database.engine.begin() as connection:
        await connection.run_sync(Base.metadata.drop_all)
        await connection.run_sync(Base.metadata.create_all)
        await connection.execute(text("SELECT 1"))
    app = create_app(settings, database)
    async with LifespanManager(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
            yield http


async def register(client: httpx.AsyncClient, username: str) -> httpx.Cookies:
    response = await client.post("/api/register", json={"username": username, "password": "secret123"})
    assert response.status_code == 200, response.text
    cookies = httpx.Cookies()
    cookies.set("charla_session", response.cookies["charla_session"])
    client.cookies.clear()
    return cookies
