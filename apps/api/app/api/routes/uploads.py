from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import FileResponse

from app.api.deps import ContainerDep, CurrentUser, enforce_ip_ban
from app.core.errors import NotFound
from app.schemas.messages import UploadOut

router = APIRouter(tags=["uploads"], dependencies=[Depends(enforce_ip_ban)])


@router.post("/api/upload", response_model=UploadOut)
async def upload(request: Request, user: CurrentUser, container: ContainerDep, name: str = Query("")):
    return await container.uploads.store(request.headers.get("content-type", ""), request.stream(), name)


@router.get("/uploads/{name}")
async def download(name: str, user: CurrentUser, container: ContainerDep):
    path = container.uploads.resolve(name)
    if path is None:
        raise NotFound("No existe")
    headers = {"Cache-Control": "private, max-age=31536000, immutable"}
    download_type = container.uploads.download_type(path)
    if download_type is None:
        return FileResponse(path, headers=headers)
    headers["X-Content-Type-Options"] = "nosniff"
    return FileResponse(path, media_type=download_type, filename=path.name, headers=headers)
