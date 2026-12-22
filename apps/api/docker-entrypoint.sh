set -e
mkdir -p "$DATA_DIR/uploads"
alembic upgrade head
exec uvicorn app.main:app --host 0.0.0.0 --port 8001 --no-server-header
