from contextlib import asynccontextmanager
import asyncio
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.routers import admin, app_comments, apps, auth, comments, github_proxy, health, install, mcp, plugin, reports, skills, stars, stats, tags, third_party, upload, users, webhooks, wellknown
from app.services.github_service import github_service
from app.services.refresh_scheduler import scheduler_loop
from app.utils.feishu import feishu_client


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Start background scheduler for third-party skill refresh
    task = asyncio.create_task(scheduler_loop())
    yield
    task.cancel()
    await feishu_client.close()
    await github_service.close()


app = FastAPI(title="Skills Hub API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(skills.router)
app.include_router(install.router)
app.include_router(mcp.router)
app.include_router(mcp.admin_router)
app.include_router(plugin.router)
app.include_router(plugin.admin_router)
app.include_router(github_proxy.router)
app.include_router(admin.router)
app.include_router(reports.router)
app.include_router(tags.router)
app.include_router(stars.router)
app.include_router(stats.router)
app.include_router(upload.router)
app.include_router(third_party.router)
app.include_router(webhooks.router)
app.include_router(wellknown.router)
app.include_router(apps.router)
app.include_router(apps.admin_router)
app.include_router(app_comments.router)
app.include_router(comments.router)
app.include_router(users.router)

# Static uploads (app icons, future user-uploaded assets)
_UPLOAD_DIR = Path(__file__).resolve().parents[1] / "data" / "uploads"
_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/static/uploads", StaticFiles(directory=str(_UPLOAD_DIR)), name="uploads")
