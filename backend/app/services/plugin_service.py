"""Plugin service — CRUD + install tracking on resources/plugin_specs tables.

Mirrors mcp_service.py. Adds fetch_from_github() to pull plugin.json + scan
bundled components from a GitHub repo by **shallow-cloning** the repo into a
temp dir (no GitHub API quota use). This keeps the curate flow working without
admin PAT or OAuth and removes the 60/hour anonymous rate limit.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import tempfile
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.resource import PluginSpec, Resource, ResourceInstall
from app.models.user import User
from app.schemas.plugin import (
    BundledComponent,
    PluginCreateRequest,
    PluginManifestPlugin,
    PluginResponse,
    PluginSpecData,
    PluginUpdateRequest,
)
from app.services.visibility_service import (
    filter_resources_by_user_depts,
    get_resources_dept_ids_map,
    set_resource_dept_scope,
)

logger = logging.getLogger(__name__)


async def _run_git(*args: str, cwd: str | None = None, timeout: float = 60.0) -> tuple[int, str, str]:
    """Run `git <args>` capturing stdout/stderr. Returns (rc, stdout, stderr).

    Uses thread-pool + sync subprocess.run because Windows uvicorn's default
    SelectorEventLoop doesn't support asyncio.create_subprocess_exec.
    """
    import subprocess

    env = os.environ.copy()
    env["GIT_TERMINAL_PROMPT"] = "0"  # never prompt for credentials

    def _run() -> tuple[int, str, str]:
        try:
            r = subprocess.run(
                ["git", *args],
                cwd=cwd,
                env=env,
                capture_output=True,
                timeout=timeout,
            )
        except subprocess.TimeoutExpired as exc:
            raise ValueError(f"git {' '.join(args[:2])} 超时(>{timeout}s)") from exc
        return (
            r.returncode or 0,
            r.stdout.decode("utf-8", errors="replace"),
            r.stderr.decode("utf-8", errors="replace"),
        )

    return await asyncio.to_thread(_run)


def _spec_data(spec: PluginSpec) -> PluginSpecData:
    bundled = []
    if spec.bundled_components_json:
        try:
            bundled = [BundledComponent(**c) for c in json.loads(spec.bundled_components_json)]
        except Exception:
            bundled = []
    plugin_json_obj = None
    if spec.plugin_json:
        try:
            plugin_json_obj = json.loads(spec.plugin_json)
        except Exception:
            plugin_json_obj = None
    return PluginSpecData(
        source_type=spec.source_type,  # type: ignore[arg-type]
        source_repo=spec.source_repo,
        source_path=spec.source_path,
        git_sha=spec.git_sha,
        ref=spec.ref,
        plugin_version=spec.plugin_version,
        plugin_json=plugin_json_obj,
        bundled_components=bundled,
        category=spec.category,
        note=spec.note,
        homepage_url=spec.homepage_url,
        upstream_marketplace_name=spec.upstream_marketplace_name,
        upstream_marketplace_source=spec.upstream_marketplace_source,
    )


def _to_response(resource: Resource, spec: PluginSpec) -> PluginResponse:
    return PluginResponse(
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


# ── GitHub fetch ─────────────────────────────────────────────────────


async def get_github_head_sha(repo: str, ref: str = "HEAD") -> str | None:
    """Resolve a ref to a 40-char commit SHA via `git ls-remote`.

    Uses HTTPS clone URL — no GitHub API call, no rate limit.
    Raises ValueError on auth/access failures so router can surface real cause.
    """
    clone_url = f"https://github.com/{repo}.git"
    rc, out, err = await _run_git("ls-remote", clone_url, ref, timeout=15)
    if rc != 0:
        msg = err.lower()
        if "not found" in msg or "could not read from remote repository" in msg or "repository not found" in msg:
            raise ValueError(f"仓库 '{repo}' 不存在或私有(git ls-remote 失败)")
        if "host key" in msg or "permission denied" in msg:
            raise ValueError(f"git 鉴权失败: {err.strip()[:200]}")
        raise ValueError(f"git ls-remote 失败: {err.strip()[:200]}")
    line = out.strip().split("\n", 1)[0] if out.strip() else ""
    if not line:
        return None
    sha = line.split()[0]
    return sha if len(sha) == 40 else None


def _scan_dir_for_plugin_jsons(root: Path) -> list[dict]:
    """Walk a checked-out repo dir and collect every .claude-plugin/plugin.json."""
    results: list[dict] = []
    for path in root.rglob(".claude-plugin/plugin.json"):
        try:
            pj = json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            continue
        rel = path.relative_to(root).as_posix()
        # dir_path = parent of `.claude-plugin/`
        dir_path = rel.rsplit("/.claude-plugin/plugin.json", 1)[0]
        if dir_path == rel:  # plugin.json was at repo root
            dir_path = ""
        repo_basename = root.name
        results.append({
            "name": pj.get("name") or (dir_path.rsplit("/", 1)[-1] if dir_path else repo_basename),
            "description": pj.get("description"),
            "version": pj.get("version"),
            "plugin_json_path": rel,
            "dir_path": dir_path,
        })
    return results


def _collect_bundled_components(plugin_dir: Path) -> list[BundledComponent]:
    """Inspect a plugin's directory for skills/, commands/, agents/, hooks/, .mcp.json."""
    components: list[BundledComponent] = []

    skills_dir = plugin_dir / "skills"
    if skills_dir.is_dir():
        for entry in sorted(skills_dir.iterdir()):
            if entry.is_dir():
                components.append(BundledComponent(kind="skill", name=entry.name))

    commands_dir = plugin_dir / "commands"
    if commands_dir.is_dir():
        for entry in sorted(commands_dir.iterdir()):
            if entry.is_file() and entry.name.endswith(".md"):
                components.append(BundledComponent(kind="command", name=f"/{entry.name[:-3]}"))

    agents_dir = plugin_dir / "agents"
    if agents_dir.is_dir():
        for entry in sorted(agents_dir.iterdir()):
            if entry.is_file() and entry.name.endswith(".md"):
                components.append(BundledComponent(kind="agent", name=entry.name[:-3]))

    if (plugin_dir / "hooks" / "hooks.json").is_file():
        components.append(BundledComponent(kind="hook", name="hooks.json"))

    mcp_file = plugin_dir / ".mcp.json"
    if mcp_file.is_file():
        try:
            mcp_obj = json.loads(mcp_file.read_text(encoding="utf-8"))
            for n in (mcp_obj.get("mcpServers") or {}).keys():
                components.append(BundledComponent(kind="mcp", name=n))
        except Exception:
            components.append(BundledComponent(kind="mcp", name=".mcp.json"))

    return components


