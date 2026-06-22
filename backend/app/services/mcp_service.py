"""MCP server service — CRUD + install tracking on resources/mcp_specs tables."""

from __future__ import annotations

import hashlib
import json

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.resource import McpSpec, Resource, ResourceInstall
from app.models.user import User
from app.schemas.mcp import (
    EnvVarSpec,
    McpCreateRequest,
    McpResponse,
    McpSpecData,
    McpUpdateRequest,
    ToolInfo,
)
from app.services.visibility_service import (
    filter_resources_by_user_depts,
    get_resources_dept_ids_map,
    set_resource_dept_scope,
)


def _spec_data(spec: McpSpec) -> McpSpecData:
    """Build pydantic spec from ORM row, decoding the *_json columns."""
    return McpSpecData(
        server_type=spec.server_type,  # type: ignore[arg-type]
        command=spec.command,
        args=json.loads(spec.args_json) if spec.args_json else [],
        url=spec.url,
        headers=json.loads(spec.headers_json) if spec.headers_json else {},
        env_required=[
            EnvVarSpec(**e) for e in (json.loads(spec.env_required_json) if spec.env_required_json else [])
        ],
        npm_package=spec.npm_package,
        homepage_url=spec.homepage_url,
        available_tools=[
            ToolInfo(**t)
            for t in (json.loads(spec.available_tools_json) if spec.available_tools_json else [])
        ],
        note=spec.note,
        category=spec.category,
    )


def _to_response(resource: Resource, spec: McpSpec) -> McpResponse:
    return McpResponse(
        id=resource.id,
        name=resource.name,
        display_name=resource.display_name,
        description=resource.description,
        author_id=resource.author_id,
        icon_url=resource.icon_url,
        status=resource.status,
        visibility=resource.visibility,
        source=resource.source,
        featured=resource.featured,
        install_count=resource.install_count or 0,
        star_count=resource.star_count or 0,
        created_at=resource.created_at,
        updated_at=resource.updated_at,
        spec=_spec_data(spec),
    )


