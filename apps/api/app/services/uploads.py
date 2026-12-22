import secrets
from collections.abc import AsyncIterator
from pathlib import Path

import anyio

from app.core.errors import BadRequest, PayloadTooLarge, UnsupportedMedia
from app.schemas.messages import UploadOut

IMAGE_EXTENSIONS = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/avif": ".avif",
}


class UploadService:
    def __init__(self, upload_dir: Path, max_bytes: int) -> None:
        self.upload_dir = upload_dir
        self.max_bytes = max_bytes

    async def store_image(self, content_type: str, chunks: AsyncIterator[bytes]) -> UploadOut:
        media_type = content_type.split(";")[0].strip().lower()
        extension = IMAGE_EXTENSIONS.get(media_type)
        if extension is None:
            raise UnsupportedMedia("Solo se pueden subir imágenes (PNG, JPG, GIF, WEBP, AVIF).")
        name = secrets.token_hex(16) + extension
        target = self.upload_dir / name
        size = 0
        try:
            async with await anyio.open_file(target, "wb") as handle:
                async for chunk in chunks:
                    size += len(chunk)
                    if size > self.max_bytes:
                        raise PayloadTooLarge("El archivo es demasiado grande.")
                    await handle.write(chunk)
        except BaseException:
            target.unlink(missing_ok=True)
            raise
        if not size:
            target.unlink(missing_ok=True)
            raise BadRequest("Archivo vacío.")
        return UploadOut(file=name, size=size, type=media_type)

    def resolve(self, name: str) -> Path | None:
        candidate = (self.upload_dir / name).resolve()
        if candidate.parent != self.upload_dir.resolve() or not candidate.is_file():
            return None
        return candidate