async def scan_github_for_plugins(repo: str) -> list[dict]:
    """Shallow-clone the repo HEAD and find every .claude-plugin/plugin.json
    that is also listed in the repo's marketplace.json `plugins[]` array.

    This filters out template/example directories that physically have a
    plugin.json but are not actually published by the upstream marketplace —
    `claude plugin install <name>@<marketplace>` would fail on those because
    Claude Code looks them up via marketplace.json, not the filesystem.
    """
    clone_url = f"https://github.com/{repo}.git"
    tmp = tempfile.mkdtemp(prefix="hctplugin_scan_")
    try:
        rc, out, err = await _run_git(
            "clone",
            "--depth", "1",
            "--filter=blob:none",
            "--quiet",
            "--config", "core.autocrlf=false",
            clone_url,
            tmp,
            timeout=120,
        )
        if rc != 0:
            logger.warning("scan_github_for_plugins clone %s failed: %s", repo, err.strip()[:300])
            return []
        root = Path(tmp)
        all_plugins = _scan_dir_for_plugin_jsons(root)

        # cross-check against marketplace.json — only return published ones
        mkt_file = root / ".claude-plugin" / "marketplace.json"
        if mkt_file.is_file():
            try:
                mkt_obj = json.loads(mkt_file.read_text(encoding="utf-8"))
                published = {p.get("name") for p in mkt_obj.get("plugins", []) if p.get("name")}
                if published:
                    return [p for p in all_plugins if p["name"] in published]
            except Exception:
                pass
        # no marketplace.json or empty plugins[] — return raw scan (single-plugin repo case)
        return all_plugins
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


