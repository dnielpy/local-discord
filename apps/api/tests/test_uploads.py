import pytest

from app.core.errors import UnsupportedMedia
from app.services.uploads import UploadService


async def _chunks(data: bytes):
    yield data


async def test_store_accepts_images_and_known_files(tmp_path):
    service = UploadService(tmp_path, max_bytes=1024)
    image = await service.store("image/png", _chunks(b"png"))
    apk = await service.store("application/vnd.android.package-archive", _chunks(b"apk"))
    assert image.file.endswith(".png")
    assert apk.file.endswith(".apk")
    assert (tmp_path / apk.file).read_bytes() == b"apk"


async def test_store_falls_back_to_file_name_for_generic_types(tmp_path):
    service = UploadService(tmp_path, max_bytes=1024)
    upload = await service.store("application/octet-stream", _chunks(b"pdf"), "Manual.PDF")
    assert upload.file.endswith(".pdf")
    assert upload.type == "application/pdf"


async def test_store_rejects_unknown_files(tmp_path):
    service = UploadService(tmp_path, max_bytes=1024)
    with pytest.raises(UnsupportedMedia):
        await service.store("application/octet-stream", _chunks(b"MZ"), "run.exe")
    with pytest.raises(UnsupportedMedia):
        await service.store("application/x-msdownload", _chunks(b"MZ"), "run.apk")
    assert list(tmp_path.iterdir()) == []


def test_download_type_only_applies_to_files(tmp_path):
    assert UploadService.download_type(tmp_path / "a.apk") == "application/vnd.android.package-archive"
    assert UploadService.download_type(tmp_path / "a.png") is None