class McpService:
    def __init__(self, db: AsyncSession):
        self.db = db

    # ── public read ──────────────────────────────────────────────────
    async def list_mcps(
        self,
        page: int = 1,
        page_size: int = 20,
        status: str = "published",
        q: str | None = None,
        server_type: str | None = None,
        category: str | None = None,
        source: str | None = None,
        user_dept_ids: list[int] | None = None,
        view: str = "mine",
    ) -> tuple[list[McpResponse], int]:
        query = (
            select(Resource, McpSpec)
            .join(McpSpec, McpSpec.resource_id == Resource.id)
            .where(Resource.type == "mcp")
        )
        if status and status != "all":
            query = query.where(Resource.status == status)
        if q:
            query = query.where(
                Resource.name.ilike(f"%{q}%")
                | Resource.display_name.ilike(f"%{q}%")
                | Resource.description.ilike(f"%{q}%")
            )
        if server_type:
            query = query.where(McpSpec.server_type == server_type)
        if category:
            if category == "其他":
                query = query.where((McpSpec.category == category) | (McpSpec.category.is_(None)))
            else:
                query = query.where(McpSpec.category == category)

        # source 不在这里单独过滤,由 filter_resources_by_user_depts 统一处理
        query = filter_resources_by_user_depts(query, user_dept_ids or [], view, source)

        count_query = select(func.count()).select_from(query.subquery())
        total = (await self.db.execute(count_query)).scalar() or 0

        query = query.order_by(Resource.install_count.desc()).offset((page - 1) * page_size).limit(page_size)
        rows = (await self.db.execute(query)).all()
        items = [_to_response(r, s) for (r, s) in rows]
        # 批量回填 visible_dept_ids
        if items:
            dept_map = await get_resources_dept_ids_map(self.db, [it.id for it in items])
            for it in items:
                it.visible_dept_ids = dept_map.get(it.id, [])
        return items, total

    async def search_mcps(
        self, q: str, page: int = 1, page_size: int = 20,
        user_dept_ids: list[int] | None = None, view: str = "mine",
    ) -> tuple[list[McpResponse], int]:
        return await self.list_mcps(page=page, page_size=page_size, q=q, user_dept_ids=user_dept_ids, view=view)

    async def get_mcp(self, name: str) -> McpResponse | None:
        query = (
            select(Resource, McpSpec)
            .join(McpSpec, McpSpec.resource_id == Resource.id)
            .where(Resource.type == "mcp", Resource.name == name)
        )
        row = (await self.db.execute(query)).one_or_none()
        if row is None:
            return None
        resp = _to_response(*row)
        dept_map = await get_resources_dept_ids_map(self.db, [resp.id])
        resp.visible_dept_ids = dept_map.get(resp.id, [])
        return resp

    async def get_resource_id(self, name: str) -> int | None:
        result = await self.db.execute(
            select(Resource.id).where(Resource.type == "mcp", Resource.name == name)
        )
        return result.scalar_one_or_none()

    async def get_manifest(self) -> dict[str, str]:
        """name -> spec hash, used by CLI for change detection."""
        query = (
            select(Resource.name, McpSpec)
            .join(McpSpec, McpSpec.resource_id == Resource.id)
            .where(Resource.type == "mcp", Resource.status == "published")
        )
        rows = (await self.db.execute(query)).all()
        out: dict[str, str] = {}
        for name, spec in rows:
            payload = json.dumps(
                {
                    "command": spec.command,
                    "args": spec.args_json,
                    "url": spec.url,
                    "server_type": spec.server_type,
                },
                sort_keys=True,
            )
            out[name] = hashlib.sha256(payload.encode()).hexdigest()
        return out

    # ── install / uninstall (CLI reports) ────────────────────────────
    async def record_install(
        self, user_id: int, mcp_name: str, client: str, source: str, version: str | None = None
    ) -> bool:
        """Idempotent on (user, mcp, client). Returns True if newly inserted."""
        rid = await self.get_resource_id(mcp_name)
        if rid is None:
            return False

        existing = await self.db.execute(
            select(ResourceInstall).where(
                ResourceInstall.user_id == user_id,
                ResourceInstall.resource_id == rid,
                ResourceInstall.client == client,
            )
        )
        if existing.scalar_one_or_none():
            return False

        self.db.add(
            ResourceInstall(
                user_id=user_id,
                resource_id=rid,
                client=client,
                version=version,
                source=source,
            )
        )
        # bump install_count on the resource row
        resource = (
            await self.db.execute(select(Resource).where(Resource.id == rid))
        ).scalar_one()
        resource.install_count = (resource.install_count or 0) + 1
        await self.db.commit()
        return True

    async def record_uninstall(self, user_id: int, mcp_name: str, client: str) -> bool:
        rid = await self.get_resource_id(mcp_name)
        if rid is None:
            return False

        result = await self.db.execute(
            select(ResourceInstall).where(
                ResourceInstall.user_id == user_id,
                ResourceInstall.resource_id == rid,
                ResourceInstall.client == client,
            )
        )
        row = result.scalar_one_or_none()
        if row is None:
            return False

        await self.db.delete(row)
        resource = (
            await self.db.execute(select(Resource).where(Resource.id == rid))
        ).scalar_one()
        resource.install_count = max((resource.install_count or 1) - 1, 0)
        await self.db.commit()
        return True

    # ── admin write ──────────────────────────────────────────────────
    async def admin_create(self, author_id: int, body: McpCreateRequest) -> McpResponse:
        # name uniqueness per type
        existing = await self.db.execute(
            select(Resource).where(Resource.type == "mcp", Resource.name == body.name)
        )
        if existing.scalar_one_or_none():
            raise ValueError(f"MCP '{body.name}' already exists")

        resource = Resource(
            type="mcp",
            name=body.name,
            display_name=body.display_name,
            description=body.description,
            author_id=author_id,
            icon_url=body.icon_url,
            status=body.status,
            visibility=body.visibility,
            source="internal",
        )
        self.db.add(resource)
        await self.db.flush()

        spec = McpSpec(
            resource_id=resource.id,
            server_type=body.server_type,
            command=body.command,
            args_json=json.dumps(body.args) if body.args else None,
            env_required_json=json.dumps([e.model_dump() for e in body.env_required]) if body.env_required else None,
            env_default_json=json.dumps(body.env_default) if body.env_default else None,
            url=body.url,
            headers_json=json.dumps(body.headers) if body.headers else None,
            npm_package=body.npm_package,
            homepage_url=body.homepage_url,
            available_tools_json=(
                json.dumps([t.model_dump() for t in body.available_tools])
                if body.available_tools
                else None
            ),
            note=body.note,
            category=body.category,
        )
        self.db.add(spec)
        await self.db.flush()
        # 部门可见性
        await set_resource_dept_scope(self.db, resource, body.visible_dept_ids)
        await self.db.commit()
        await self.db.refresh(resource)
        await self.db.refresh(spec)
        resp = _to_response(resource, spec)
        dept_map = await get_resources_dept_ids_map(self.db, [resource.id])
        resp.visible_dept_ids = dept_map.get(resource.id, [])
        return resp

    async def admin_update(self, mcp_id: int, body: McpUpdateRequest) -> McpResponse:
        resource = (
            await self.db.execute(
                select(Resource).where(Resource.id == mcp_id, Resource.type == "mcp")
            )
        ).scalar_one_or_none()
        if resource is None:
            raise ValueError("MCP not found")

        spec = (
            await self.db.execute(select(McpSpec).where(McpSpec.resource_id == mcp_id))
        ).scalar_one()

        # Resource-level fields
        if body.name is not None:
            existing = await self.db.execute(
                select(Resource).where(
                    Resource.type == "mcp",
                    Resource.name == body.name,
                    Resource.id != mcp_id,
                )
            )
            if existing.scalar_one_or_none():
                raise ValueError(f"MCP '{body.name}' already exists")
            resource.name = body.name

        for field in ("display_name", "description", "icon_url", "visibility", "status", "featured", "review_comment"):
            v = getattr(body, field)
            if v is not None:
                setattr(resource, field, v)

        # 作者切换 — 校验 user 存在
        if body.author_id is not None:
            author = (
                await self.db.execute(select(User).where(User.id == body.author_id))
            ).scalar_one_or_none()
            if author is None:
                raise ValueError(f"User {body.author_id} not found")
            resource.author_id = body.author_id

        # Spec-level fields
        if body.server_type is not None:
            spec.server_type = body.server_type
        if body.command is not None:
            spec.command = body.command
        if body.args is not None:
            spec.args_json = json.dumps(body.args) if body.args else None
        if body.url is not None:
            spec.url = body.url
        if body.headers is not None:
            spec.headers_json = json.dumps(body.headers) if body.headers else None
        if body.env_required is not None:
            spec.env_required_json = (
                json.dumps([e.model_dump() for e in body.env_required]) if body.env_required else None
            )
        if body.env_default is not None:
            spec.env_default_json = json.dumps(body.env_default) if body.env_default else None
        if body.npm_package is not None:
            spec.npm_package = body.npm_package
        if body.homepage_url is not None:
            spec.homepage_url = body.homepage_url
        if body.available_tools is not None:
            spec.available_tools_json = (
                json.dumps([t.model_dump() for t in body.available_tools])
                if body.available_tools
                else None
            )
        if body.note is not None:
            spec.note = body.note
        if body.category is not None:
            spec.category = body.category

        # 部门可见性 (仅在 body 显式传了才更新)
        if body.visible_dept_ids is not None:
            await set_resource_dept_scope(self.db, resource, body.visible_dept_ids)

        await self.db.commit()
        await self.db.refresh(resource)
        await self.db.refresh(spec)
        resp = _to_response(resource, spec)
        dept_map = await get_resources_dept_ids_map(self.db, [resource.id])
        resp.visible_dept_ids = dept_map.get(resource.id, [])
        return resp

    async def admin_delete(self, mcp_id: int) -> None:
        resource = (
            await self.db.execute(
                select(Resource).where(Resource.id == mcp_id, Resource.type == "mcp")
            )
        ).scalar_one_or_none()
        if resource is None:
            raise ValueError("MCP not found")
        # CASCADE drops mcp_specs / resource_installs / etc.
        await self.db.delete(resource)
        await self.db.commit()

    async def run_doctor_all(self) -> dict:
        """Static health check across every MCP record.

        Doesn't actually spawn the server (too expensive + needs user env);
        flags obvious config holes:
          - stdio: command empty
          - http/sse: missing url, malformed url
          - env_required entries missing key/label
        """
        rows = (
            await self.db.execute(
                select(Resource, McpSpec)
                .join(McpSpec, McpSpec.resource_id == Resource.id)
                .where(Resource.type == "mcp")
            )
        ).all()

        issues: list[dict] = []
        healthy = 0
        warnings = 0
        failed = 0

        for resource, spec in rows:
            problems: list[str] = []

            if spec.server_type == "stdio":
                if not spec.command:
                    problems.append("stdio MCP 缺少 command")
            elif spec.server_type in ("http", "sse"):
                if not spec.url:
                    problems.append(f"{spec.server_type} MCP 缺少 url")
                elif not (spec.url.startswith("http://") or spec.url.startswith("https://")):
                    problems.append(f"url 格式不合法: {spec.url[:80]}")
            else:
                problems.append(f"未知 server_type: {spec.server_type!r}")

            try:
                env_list = json.loads(spec.env_required_json or "[]")
                for i, e in enumerate(env_list):
                    if not e.get("key") or not e.get("label"):
                        problems.append(f"env_required[{i}] 缺少 key 或 label")
            except json.JSONDecodeError:
                problems.append("env_required_json 不是合法 JSON")

            if problems:
                if spec.server_type == "stdio" and not spec.command:
                    failed += 1
                else:
                    warnings += 1
                issues.append({"name": resource.name, "problems": problems})
            else:
                healthy += 1

        return {
            "total": len(rows),
            "healthy": healthy,
            "warnings": warnings,
            "failed": failed,
            "issues": issues,
        }
