from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.container import build_container
from app.api.routes import admin, auth, channels, groups, messages, realtime, uploads, users
from app.core.config import Settings, get_settings
from app.core.database import Database
from app.core.errors import AppError, BannedAccess
from app.realtime.restart_notice import RestartNoticeWatcher
from app.services.channels import ChannelService


def create_app(settings: Settings | None = None, database: Database | None = None) -> FastAPI:
    settings = settings or get_settings()
    database = database or Database(settings.database_url)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        container = build_container(settings, database)
        app.state.container = container
        async with database.session() as session:
            await ChannelService(session, container.users, container.hub).ensure_defaults()
        restart_notices = RestartNoticeWatcher(settings.deploy_dir / "status.json", container.hub)
        app.state.restart_notices = restart_notices
        restart_notices.start()
        yield
        await restart_notices.stop()
        await database.dispose()

    app = FastAPI(title="Local Discord API", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")

    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, error: AppError) -> JSONResponse:
        body = {"error": error.message}
        if error.field:
            body["field"] = error.field
        if isinstance(error, BannedAccess):
            body["banned"] = True
        return JSONResponse(body, status_code=error.status_code)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": "Petición inválida"}, status_code=400)

    @app.get("/api/health", include_in_schema=False)
    async def health() -> dict:
        return {"ok": True}

    for module in (auth, users, messages, channels, groups, admin, uploads, realtime):
        app.include_router(module.router)
    return app


app = create_app()
