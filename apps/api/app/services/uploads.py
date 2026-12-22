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

FILE_EXTENSIONS = {
    "application/vnd.android.package-archive": ".apk",
    "application/pdf": ".pdf",
    "application/zip": ".zip",
    "application/x-zip-compressed": ".zip",
    "text/plain": ".txt",
}

# Media types some clients send for any binary file; the extension then comes from the file name.
GENERIC_TYPES = {"", "application/octet-stream"}

DOWNLOAD_TYPES = {
    ".apk": "application/vnd.android.package-archive",
    ".pdf": "application/pdf",
    ".zip": "application/zip",
    ".txt": "text/plain; charset=utf-8",
}


class UploadService:
    def __init__(self, upload_dir: Path, max_bytes: int) -> None:
        self.upload_dir = upload_dir
        self.max_bytes = max_bytes

    async def store(self, content_type: str, chunks: AsyncIterator[bytes], filename: str = "") -> UploadOut:
        media_type = content_type.split(";")[0].strip().lower()
        extension = IMAGE_EXTENSIONS.get(media_type) or FILE_EXTENSIONS.get(media_type)
        if extension is None and media_type in GENERIC_TYPES:
            suffix = Path(filename).suffix.lower()
            if suffix in DOWNLOAD_TYPES:
                extension = suffix
                media_type = DOWNLOAD_TYPES[suffix].split(";")[0]
        if extension is None:
            raise UnsupportedMedia(
                "Solo se pueden subir imágenes (PNG, JPG, GIF, WEBP, AVIF) y archivos APK, PDF, ZIP o TXT."
            )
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

    @staticmethod
    def download_type(path: Path) -> str | None:
        """Media type to force for non-image files, which are always served as downloads."""
        return DOWNLOAD_TYPES.get(path.suffix.lower())

    def resolve(self, name: str) -> Path | None:
        candidate = (self.upload_dir / name).resolve()
        if candidate.parent != self.upload_dir.resolve() or not candidate.is_file():
            return None
        return candidate
