# Local Discord

Chat para la red local: cuentas, usuarios en línea, canales de texto y de voz, grupos, mensajes directos, fotos, llamadas y videollamadas (WebRTC con respaldo por el servidor) y panel de administración.

## Estructura

Monorepo de [Turborepo](https://turbo.build) con dos apps:

- `apps/api`: backend en FastAPI con PostgreSQL (SQLAlchemy async + Alembic). Capas: `api` (rutas y dependencias), `services` (casos de uso), `repositories` (acceso a datos), `models`, `schemas` y `realtime` (WebSocket, salas de voz y relay de audio y vídeo).
- `apps/web`: frontend en React + TypeScript con Vite y Zustand. Organizado por funcionalidades en `src/features`, con la lógica en `src/controllers` y los servicios del navegador (WebSocket, motor de voz) en `src/services`.

## Desarrollo

Requisitos: Node 22+, [uv](https://docs.astral.sh/uv/) y un PostgreSQL.

```bash
npm install
cd apps/api && uv sync && uv run alembic upgrade head && cd ../..
npm run dev
```

La API escucha en `http://127.0.0.1:8001` (cambia `DATABASE_URL` si tu Postgres no está en `localhost:5432`) y la web en `http://localhost:5173`, que reenvía `/api`, `/uploads` y `/ws` a la API.

Otros comandos: `npm run build`, `npm run lint`, `npm run typecheck` y `npm run test` (los tests de la API usan `TEST_DATABASE_URL`).

## Producción

```bash
cp .env.example .env
docker compose up -d --build
```

Levanta Postgres, la API y un nginx que sirve la web con HTTPS (certificado autofirmado, necesario para el micrófono) en el puerto 8000. Los datos quedan en `DATA_PATH`: `postgres/`, `uploads/` y `tls/`.

### Migrar desde la versión anterior (SQLite)

Con la base antigua en `DATA_PATH/charla.db`:

```bash
docker compose up -d db api
docker compose exec api python -m scripts.import_sqlite /data/charla.db
```

Copia usuarios (con sus contraseñas), sesiones, canales, grupos, mensajes, reacciones y bloqueos. Las fotos siguen en `uploads/`.
