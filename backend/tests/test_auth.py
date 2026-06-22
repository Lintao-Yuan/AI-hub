import pytest

from app.services.auth_service import AuthService


@pytest.mark.asyncio
async def test_jwt_roundtrip():
    service = AuthService()
    token = service.create_jwt(user_id=1, name="张三", role="user", department_id=10)
    payload = service.verify_jwt(token)
    assert payload["sub"] == 1
    assert payload["name"] == "张三"
    assert payload["role"] == "user"


@pytest.mark.asyncio
async def test_jwt_expired():
    import jwt as pyjwt
    from datetime import datetime, timedelta, timezone
    from app.config import settings

    payload = {
        "sub": 1,
        "name": "test",
        "role": "user",
        "exp": datetime.now(timezone.utc) - timedelta(hours=1),
    }
    token = pyjwt.encode(payload, settings.jwt_secret, algorithm="HS256")
    service = AuthService()
    result = service.verify_jwt(token)
    assert result is None
