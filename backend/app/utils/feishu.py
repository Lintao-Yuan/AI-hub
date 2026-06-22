import json
import logging
import time

import httpx

from app.config import settings

FEISHU_BASE = "https://open.feishu.cn/open-apis"

logger = logging.getLogger(__name__)


class FeishuClient:
    """Feishu API client with automatic app_access_token management."""

    def __init__(self):
        self._token: str = ""
        self._token_expires_at: float = 0
        self._http = httpx.AsyncClient(timeout=30)

    async def _ensure_token(self) -> str:
        if time.time() < self._token_expires_at - 60:
            return self._token
        resp = await self._http.post(
            f"{FEISHU_BASE}/auth/v3/app_access_token/internal",
            json={"app_id": settings.feishu_app_id, "app_secret": settings.feishu_app_secret},
        )
        data = resp.json()
        self._token = data["app_access_token"]
        self._token_expires_at = time.time() + data.get("expire", 7200)
        return self._token

    async def _get(self, path: str, params: dict | None = None) -> dict:
        token = await self._ensure_token()
        resp = await self._http.get(
            f"{FEISHU_BASE}{path}",
            headers={"Authorization": f"Bearer {token}"},
            params=params,
        )
        return resp.json()

    async def _post(self, path: str, json: dict | None = None) -> dict:
        token = await self._ensure_token()
        resp = await self._http.post(
            f"{FEISHU_BASE}{path}",
            headers={"Authorization": f"Bearer {token}"},
            json=json,
        )
        return resp.json()

    async def get_department_children(self, parent_dept_id: str = "0", page_token: str = "") -> dict:
        params = {"department_id_type": "open_department_id", "parent_department_id": parent_dept_id, "page_size": 50}
        if page_token:
            params["page_token"] = page_token
        return await self._get("/contact/v3/departments", params)

    async def get_department_users(self, dept_id: str, page_token: str = "") -> dict:
        params = {"department_id_type": "open_department_id", "department_id": dept_id, "page_size": 50}
        if page_token:
            params["page_token"] = page_token
        return await self._get("/contact/v3/users/find_by_department", params)

    async def get_user_by_code(self, code: str) -> dict:
        """OAuth code → user_info + tokens.

        返回结构(展开了原 oidc 的 data + 用户信息):
          {
            "user_info": { open_id, user_id, name, email, ... },
            "access_token": "u-xxx",
            "refresh_token": "ur-xxx",
            "expires_in": 7200,            # 秒
          }
        失败抛 RuntimeError(包含飞书 msg)。
        """
        token_resp = await self._post(
            "/authen/v1/oidc/access_token",
            json={"grant_type": "authorization_code", "code": code},
        )
        if token_resp.get("code") != 0:
            raise RuntimeError(f"Feishu OAuth token exchange failed: {token_resp.get('msg')}")
        token_data = token_resp.get("data", {})
        user_access_token = token_data.get("access_token", "")
        if not user_access_token:
            raise RuntimeError("Feishu OAuth response missing access_token")

        user_resp = await self._http.get(
            f"{FEISHU_BASE}/authen/v1/user_info",
            headers={"Authorization": f"Bearer {user_access_token}"},
        )
        user_data = user_resp.json()
        if user_data.get("code") != 0:
            raise RuntimeError(f"Feishu user_info failed: {user_data.get('msg')}")

        return {
            "user_info": user_data.get("data", {}),
            "access_token": user_access_token,
            "refresh_token": token_data.get("refresh_token", ""),
            "expires_in": token_data.get("expires_in", 7200),
        }

    async def refresh_user_access_token(self, refresh_token: str) -> dict:
        """Use refresh_token to get a new user_access_token.

        返回 {access_token, refresh_token, expires_in}。失败抛 RuntimeError —
        通常说明 refresh_token 也过期了,需要用户重新登录。
        """
        resp = await self._post(
            "/authen/v1/oidc/refresh_access_token",
            json={"grant_type": "refresh_token", "refresh_token": refresh_token},
        )
        if resp.get("code") != 0:
            raise RuntimeError(f"Feishu refresh_token failed: {resp.get('msg')}")
        data = resp.get("data", {})
        return {
            "access_token": data.get("access_token", ""),
            "refresh_token": data.get("refresh_token", refresh_token),
            "expires_in": data.get("expires_in", 7200),
        }

    async def send_card_as_user(self, user_access_token: str, receive_open_id: str, card: dict) -> bool:
        """以**某个用户**的身份给收件人发卡片(用 user_access_token)。

        收件人在飞书里看到的发件人就是这个用户本人(头像 + 名字),不是 Bot。
        失败 swallow + 日志,返回 False — 调用方据此决定是否 fallback 到 Bot。
        """
        try:
            resp = await self._http.post(
                f"{FEISHU_BASE}/im/v1/messages",
                params={"receive_id_type": "open_id"},
                headers={"Authorization": f"Bearer {user_access_token}"},
                json={
                    "receive_id": receive_open_id,
                    "msg_type": "interactive",
                    "content": json.dumps(card, ensure_ascii=False),
                },
                timeout=5.0,
            )
            data = resp.json()
            if data.get("code") != 0:
                logger.warning(
                    "Feishu send_card_as_user failed: receive_id=%s code=%s msg=%s",
                    receive_open_id, data.get("code"), data.get("msg"),
                )
                return False
            return True
        except Exception as e:
            logger.warning("Feishu send_card_as_user exception: receive_id=%s err=%s", receive_open_id, e)
            return False

    async def send_card_to_user(self, open_id: str, card: dict) -> bool:
        """以 **Bot 身份** 给用户发卡片(用 app/tenant_access_token)。fallback 路径用。"""
        try:
            token = await self._ensure_token()
            resp = await self._http.post(
                f"{FEISHU_BASE}/im/v1/messages",
                params={"receive_id_type": "open_id"},
                headers={"Authorization": f"Bearer {token}"},
                json={
                    "receive_id": open_id,
                    "msg_type": "interactive",
                    "content": json.dumps(card, ensure_ascii=False),
                },
                timeout=5.0,
            )
            data = resp.json()
            if data.get("code") != 0:
                logger.warning(
                    "Feishu send_card_to_user (bot) failed: open_id=%s code=%s msg=%s",
                    open_id, data.get("code"), data.get("msg"),
                )
                return False
            return True
        except Exception as e:
            logger.warning("Feishu send_card_to_user (bot) exception: open_id=%s err=%s", open_id, e)
            return False

    async def close(self):
        await self._http.aclose()


feishu_client = FeishuClient()