async def fetch_from_github(
    repo: str, path: str | None, sha: str
) -> tuple[dict | None, list[BundledComponent], dict | None]:
    """Shallow-fetch the repo at the given SHA, parse plugin.json + bundled components
    + upstream marketplace.json (if repo has one at root).

    Returns (plugin_json_obj, components, marketplace_meta).
    marketplace_meta is `{"name": str, "source": "owner/repo"}` if the source repo
    has a valid `.claude-plugin/marketplace.json` at root, else None.
    On any failure the corresponding slot is None / empty.
    """
    clone_url = f"https://github.com/{repo}.git"
    tmp = tempfile.mkdtemp(prefix="hctplugin_fetch_")
    try:
        # init + fetch a single SHA — works even if SHA is not on HEAD
        rc, _, err = await _run_git("init", "--quiet", tmp, timeout=15)
        if rc != 0:
            logger.warning("git init %s failed: %s", tmp, err.strip()[:200])
            return None, [], None
        rc, _, err = await _run_git("remote", "add", "origin", clone_url, cwd=tmp, timeout=10)
        if rc != 0:
            return None, [], None
        rc, _, err = await _run_git(
            "fetch",
            "--depth", "1",
            "--quiet",
            "origin", sha,
            cwd=tmp,
            timeout=120,
        )
        if rc != 0:
            # fall back: clone HEAD shallow (some servers reject fetch-by-sha when uploadpack.allowReachableSHA1InWant is false)
            shutil.rmtree(tmp, ignore_errors=True)
            tmp = tempfile.mkdtemp(prefix="hctplugin_fetch_")
            rc, _, err2 = await _run_git(
                "clone", "--depth", "50", "--quiet",
                "--config", "core.autocrlf=false",
                clone_url, tmp,
                timeout=120,
            )
            if rc != 0:
                logger.warning("fallback clone %s failed: %s", repo, err2.strip()[:200])
                return None, [], None
            # try checkout the SHA
            rc, _, err3 = await _run_git("checkout", "--quiet", sha, cwd=tmp, timeout=15)
            if rc != 0:
                # SHA not in shallow history → unshallow and retry
                await _run_git("fetch", "--unshallow", "--quiet", cwd=tmp, timeout=180)
                rc, _, err4 = await _run_git("checkout", "--quiet", sha, cwd=tmp, timeout=15)
                if rc != 0:
                    logger.warning("checkout %s failed: %s", sha, err4.strip()[:200])
                    return None, [], None
        else:
            rc, _, err = await _run_git("checkout", "--quiet", "FETCH_HEAD", cwd=tmp, timeout=15)
            if rc != 0:
                logger.warning("checkout FETCH_HEAD failed: %s", err.strip()[:200])
                return None, [], None

        repo_root = Path(tmp)
        plugin_dir = repo_root / path.strip("/") if path else repo_root
        plugin_json_file = plugin_dir / ".claude-plugin" / "plugin.json"
        if not plugin_json_file.is_file():
            return None, [], None
        try:
            plugin_json_obj = json.loads(plugin_json_file.read_text(encoding="utf-8"))
        except Exception:
            return None, [], None

        components = _collect_bundled_components(plugin_dir)

        # try to read upstream marketplace.json from repo root
        marketplace_meta: dict | None = None
        mkt_file = repo_root / ".claude-plugin" / "marketplace.json"
        if mkt_file.is_file():
            try:
                mkt_obj = json.loads(mkt_file.read_text(encoding="utf-8"))
                mkt_name = mkt_obj.get("name")
                if mkt_name:
                    published_names = sorted(
                        {p.get("name") for p in mkt_obj.get("plugins", []) if p.get("name")}
                    )
                    marketplace_meta = {
                        "name": mkt_name,
                        "source": repo,
                        "published_plugins": published_names,
                    }
            except Exception:
                marketplace_meta = None

        return plugin_json_obj, components, marketplace_meta
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ── Service ──────────────────────────────────────────────────────────


