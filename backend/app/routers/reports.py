"""Admin usage report endpoints — generates a Markdown report for a given period.

GET  /api/admin/reports/generate?start=YYYY-MM-DD&end=YYYY-MM-DD&format=markdown|text
     - format=markdown (default): returns markdown body in JSON, for preview
     - format=download: triggers a .md file download
POST also supported with body {start, end} for symmetry.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import require_admin
from app.services.report_service import generate_report

router = APIRouter(prefix="/api/admin/reports", tags=["admin-reports"])

MAX_PERIOD_DAYS = 366


def _parse_date(s: str, field: str) -> date:
    try:
        return date.fromisoformat(s)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"{field} 格式错误,应为 YYYY-MM-DD") from exc


def _validate_period(start: date, end: date) -> None:
    if start > end:
        raise HTTPException(status_code=400, detail="开始日期不能晚于结束日期")
    if (end - start).days + 1 > MAX_PERIOD_DAYS:
        raise HTTPException(status_code=400, detail=f"统计周期不能超过 {MAX_PERIOD_DAYS} 天")


@router.get("/generate")
async def generate(
    start: str = Query(..., description="周期开始日期 YYYY-MM-DD"),
    end: str = Query(..., description="周期结束日期 YYYY-MM-DD"),
    format: str = Query("preview", pattern="^(preview|download)$"),
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    start_d = _parse_date(start, "start")
    end_d = _parse_date(end, "end")
    _validate_period(start_d, end_d)

    result = await generate_report(
        db=db,
        period_start=start_d,
        period_end=end_d,
        operator_name=current_user.get("name") or "管理员",
        operator_email=current_user.get("email"),
        scope_label="全公司",
    )
    md = result["markdown"]

    if format == "download":
        # filename: hct-hub-report-2026-05-01_2026-05-25.md
        beijing_stamp = datetime.now(timezone.utc).astimezone(
            timezone(timedelta(hours=8))
        ).strftime("%Y%m%d-%H%M")
        filename = f"hct-hub-report-{start_d.isoformat()}_{end_d.isoformat()}-{beijing_stamp}.md"
        return Response(
            content=md.encode("utf-8"),
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    return {
        "period_start": start_d.isoformat(),
        "period_end": end_d.isoformat(),
        "markdown": md,
    }
