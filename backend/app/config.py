# api/app/config.py
from pathlib import Path

from pydantic_settings import BaseSettings


_BACKEND_DIR = Path(__file__).resolve().parents[1]
_DEFAULT_DB_PATH = (_BACKEND_DIR / "data" / "skills_hub.db").as_posix()
_DEFAULT_STORAGE_ROOT = (_BACKEND_DIR / "data" / "storage").as_posix()
_DEFAULT_ENV_FILE = str(_BACKEND_DIR / ".env")


class Settings(BaseSettings):
    # Database
    database_url: str = f"sqlite+aiosqlite:///{_DEFAULT_DB_PATH}"

    # Feishu OAuth
    feishu_app_id: str = ""
    feishu_app_secret: str = ""
    feishu_redirect_uri: str = "http://localhost:10030/api/auth/feishu/callback"

    # GitHub
    github_pat: str = ""
    github_repo: str = "your-org/your-skills-repo"
    github_branch: str = "main"
    # 上传 zip 时是否同步推到 GitHub hct-skills 仓。
    # 关:版本流水的 git_commit_sha 留空(默认,测试期不打扰)
    # 开:每次发布会用服务账号 commit + push,拿回 commit SHA
    skills_github_push_enabled: bool = False

    # JWT
    jwt_secret: str = "change-me-in-production"
    jwt_expire_hours: int = 168  # access token: 7 days
    jwt_refresh_expire_days: int = 90  # refresh token: 90 days

    # Frontend
    frontend_url: str = "http://localhost:10031"

    # Admin
    admin_emails: str = "admin@example.com"

    # API
    api_host: str = "0.0.0.0"
    api_port: int = 10030

    # Third-party skill refresh
    third_party_refresh_days: int = 3
    third_party_audit_threshold: int = 80

    # 历史版本快照存储根目录。
    # 本地开发: backend/data/storage
    # 生产容器: /data/storage (volume 映射宿主机 /var/lib/skills_hub/storage)
    storage_root: str = _DEFAULT_STORAGE_ROOT

    model_config = {"env_file": _DEFAULT_ENV_FILE, "env_file_encoding": "utf-8"}


settings = Settings()
