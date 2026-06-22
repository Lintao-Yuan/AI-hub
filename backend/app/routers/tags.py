from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.tag import Tag

router = APIRouter(prefix="/api/tags", tags=["tags"])


# ---------- inline schemas ----------

class TagItem(BaseModel):
    id: int
    name: str
    category: str

    model_config = {"from_attributes": True}


class TagListResponse(BaseModel):
    tags: list[TagItem]


class TagCreateRequest(BaseModel):
    name: str
    category: str


# ---------- endpoints ----------

@router.get("", response_model=TagListResponse)
async def list_tags(db: AsyncSession = Depends(get_db)):
    """Public endpoint -- returns all tags."""
    result = await db.execute(select(Tag).order_by(Tag.id))
    tags = list(result.scalars().all())
    return TagListResponse(tags=[TagItem.model_validate(t) for t in tags])


@router.post("", response_model=TagItem, status_code=201)
async def create_tag(
    body: TagCreateRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Admin-only: create a new tag."""
    if current_user.get("role") not in ("admin", "super_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")

    # check duplicate
    existing = await db.execute(select(Tag).where(Tag.name == body.name))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail=f"Tag '{body.name}' already exists")

    tag = Tag(name=body.name, category=body.category)
    db.add(tag)
    await db.commit()
    await db.refresh(tag)
    return TagItem.model_validate(tag)
