from pydantic import BaseModel


class HealthResponse(BaseModel):
    status: str
    version: str


class ErrorResponse(BaseModel):
    detail: str


class PagedResponse(BaseModel):
    items: list
    total: int
    page: int
    page_size: int
