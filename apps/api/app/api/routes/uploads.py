from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse

from app.api.deps import ContainerDep, CurrentUser, enforce_ip_ban
from app.core.errors import NotFound
from app.schemas.messages import UploadOut

router = APIRouter(tags=["uploads"], dependencies=[Depends(enforce_ip_ban)])


@router.post("/api/upload", response_model=UploadOut)
async def upload(request: Request, user: CurrentUser, container: ContainerDep):
    return await container.uploads.store_image(request.headers.get("content-type", ""), request.stream())


@router.get("/uploads/{name}")
async def download(name: str, user: CurrentUser, container: ContainerDep):
    path = container.uploads.resolve(name)
    if path is None:
        raise NotFound("No existe")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=31536000, immutable"})
