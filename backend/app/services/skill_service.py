import hashlib

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.install import SkillInstall
from app.models.skill import Skill, SkillVersion
from app.models.tag import SkillTag, Tag
from app.services.visibility_service import filter_resources_by_user_depts


class SkillService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def list_skills(
        self, page: int = 1, page_size: int = 20, status: str = "published",
        tag: str | None = None, q: str | None = None, source: str | None = None,
        category: str | None = None,
        user_dept_ids: list[int] | None = None, view: str = "mine",
    ) -> tuple[list[Skill], int]:
        query = select(Skill).where(Skill.status == status)

        # source 过滤交给 filter_resources_by_user_depts 统一处理(它会按 source/view
        # 综合判断,并叠加部门过滤)。这里只在 source 不被 filter 涵盖的边角场景兜底:
        # filter 在 view=all + source=None 时 (=「全部」chip) 不做任何过滤,此时如果
        # 调用方显式传了 source(老的接口契约,如 admin / search),仍要按 source 过滤。
        if source and view == "all" and source not in ("internal", "third_party"):
            query = query.where(Skill.source == source)

        if q:
            query = query.where(
                Skill.name.ilike(f"%{q}%") | Skill.display_name.ilike(f"%{q}%") | Skill.description.ilike(f"%{q}%")
            )

        if tag:
            tag_subq = select(SkillTag.skill_id).join(Tag, Tag.id == SkillTag.tag_id).where(Tag.name == tag)
            query = query.where(Skill.id.in_(tag_subq))

        if category:
            # "其他" 同时涵盖未设置 category 的资源(NULL)。
            if category == "其他":
                query = query.where((Skill.category == category) | (Skill.category.is_(None)))
            else:
                query = query.where(Skill.category == category)

        # 部门可见性 + source 联合过滤(v2 语义,见 visibility_service)
        query = filter_resources_by_user_depts(query, user_dept_ids or [], view, source)

        # Count
        count_query = select(func.count()).select_from(query.subquery())
        total = (await self.db.execute(count_query)).scalar() or 0

        # Paginate
        query = query.order_by(Skill.install_count.desc()).offset((page - 1) * page_size).limit(page_size)
        result = await self.db.execute(query)
        skills = list(result.scalars().all())

        return skills, total

    async def get_skill(self, name: str) -> Skill | None:
        result = await self.db.execute(select(Skill).where(Skill.name == name))
        return result.scalar_one_or_none()

    async def get_skill_tags(self, skill_id: int) -> list[str]:
        query = select(Tag.name).join(SkillTag, SkillTag.tag_id == Tag.id).where(SkillTag.skill_id == skill_id)
        result = await self.db.execute(query)
        return list(result.scalars().all())

    async def create_skill(self, author_id: int, name: str, display_name: str, description: str | None = None, description_zh: str | None = None, github_path: str | None = None, tags: list[str] | None = None) -> Skill:
        skill = Skill(
            name=name,
            display_name=display_name,
            description=description,
            description_zh=description_zh,
            author_id=author_id,
            github_path=github_path,
            status="draft",
        )
        self.db.add(skill)
        await self.db.flush()

        if tags:
            await self._sync_tags(skill.id, tags)

        await self.db.commit()
        await self.db.refresh(skill)
        return skill

    async def search_skills(self, q: str, page: int = 1, page_size: int = 20, user_dept_ids: list[int] | None = None, view: str = "mine") -> tuple[list[Skill], int]:
        return await self.list_skills(page=page, page_size=page_size, q=q, user_dept_ids=user_dept_ids, view=view)

    async def delete_skill(self, skill_id: int) -> None:
        """Hard-delete a skill record. Cascades to skill_specs row + related events/installs/stars."""
        skill = (
            await self.db.execute(select(Skill).where(Skill.id == skill_id))
        ).scalar_one_or_none()
        if skill is None:
            raise ValueError(f"Skill {skill_id} not found")
        await self.db.delete(skill)
        await self.db.commit()

    async def get_manifest(self) -> dict[str, str]:
        """返回 {skill_name: content_hash}。

        优先用 current_version_id 指向的版本(支持回退);
        没设 current_version_id 的回落到 Resource.content_hash(兼容旧数据)。
        """
        # JOIN current version to get its hash
        result = await self.db.execute(
            select(Skill.name, SkillVersion.content_hash, Skill.content_hash.label("resource_hash"))
            .outerjoin(SkillVersion, SkillVersion.id == Skill.current_version_id)
            .where(Skill.status == "published")
        )
        manifest: dict[str, str] = {}
        for row in result.all():
            # 优先版本表 hash; current_version_id 未设时用 resource_hash 兜底
            h = row.content_hash or row.resource_hash
            if h:
                manifest[row.name] = h
        return manifest

    async def record_install(self, user_id: int, skill_name: str, source: str, version: str | None = None) -> None:
        skill = await self.get_skill(skill_name)
        if not skill:
            return

        # Upsert: delete then insert to handle re-installs
        existing = await self.db.execute(
            select(SkillInstall).where(SkillInstall.user_id == user_id, SkillInstall.skill_id == skill.id)
        )
        if existing.scalar_one_or_none():
            return  # Already installed

        install = SkillInstall(user_id=user_id, skill_id=skill.id, source=source, version=version)
        self.db.add(install)

        # Increment install count
        skill.install_count = (skill.install_count or 0) + 1

        await self.db.commit()

    async def record_uninstall(self, user_id: int, skill_name: str) -> None:
        skill = await self.get_skill(skill_name)
        if not skill:
            return

        result = await self.db.execute(
            select(SkillInstall).where(SkillInstall.user_id == user_id, SkillInstall.skill_id == skill.id)
        )
        install = result.scalar_one_or_none()
        if install:
            await self.db.delete(install)
            skill.install_count = max((skill.install_count or 1) - 1, 0)
            await self.db.commit()

    async def _sync_tags(self, skill_id: int, tag_names: list[str]) -> None:
        # Clear existing tag links first so re-publishes don't hit the
        # (resource_id, tag_id) UNIQUE constraint and so removed tags
        # actually disappear.
        await self.db.execute(delete(SkillTag).where(SkillTag.skill_id == skill_id))
        await self.db.flush()

        for tag_name in tag_names:
            result = await self.db.execute(select(Tag).where(Tag.name == tag_name))
            tag = result.scalar_one_or_none()
            if not tag:
                tag = Tag(name=tag_name, category="scenario")
                self.db.add(tag)
                await self.db.flush()
            skill_tag = SkillTag(skill_id=skill_id, tag_id=tag.id)
            self.db.add(skill_tag)

    async def submit_for_review(self, skill_name: str, user_id: int) -> Skill:
        skill = await self.get_skill(skill_name)
        if not skill:
            raise ValueError("Skill not found")
        if skill.author_id != user_id:
            raise PermissionError("Only the author can submit for review")
        if skill.status not in ("draft", "rejected"):
            raise ValueError(f"Cannot submit from status '{skill.status}'")
        skill.status = "pending_review"
        await self.db.commit()
        await self.db.refresh(skill)
        return skill

    async def update_skill_status(self, skill_id: int, new_status: str, reason: str | None = None) -> Skill:
        result = await self.db.execute(select(Skill).where(Skill.id == skill_id))
        skill = result.scalar_one_or_none()
        if not skill:
            raise ValueError("Skill not found")

        valid_transitions = {
            "draft": ["published"],
            "pending_review": ["published", "rejected"],
            "published": ["draft"],
            "rejected": ["published", "draft"],
        }
        allowed = valid_transitions.get(skill.status, [])
        if new_status not in allowed:
            raise ValueError(f"Cannot transition from '{skill.status}' to '{new_status}'")

        skill.status = new_status
        if reason:
            skill.review_comment = reason

        await self.db.commit()
        await self.db.refresh(skill)
        return skill

    async def list_all_skills(
        self, page: int = 1, page_size: int = 20, status: str | None = None
    ) -> tuple[list[Skill], int]:
        query = select(Skill)
        if status:
            query = query.where(Skill.status == status)
        count_query = select(func.count()).select_from(query.subquery())
        total = (await self.db.execute(count_query)).scalar() or 0
        query = query.order_by(Skill.updated_at.desc()).offset((page - 1) * page_size).limit(page_size)
        result = await self.db.execute(query)
        return list(result.scalars().all()), total

    @staticmethod
    def compute_hash(content: str) -> str:
        return hashlib.sha256(content.encode()).hexdigest()
