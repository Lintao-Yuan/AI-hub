import base64
import hashlib
import logging

import httpx

from app.config import settings

try:
    import yaml  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover
    yaml = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)

API_BASE = "https://api.github.com"


class GitHubService:
    """Read files from the GitHub skills repo."""

    def __init__(self):
        self._http = httpx.AsyncClient(
            timeout=30,
            headers={
                "Authorization": f"token {settings.github_pat}",
                "Accept": "application/vnd.github.v3+json",
            },
        )
        self._owner, self._repo = settings.github_repo.split("/", 1)
        self._branch = settings.github_branch

    # ── helpers ──────────────────────────────────────────────────────

    @property
    def _repo_prefix(self) -> str:
        return f"{API_BASE}/repos/{self._owner}/{self._repo}"

    @property
    def repo_full_name(self) -> str:
        return settings.github_repo

    @property
    def branch(self) -> str:
        return self._branch

    # ── read ─────────────────────────────────────────────────────────

    async def get_file_content(self, path: str) -> str | None:
        """Get raw file content from the repo."""
        url = f"{self._repo_prefix}/contents/{path}"
        resp = await self._http.get(
            url,
            params={"ref": self._branch},
            headers={"Accept": "application/vnd.github.v3.raw"},
        )
        if resp.status_code == 200:
            return resp.text
        return None

    async def list_skills(self) -> list[dict]:
        """Find all directories containing SKILL.md using Git Tree API (single request, any depth)."""
        url = f"{self._repo_prefix}/git/trees/{self._branch}?recursive=1"
        resp = await self._http.get(url)
        if resp.status_code != 200:
            return []

        tree = resp.json().get("tree", [])
        skill_dirs: dict[str, str] = {}

        for item in tree:
            if item["type"] == "blob" and item["path"].endswith("/SKILL.md"):
                dir_path = item["path"].rsplit("/SKILL.md", 1)[0]
                name = dir_path.rsplit("/", 1)[-1]
                skill_dirs[name] = dir_path

        return [{"name": name, "path": path, "type": "dir"} for name, path in sorted(skill_dirs.items())]

    async def get_third_party_skill(self, owner: str, repo: str) -> str | None:
        """Get SKILL.md from a third-party GitHub repo using the service account PAT."""
        for path in ["SKILL.md", ".cursor/skills/SKILL.md", ".claude/skills/SKILL.md"]:
            url = f"{API_BASE}/repos/{owner}/{repo}/contents/{path}"
            resp = await self._http.get(url, headers={"Accept": "application/vnd.github.v3.raw"})
            if resp.status_code == 200:
                return resp.text
        return None

    # ── scan third-party repo for all SKILL.md ─────────────────────────

    async def scan_third_party_skills(self, owner: str, repo: str) -> list[dict]:
        """Scan a third-party repo for ALL SKILL.md files using Git Tree API.

        Returns list of:
            {"name": str, "skill_md_path": str, "description": str, "dir_path": str}
        """
        tree_url = f"{API_BASE}/repos/{owner}/{repo}/git/trees/HEAD?recursive=1"
        resp = await self._http.get(tree_url)
        if resp.status_code != 200:
            return []

        tree = resp.json().get("tree", [])
        results: list[dict] = []

        for item in tree:
            if item["type"] != "blob" or not item["path"].endswith("SKILL.md"):
                continue
            skill_md_path = item["path"]
            # Determine directory and skill name
            if "/" in skill_md_path:
                dir_path = skill_md_path.rsplit("/SKILL.md", 1)[0]
                name = dir_path.rsplit("/", 1)[-1]
            else:
                dir_path = ""
                name = repo  # root-level SKILL.md uses repo name

            # Fetch content to parse frontmatter
            file_url = f"{API_BASE}/repos/{owner}/{repo}/contents/{skill_md_path}"
            file_resp = await self._http.get(
                file_url, headers={"Accept": "application/vnd.github.v3.raw"}
            )
            if file_resp.status_code != 200:
                continue

            fm = self._parse_frontmatter(file_resp.text)
            results.append({
                "name": fm.get("name", name),
                "description": fm.get("description", ""),
                "skill_md_path": skill_md_path,
                "dir_path": dir_path,
            })

        return results

    # ── fetch third-party bundle ────────────────────────────────────────

    _ALLOWED_TEXT_EXTS = {".md", ".json", ".yaml", ".yml", ".txt", ".js", ".ts", ".py", ".sh"}
    _MAX_BUNDLE_FILES = 20
    _MAX_SINGLE_FILE = 512 * 1024  # 512KB
    _MAX_TOTAL_BUNDLE = 5 * 1024 * 1024  # 5MB

    async def fetch_third_party_bundle(
        self, owner: str, repo: str, skill_path: str | None = None
    ) -> dict | None:
        """Fetch SKILL.md and related files from a third-party repo.

        Args:
            owner: GitHub owner
            repo: GitHub repo name
            skill_path: Optional explicit path to SKILL.md or its parent directory.
                If None, tries common locations (root, .cursor/skills/, .claude/skills/).

        Returns:
            {
                "skill_md": str,
                "skill_md_path": str,
                "files": dict[str, str],
                "repo_description": str,
            } or None if no SKILL.md found.
        """
        skill_md_path: str | None = None
        skill_md_content: str | None = None

        if skill_path:
            # Explicit path provided — try it directly
            # If it's a directory path, append /SKILL.md
            candidates = [skill_path]
            if not skill_path.endswith("SKILL.md"):
                candidates = [
                    f"{skill_path.rstrip('/')}/SKILL.md",
                    skill_path,
                ]
            for path in candidates:
                url = f"{API_BASE}/repos/{owner}/{repo}/contents/{path}"
                resp = await self._http.get(url, headers={"Accept": "application/vnd.github.v3.raw"})
                if resp.status_code == 200:
                    skill_md_path = path
                    skill_md_content = resp.text
                    break
        else:
            # Try common locations
            for path in ["SKILL.md", ".cursor/skills/SKILL.md", ".claude/skills/SKILL.md"]:
                url = f"{API_BASE}/repos/{owner}/{repo}/contents/{path}"
                resp = await self._http.get(url, headers={"Accept": "application/vnd.github.v3.raw"})
                if resp.status_code == 200:
                    skill_md_path = path
                    skill_md_content = resp.text
                    break

        if skill_md_path is None or skill_md_content is None:
            return None

        # Determine base directory of the skill
        if "/" in skill_md_path:
            base_dir = skill_md_path.rsplit("/", 1)[0]
        else:
            base_dir = ""

        # Fetch repo description
        repo_desc = ""
        repo_resp = await self._http.get(f"{API_BASE}/repos/{owner}/{repo}")
        if repo_resp.status_code == 200:
            repo_desc = repo_resp.json().get("description") or ""

        # Collect additional files from the same directory using Tree API
        files: dict[str, str] = {"SKILL.md": skill_md_content}

        if base_dir:
            # Get tree for the base directory
            tree_url = f"{API_BASE}/repos/{owner}/{repo}/git/trees/HEAD?recursive=1"
            tree_resp = await self._http.get(tree_url)
            if tree_resp.status_code == 200:
                tree = tree_resp.json().get("tree", [])
                total_size = len(skill_md_content.encode("utf-8"))
                file_count = 1

                for item in tree:
                    if item["type"] != "blob":
                        continue
                    item_path = item["path"]
                    if not item_path.startswith(base_dir + "/"):
                        continue
                    if item_path == skill_md_path:
                        continue

                    # Check extension
                    ext = ""
                    if "." in item_path.rsplit("/", 1)[-1]:
                        ext = "." + item_path.rsplit(".", 1)[-1].lower()
                    if ext not in self._ALLOWED_TEXT_EXTS:
                        continue

                    # Check size from tree metadata
                    file_size = item.get("size", 0)
                    if file_size > self._MAX_SINGLE_FILE:
                        continue
                    if total_size + file_size > self._MAX_TOTAL_BUNDLE:
                        break
                    if file_count >= self._MAX_BUNDLE_FILES:
                        break

                    # Fetch file content
                    file_url = f"{API_BASE}/repos/{owner}/{repo}/contents/{item_path}"
                    file_resp = await self._http.get(
                        file_url, headers={"Accept": "application/vnd.github.v3.raw"}
                    )
                    if file_resp.status_code == 200:
                        relative_path = item_path[len(base_dir) + 1:]
                        files[relative_path] = file_resp.text
                        total_size += len(file_resp.text.encode("utf-8"))
                        file_count += 1

        return {
            "skill_md": skill_md_content,
            "skill_md_path": skill_md_path,
            "files": files,
            "repo_description": repo_desc,
        }

    # ── push to branch ──────────────────────────────────────────────

    async def push_skill_to_branch(
        self,
        skill_name: str,
        version: str,
        files_dict: dict[str, str],
        author_name: str,
        changelog: str | None = None,
    ) -> tuple[str, str | None]:
        """Push files directly to the configured branch.

        Returns (tree_url, last_commit_sha). last_commit_sha is the SHA of the
        commit produced by the FINAL file PUT — every file gets its own commit
        via the Contents API, so the last one is what callers should display
        and link from.
        """
        last_commit_sha: str | None = None

        for file_path, content in files_dict.items():
            full_path = f"skills/{skill_name}/{file_path}"
            encoded = base64.b64encode(content.encode("utf-8")).decode("ascii")

            existing_resp = await self._http.get(
                f"{self._repo_prefix}/contents/{full_path}",
                params={"ref": self._branch},
            )
            commit_subject = f"feat({skill_name}): v{version} by {author_name}"
            commit_body = changelog.strip() if changelog else ""
            commit_message = f"{commit_subject}\n\n{commit_body}" if commit_body else commit_subject
            body: dict = {
                "message": commit_message,
                "content": encoded,
                "branch": self._branch,
            }
            if existing_resp.status_code == 200:
                body["sha"] = existing_resp.json()["sha"]

            put_resp = await self._http.put(
                f"{self._repo_prefix}/contents/{full_path}",
                json=body,
            )
            if put_resp.status_code not in (200, 201):
                logger.error("Failed to push %s: %s %s", full_path, put_resp.status_code, put_resp.text)
                raise RuntimeError(f"Failed to push {full_path}: {put_resp.status_code}")

            try:
                last_commit_sha = put_resp.json().get("commit", {}).get("sha") or last_commit_sha
            except Exception:  # pragma: no cover — defensive
                pass

        tree_url = f"https://github.com/{self._owner}/{self._repo}/tree/{self._branch}/skills/{skill_name}"
        return tree_url, last_commit_sha

    # ── delete from branch ──────────────────────────────────────────

    async def delete_skill_from_branch(self, skill_name: str, github_path: str | None = None) -> None:
        """Delete all files under skills/{skill_name}/ on the configured branch.
        If github_path is provided, extract the directory from it as a fallback.
        """
        # Determine the directory to delete
        dir_path = f"skills/{skill_name}"
        resp = await self._http.get(
            f"{self._repo_prefix}/contents/{dir_path}",
            params={"ref": self._branch},
        )

        # If not found and github_path hints at a different directory name, try that
        if resp.status_code != 200 and github_path:
            # github_path is like "skills/oversea-kb/SKILL.md" — extract parent dir
            parts = github_path.rstrip("/").rsplit("/", 1)
            alt_dir = parts[0] if len(parts) > 1 else github_path.rstrip("/")
            if alt_dir != dir_path:
                resp = await self._http.get(
                    f"{self._repo_prefix}/contents/{alt_dir}",
                    params={"ref": self._branch},
                )
                if resp.status_code == 200:
                    dir_path = alt_dir

        if resp.status_code != 200:
            return

        await self._delete_directory_recursive(dir_path, resp.json())

    async def _delete_directory_recursive(self, dir_path: str, items) -> None:
        """Recursively delete all files in a directory."""
        if not isinstance(items, list):
            return

        for item in items:
            if item["type"] == "file":
                del_resp = await self._http.request(
                    "DELETE",
                    f"{self._repo_prefix}/contents/{item['path']}",
                    json={
                        "message": f"chore: unpublish {dir_path.split('/')[-1]}",
                        "sha": item["sha"],
                        "branch": self._branch,
                    },
                )
                if del_resp.status_code not in (200, 204):
                    logger.error("Failed to delete %s: %s", item["path"], del_resp.status_code)
            elif item["type"] == "dir":
                # Recurse into subdirectory
                sub_resp = await self._http.get(
                    f"{self._repo_prefix}/contents/{item['path']}",
                    params={"ref": self._branch},
                )
                if sub_resp.status_code == 200:
                    await self._delete_directory_recursive(item["path"], sub_resp.json())

    # ── sync repo skills ────────────────────────────────────────────

    async def sync_repo_skills(self) -> list[dict]:
        """Scan all directories containing SKILL.md and return parsed metadata."""
        dirs = await self.list_skills()
        results: list[dict] = []

        for d in dirs:
            dir_name = d["name"]
            dir_path = d["path"]
            skill_md = await self.get_file_content(f"{dir_path}/SKILL.md")
            if skill_md is None:
                logger.debug("No SKILL.md in %s, skipping", dir_name)
                continue

            fm = self._parse_frontmatter(skill_md)
            metadata = fm.get("metadata", {}) or {}
            content_hash = hashlib.sha256(skill_md.encode("utf-8")).hexdigest()

            results.append({
                "name": fm.get("name", dir_name),
                "description": fm.get("description", ""),
                "version": metadata.get("version", "0.0.0"),
                "author": metadata.get("author", ""),
                "content_hash": content_hash,
                "skill_md_content": skill_md,
                "dir_path": dir_path,
            })

        return results

    # ── frontmatter parser ──────────────────────────────────────────

    @staticmethod
    def _parse_frontmatter(content: str) -> dict:
        """Extract YAML frontmatter from a Markdown file."""
        if not content.startswith("---"):
            return {}
        parts = content.split("---", 2)
        if len(parts) < 3:
            return {}
        if yaml is None:
            logger.warning("PyYAML not installed, cannot parse frontmatter")
            return {}
        try:
            return yaml.safe_load(parts[1]) or {}
        except Exception:
            logger.warning("Failed to parse YAML frontmatter")
            return {}

    async def close(self):
        await self._http.aclose()


github_service = GitHubService()
