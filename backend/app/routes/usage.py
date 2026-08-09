from fastapi import APIRouter, Depends

from app.auth import Actor, get_actor, get_client_ip
from app.rate_limit import get_usage
from app.schemas import UsageOut

router = APIRouter(prefix="/api/usage", tags=["usage"])


@router.get("", response_model=UsageOut)
async def read_usage(
    actor: Actor = Depends(get_actor), client_ip: str = Depends(get_client_ip)
) -> UsageOut:
    return UsageOut(**await get_usage(actor, client_ip))
