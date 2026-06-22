"""storage_service — 历史版本快照在文件系统上的读写。

每个 Skill 的每个版本独立目录:
  ${STORAGE_ROOT}/skills/{name}/{version}/
    ├── SKILL.md          # 主文件
    ├── ...               # frontmatter 里 files 字段列出的其他文件
    └── _meta.json        # 该版本元数据(version, content_hash, git_commit_sha, changelog)

publish 流程拿到一份完整 files dict 后,调用 write_version_snapshot 落盘;
rollback 时,通过 read_version_snapshot 把内容读出来,作为新 current 的依据。

注意:files dict 的 key 是相对路径(如 "SKILL.md"、"scripts/foo.py"),value 是文件内容字符串。
"""

import json
import logging
import re
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.resource import Resource, ResourceVersion

logger = logging.getLogger(__name__)


# semver: MAJOR.MINOR.PATCH 可选 -prerelease 和 +build 后缀。
# 也接受 GitHub commit sha 截断作为版本号(12 位 hex,第三方 skill 用)。
_SEMVER_RE = re.compile(
    r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"
    r"(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?"
    r"(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$"
)
_COMMIT_SHA_RE = re.compile(r"^[0-9a-f]{7,40}$")


def validate_version_string(version: str) -> None:
    """校验版本号格式:接受 semver 或 git commit sha 截断。

    抛 ValueError 时由调用方转 HTTPException 422。
    """
    if not version or not isinstance(version, str):
        raise ValueError("version 不能为空")
    if not (_SEMVER_RE.match(version) or _COMMIT_SHA_RE.match(version)):
        raise ValueError(
            f"version 格式无效: '{version}'。要求 semver(如 1.2.0、1.0.0-beta)"
            f"或 commit sha(7-40 位 hex)"
        )


def _safe_segment(s: str) -> str:
    """防御性:版本号/skill 名不应含路径分隔符。"""
    if "/" in s or "\\" in s or ".." in s:
        raise ValueError(f"Unsafe path segment: {s!r}")
    return s


def get_storage_root() -> Path:
    """返回存储根目录的 Path,自动创建。"""
    root = Path(settings.storage_root)
    root.mkdir(parents=True, exist_ok=True)
    return root


def get_version_dir(skill_name: str, version: str) -> Path:
    """返回某 skill 某版本的目录路径(不自动创建)。"""
    return get_storage_root() / "skills" / _safe_segment(skill_name) / _safe_segment(version)


def get_relative_storage_path(skill_name: str, version: str) -> str:
    """返回写进 DB 的相对路径(不含 storage_root 前缀,方便迁移)。"""
    return f"skills/{_safe_segment(skill_name)}/{_safe_segment(version)}"


def write_version_snapshot(
    skill_name: str,
    version: str,
    files: dict[str, str],
    *,
    content_hash: str,
    git_commit_sha: str | None = None,
    changelog: str | None = None,
) -> str:
    """把一份 files 字典写到 ${STORAGE_ROOT}/skills/{name}/{version}/。

    返回相对路径(写进 ResourceVersion.storage_path)。

    幂等:同 name + version 调用多次会覆盖。
    """
    version_dir = get_version_dir(skill_name, version)
    version_dir.mkdir(parents=True, exist_ok=True)

    for rel_path, content in files.items():
        # 防御:files key 不应逃出目录
        target = (version_dir / rel_path).resolve()
        if not str(target).startswith(str(version_dir.resolve())):
            raise ValueError(f"Path escapes version dir: {rel_path!r}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")

    meta = {
        "skill_name": skill_name,
        "version": version,
        "content_hash": content_hash,
        "git_commit_sha": git_commit_sha,
        "changelog": changelog,
        "snapshotted_at": datetime.now(timezone.utc).isoformat(),
    }
    (version_dir / "_meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    logger.info("snapshot written: %s/%s -> %s", skill_name, version, version_dir)
    return get_relative_storage_path(skill_name, version)


def read_version_snapshot(skill_name: str, version: str) -> dict[str, str] | None:
    """读出某版本所有文件,返回 {rel_path: content}。版本不存在返回 None。"""
    version_dir = get_version_dir(skill_name, version)
    if not version_dir.is_dir():
        return None

    files: dict[str, str] = {}
    for path in version_dir.rglob("*"):
        if not path.is_file():
            continue
        rel = path.relative_to(version_dir).as_posix()
        if rel == "_meta.json":
            continue
        try:
            files[rel] = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            logger.warning("skip non-utf8 file in snapshot: %s", path)
    return files


async def create_version_with_snapshot(
    db: AsyncSession,
    *,
    resource: Resource,
    version: str,
    content_hash: str,
    files: dict[str, str],
    author_id: int | None = None,
    git_commit_sha: str | None = None,
    changelog: str | None = None,
    set_as_current: bool = True,
) -> ResourceVersion:
    """统一的"创建版本记录 + 落盘快照 + 指针指向新版本"流程。

    所有 publish 入口(upload/admin/third_party/refresh/webhook)都应调用这一个函数,
    避免漏写 storage_path / files_json / current_version_id 中的任何一个。

    set_as_current=False 用于偶发场景(例如同步导入旧版本不应改变当前指针)。
    幂等性:同 resource_id + version 已存在时返回已有记录,不重复落盘。
    """
    from sqlalchemy import select

    validate_version_string(version)

    existing = (
        await db.execute(
            select(ResourceVersion).where(
                ResourceVersion.resource_id == resource.id,
                ResourceVersion.version == version,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        logger.info(
            "version already exists, skip: resource=%s version=%s",
            resource.name,
            version,
        )
        if set_as_current and resource.current_version_id != existing.id:
            resource.current_version_id = existing.id
        return existing

    storage_path = write_version_snapshot(
        resource.name,
        version,
        files,
        content_hash=content_hash,
        git_commit_sha=git_commit_sha,
        changelog=changelog,
    )

    ver = ResourceVersion(
        resource_id=resource.id,
        version=version,
        content_hash=content_hash,
        git_commit_sha=git_commit_sha,
        changelog=changelog,
        author_id=author_id,
        files_json=json.dumps(files, ensure_ascii=False),
        storage_path=storage_path,
    )
    db.add(ver)
    await db.flush()

    if set_as_current:
        resource.current_version_id = ver.id

    return ver
