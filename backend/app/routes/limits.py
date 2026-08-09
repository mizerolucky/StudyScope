from fastapi import APIRouter

from app.config import settings
from app.schemas import LimitsOut

router = APIRouter(prefix="/api/limits", tags=["limits"])


@router.get("", response_model=LimitsOut)
async def get_limits() -> LimitsOut:
    return LimitsOut(max_summary_chunks=settings.max_summary_chunks)