class PluginService:
    def __init__(self, db: AsyncSession):
        self.db = db

    # public read

    async def list_plugins(
        self,
        page: int = 1,
        page_size: int = 20,
        status: str = "published",
        q: str | None = None,
        category: str | None = None,
        source: str | None = None,
        user_dept_ids: list[int] | None = None,
        view: str = "mine",
    ) -> tuple[list[PluginResponse], int]:
        query = (
            select(Resource, PluginSpec)
            .join(PluginSpec, PluginSpec.resource_id == Resource.id)
            .where(Resource.type == "plugin")
        )
        if status and status != "all":
            query = query.where(Resource.status == status)
        if q:
            query = query.where(
                Resource.name.ilike(f"%{q}%")
                | Resource.display_name.ilike(f"%{q}%")
                | Resource.description.ilike(f"%{q}%")
            )
        if category:
            if category == "其他":
                query = query.where((PluginSpec.category == category) | (PluginSpec.category.is_(None)))
            else:
                query = query.where(PluginSpec.category == category)

        # source 不在这里单独过滤,由 filter_resources_by_user_depts 统一处理
        query = filter_resources_by_user_depts(query, user_dept_ids or [], view, source)

        count_query = select(func.count()).select_from(query.subquery())
        total = (await self.db.execute(count_query)).scalar() or 0

        query = query.order_by(Resource.install_count.desc()).offset((page - 1) * page_size).limit(page_size)
        rows = (await self.db.execute(query)).all()
        items = [_to_response(r, s) for (r, s) in rows]
        if items:
            dept_map = await get_resources_dept_ids_map(self.db, [it.id for it in items])
            for it in items:
                it.visible_dept_ids = dept_map.get(it.id, [])
        return items, total

    async def search_plugins(self, q: str, page: int = 1, page_size: int = 20,
                             user_dept_ids: list[int] | None = None, view: str = "mine"):
        return await self.list_plugins(page=page, page_size=page_size, q=q,
                                       user_dept_ids=user_dept_ids, view=view)

    async def get_plugin(self, name: str) -> PluginResponse | None:
        query = (
            select(Resource, PluginSpec)
            .join(PluginSpec, PluginSpec.resource_id == Resource.id)
            .where(Resource.type == "plugin", Resource.name == name)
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
            select(Resource.id).where(Resource.type == "plugin", Resource.name == name)
        )
        return result.scalar_one_or_none()

    async def get_manifest(self) -> list[PluginManifestPlugin]:
        """marketplace.json plugins[] — only published ones with github source."""
        query = (
            select(Resource, PluginSpec)
            .join(PluginSpec, PluginSpec.resource_id == Resource.id)
            .where(Resource.type == "plugin", Resource.status == "published")
        )
        rows = (await self.db.execute(query)).all()
        out: list[PluginManifestPlugin] = []
        for resource, spec in rows:
            if spec.source_type == "github" and spec.source_repo:
                # Emit as `url` (no path) or `git-subdir` (monorepo) — both use HTTPS
                # to avoid SSH host-key prompts on user machines. SHA pin is supported
                # by git-subdir; for `url` we fall back to a ref string.
                clone_url = f"https://github.com/{spec.source_repo}.git"
                if spec.source_path:
                    src: dict = {
                        "source": "git-subdir",
                        "url": clone_url,
                        "path": spec.source_path,
                    }
                    if spec.git_sha:
                        src["sha"] = spec.git_sha
                    if spec.ref:
                        src["ref"] = spec.ref
                else:
                    src = {"source": "url", "url": clone_url}
                    # `url` source does not pin SHA in Claude Code's schema,
                    # so the pin lives only in our HCT Hub UI for audit.
            elif spec.source_type == "url":
                src = {"source": "url", "url": spec.source_repo or spec.homepage_url or ""}
            else:
                continue  # local-only plugins skipped from public marketplace

            # Pull author from cached upstream plugin.json if available
            author: dict | None = None
            if spec.plugin_json:
                try:
                    pj = json.loads(spec.plugin_json)
                    a = pj.get("author")
                    if isinstance(a, dict) and a.get("name"):
                        author = {"name": a["name"]}
                        if a.get("email"):
                            author["email"] = a["email"]
                    elif isinstance(a, str):
                        author = {"name": a}
                except Exception:
                    pass
            if author is None:
                author = {"name": "HCT Internal"}

            out.append(
                PluginManifestPlugin(
                    name=resource.name,
                    description=resource.description,
                    author=author,
                    category=spec.category,
                    source=src,
                    homepage=spec.homepage_url,
                )
            )
        return out

    # install / uninstall

    async def record_install(
        self, user_id: int, plugin_name: str, client: str, source: str, version: str | None = None
    ) -> bool:
        rid = await self.get_resource_id(plugin_name)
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
        resource = (
            await self.db.execute(select(Resource).where(Resource.id == rid))
        ).scalar_one()
        resource.install_count = (resource.install_count or 0) + 1
        await self.db.commit()
        return True

    async def record_uninstall(self, user_id: int, plugin_name: str, client: str) -> bool:
        rid = await self.get_resource_id(plugin_name)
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

    # admin write

    async def admin_create(
        self, author_id: int, body: PluginCreateRequest, fetch_remote: bool = True
    ) -> PluginResponse:
        existing = await self.db.execute(
            select(Resource).where(Resource.type == "plugin", Resource.name == body.name)
        )
        if existing.scalar_one_or_none():
            raise ValueError(f"Plugin '{body.name}' already exists")

        # SHA pin enforcement for github source
        if body.source_type == "github" and not body.git_sha:
            raise ValueError("github source must pin a git_sha (40-char hex)")

        resource = Resource(
            type="plugin",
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

        plugin_json_obj: dict | None = None
        components: list[BundledComponent] = []
        marketplace_meta: dict | None = None
        if (
            fetch_remote
            and body.source_type == "github"
            and body.source_repo
            and body.git_sha
        ):
            plugin_json_obj, components, marketplace_meta = await fetch_from_github(
                body.source_repo, body.source_path, body.git_sha
            )

        spec = PluginSpec(
            resource_id=resource.id,
            source_type=body.source_type,
            source_repo=body.source_repo,
            source_path=body.source_path,
            git_sha=body.git_sha,
            ref=body.ref,
            plugin_version=body.plugin_version,
            plugin_json=json.dumps(plugin_json_obj) if plugin_json_obj else None,
            bundled_components_json=(
                json.dumps([c.model_dump() for c in components]) if components else None
            ),
            category=body.category,
            note=body.note,
            homepage_url=body.homepage_url,
            upstream_marketplace_name=(marketplace_meta or {}).get("name"),
            upstream_marketplace_source=(marketplace_meta or {}).get("source"),
        )
        self.db.add(spec)
        await self.db.flush()
        await set_resource_dept_scope(self.db, resource, body.visible_dept_ids)
        await self.db.commit()
        await self.db.refresh(resource)
        await self.db.refresh(spec)
        resp = _to_response(resource, spec)
        dept_map = await get_resources_dept_ids_map(self.db, [resource.id])
        resp.visible_dept_ids = dept_map.get(resource.id, [])
        return resp

    async def admin_update(self, plugin_id: int, body: PluginUpdateRequest) -> PluginResponse:
        resource = (
            await self.db.execute(
                select(Resource).where(Resource.id == plugin_id, Resource.type == "plugin")
            )
        ).scalar_one_or_none()
        if resource is None:
            raise ValueError("Plugin not found")
        spec = (
            await self.db.execute(select(PluginSpec).where(PluginSpec.resource_id == plugin_id))
        ).scalar_one()

        for field in (
            "display_name",
            "description",
            "icon_url",
            "visibility",
            "status",
            "featured",
            "review_comment",
        ):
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

        for field in (
            "source_type",
            "source_repo",
            "source_path",
            "git_sha",
            "ref",
            "plugin_version",
            "category",
            "note",
            "homepage_url",
        ):
            v = getattr(body, field)
            if v is not None:
                setattr(spec, field, v)

        if body.visible_dept_ids is not None:
            await set_resource_dept_scope(self.db, resource, body.visible_dept_ids)

        await self.db.commit()
        await self.db.refresh(resource)
        await self.db.refresh(spec)
        resp = _to_response(resource, spec)
        dept_map = await get_resources_dept_ids_map(self.db, [resource.id])
        resp.visible_dept_ids = dept_map.get(resource.id, [])
        return resp

    async def admin_delete(self, plugin_id: int) -> None:
        resource = (
            await self.db.execute(
                select(Resource).where(Resource.id == plugin_id, Resource.type == "plugin")
            )
        ).scalar_one_or_none()
        if resource is None:
            raise ValueError("Plugin not found")
        await self.db.delete(resource)
        await self.db.commit()

    async def admin_sync(self, plugin_id: int) -> PluginResponse:
        """Re-fetch plugin.json + components from GitHub for an existing plugin."""
        resource = (
            await self.db.execute(
                select(Resource).where(Resource.id == plugin_id, Resource.type == "plugin")
            )
        ).scalar_one_or_none()
        if resource is None:
            raise ValueError("Plugin not found")
        spec = (
            await self.db.execute(select(PluginSpec).where(PluginSpec.resource_id == plugin_id))
        ).scalar_one()

        if spec.source_type != "github" or not spec.source_repo or not spec.git_sha:
            raise ValueError("Only github-sourced plugins with pinned git_sha can be synced")

        plugin_json_obj, components, marketplace_meta = await fetch_from_github(
            spec.source_repo, spec.source_path, spec.git_sha
        )
        spec.plugin_json = json.dumps(plugin_json_obj) if plugin_json_obj else None
        spec.bundled_components_json = (
            json.dumps([c.model_dump() for c in components]) if components else None
        )
        if marketplace_meta:
            spec.upstream_marketplace_name = marketplace_meta["name"]
            spec.upstream_marketplace_source = marketplace_meta["source"]
        await self.db.commit()
        await self.db.refresh(spec)
        return _to_response(resource, spec)

    async def admin_sync_all(self) -> dict:
        """Bulk re-fetch every github-sourced plugin.

        For each plugin: resolve HEAD SHA on the source repo, refetch
        plugin.json + bundled components, bump git_sha. Failures are
        captured and the plugin is moved to `pending_review` so an admin
        is prompted to look at it. Returns aggregate counts.
        """
        rows = (
            await self.db.execute(
                select(Resource, PluginSpec)
                .join(PluginSpec, PluginSpec.resource_id == Resource.id)
                .where(Resource.type == "plugin")
            )
        ).all()

        total = len(rows)
        updated = 0
        unchanged = 0
        failed = 0
        skipped = 0
        failures: list[dict] = []

        for resource, spec in rows:
            if spec.source_type != "github" or not spec.source_repo:
                skipped += 1
                continue
            try:
                ref = spec.ref or "HEAD"
                head_sha = await get_github_head_sha(spec.source_repo, ref)
                if not head_sha:
                    raise ValueError(f"could not resolve HEAD on {spec.source_repo}@{ref}")

                plugin_json_obj, components, marketplace_meta = await fetch_from_github(
                    spec.source_repo, spec.source_path, head_sha
                )

                old_sha = spec.git_sha
                new_json = json.dumps(plugin_json_obj) if plugin_json_obj else None
                new_components = (
                    json.dumps([c.model_dump() for c in components]) if components else None
                )
                changed = (
                    old_sha != head_sha
                    or spec.plugin_json != new_json
                    or spec.bundled_components_json != new_components
                )

                spec.git_sha = head_sha
                spec.plugin_json = new_json
                spec.bundled_components_json = new_components
                if marketplace_meta:
                    spec.upstream_marketplace_name = marketplace_meta["name"]
                    spec.upstream_marketplace_source = marketplace_meta["source"]
                if changed:
                    updated += 1
                else:
                    unchanged += 1
            except Exception as e:  # noqa: BLE001
                failed += 1
                failures.append({"name": resource.name, "error": str(e)[:200]})
                # Demote to pending_review so an admin sees it next time.
                if resource.status == "published":
                    resource.status = "pending_review"

        await self.db.commit()
        return {
            "total": total,
            "updated": updated,
            "unchanged": unchanged,
            "failed": failed,
            "skipped": skipped,
            "failures": failures,
        }
