from fastapi import APIRouter

from app.config import settings
from app.schemas.common import HealthResponse

router = APIRouter()


@router.get("/health", response_model=HealthResponse)
async def health_check():
    return HealthResponse(status="ok", version="0.1.0")


@router.get("/api/config")
async def public_config():
    """Public config for frontend (no secrets)."""
    return {
        "github_repo": settings.github_repo,
        "github_branch": settings.github_branch,
    }
