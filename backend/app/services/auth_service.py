from datetime import datetime, timedelta, timezone

import jwt as pyjwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.user import User


class AuthService:
    def create_jwt(
        self,
        user_id: int,
        name: str,
        role: str,
        department_id: int | None = None,
        level1_dept_id: int | None = None,
        level2_dept_id: int | None = None,
    ) -> str:
        payload = {
            "sub": user_id,
            "name": name,
            "role": role,
            "department_id": department_id,
            "level1_dept_id": level1_dept_id,
            "level2_dept_id": level2_dept_id,
            "exp": datetime.now(timezone.utc) + timedelta(hours=settings.jwt_expire_hours),
        }
        return pyjwt.encode(payload, settings.jwt_secret, algorithm="HS256")

    def create_refresh_token(self, user_id: int) -> str:
        """长效 token,仅用于换新的 access_token。
        故意不携带 name/role/dept — 续期时由 DB 当前值现刷,避免 90 天里角色变更不生效。"""
        payload = {
            "sub": user_id,
            "typ": "refresh",
            "exp": datetime.now(timezone.utc) + timedelta(days=settings.jwt_refresh_expire_days),
        }
        return pyjwt.encode(payload, settings.jwt_secret, algorithm="HS256")

    def verify_jwt(self, token: str) -> dict | None:
        try:
            return pyjwt.decode(
                token,
                settings.jwt_secret,
                algorithms=["HS256"],
                options={"verify_sub": False},
            )
        except pyjwt.ExpiredSignatureError:
            return None
        except pyjwt.InvalidTokenError:
            return None

    def verify_refresh_token(self, token: str) -> int | None:
        """返回 user_id;无效/过期/非 refresh 类型一律返回 None。"""
        payload = self.verify_jwt(token)
        if not payload:
            return None
        if payload.get("typ") != "refresh":
            return None
        sub = payload.get("sub")
        return int(sub) if sub is not None else None

    async def get_or_create_user(
        self,
        db: AsyncSession,
        feishu_user_data: dict,
        *,
        user_access_token: str | None = None,
        user_refresh_token: str | None = None,
        token_expires_in: int | None = None,
    ) -> User:
        """Upsert user from Feishu OAuth result. Optionally persist user-level tokens
        so we can later send Feishu messages on behalf of this user (评论通知用)."""
        data = feishu_user_data.get("data", feishu_user_data)
        open_id = data.get("open_id", "")

        result = await db.execute(select(User).where(User.feishu_open_id == open_id))
        user = result.scalar_one_or_none()

        token_expires_at = None
        if user_access_token and token_expires_in:
            # 提前 60s 过期,避免边界
            token_expires_at = datetime.now(timezone.utc) + timedelta(seconds=max(60, token_expires_in - 60))

        if user:
            user.name = data.get("name", user.name)
            user.avatar_url = data.get("avatar_url", user.avatar_url)
            user.last_login_at = datetime.now(timezone.utc)
            if user_access_token:
                user.feishu_access_token = user_access_token
            if user_refresh_token:
                user.feishu_refresh_token = user_refresh_token
            if token_expires_at:
                user.feishu_token_expires_at = token_expires_at
            await db.commit()
            return user

        user = User(
            name=data.get("name", "Unknown"),
            feishu_open_id=open_id,
            feishu_user_id=data.get("user_id"),
            feishu_union_id=data.get("union_id"),
            email=data.get("email"),
            mobile=data.get("mobile"),
            avatar_url=data.get("avatar_url"),
            last_login_at=datetime.now(timezone.utc),
            feishu_access_token=user_access_token,
            feishu_refresh_token=user_refresh_token,
            feishu_token_expires_at=token_expires_at,
        )
        # Auto-assign admin role by email
        email = data.get("email", "")
        admin_emails = [e.strip() for e in settings.admin_emails.split(",") if e.strip()]
        if email and email in admin_emails:
            user.role = "super_admin"
        db.add(user)
        await db.commit()
        await db.refresh(user)
        return user
