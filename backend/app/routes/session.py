import logging

from fastapi import APIRouter

from app.db import get_pool
from app.schemas import SessionEndIn
from app.storage import delete_file

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/session", tags=["session"])


# navigator.sendBeacon can only ever issue a POST — the Beacon API has no way
# to choose the HTTP method — so despite the delete-shaped semantics here,
# this has to be a POST endpoint for the frontend's beforeunload handler to
# be able to reach it at all.
@router.post("", status_code=204)
async def end_session(payload: SessionEndIn) -> None:
    pool = get_pool()
    rows = await pool.fetch(
        "select storage_path from documents where session_id = $1", payload.session_id
    )
    for row in rows:
        try:
            await delete_file(row["storage_path"])
        except Exception:
            logger.exception(
                "Failed to delete storage file for ended session %s", payload.session_id
            )
    # chunks are removed via the documents.id foreign key's on delete cascade
    await pool.execute("delete from documents where session_id = $1", payload.session_id)
