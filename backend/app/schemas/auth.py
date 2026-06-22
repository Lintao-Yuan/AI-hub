from pydantic import BaseModel


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"


class AuthPollResponse(BaseModel):
    status: str  # pending / ready
    access_token: str | None = None
    refresh_token: str | None = None


class RefreshRequest(BaseModel):
    refresh_token: str


class RefreshResponse(BaseModel):
    access_token: str


class HctctlReadyReportRequest(BaseModel):
    status: str = "ready"
    source: str = "auth_login"
    hctctl_version: str | None = None
