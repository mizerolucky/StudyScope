import asyncio
import logging

from app.config import settings
from app.db import get_pool
from app.storage import delete_file

logger = logging.getLogger(__name__)


async def _sweep_once() -> None:
    pool = get_pool()
    rows = await pool.fetch(
        """
        select id, storage_path from documents
        where user_id is null
          and (
            last_active_at < now() - ($1 * interval '1 minute')
            or created_at < now() - ($2 * interval '1 hour')
          )
        """,
        settings.anonymous_idle_minutes,
        settings.anonymous_max_age_hours,
    )
    if not rows:
        return

    for row in rows:
        try:
            await delete_file(row["storage_path"])
        except Exception:
            logger.exception("Failed to delete storage file for swept document %s", row["id"])

    # chunks are removed via the documents.id foreign key's on delete cascade
    await pool.execute(
        "delete from documents where id = any($1::uuid[])", [row["id"] for row in rows]
    )
    logger.info("Anonymous sweep removed %d idle/expired document(s)", len(rows))


async def run_anonymous_sweep() -> None:
    """Periodically deletes anonymous documents that have gone idle for too
    long, or simply aged out — anonymous data is temporary by design, so this
    is the thing that actually enforces that, independent of whether the
    browser ever gets a chance to fire its own beforeunload cleanup."""
    while True:
        try:
            await _sweep_once()
        except Exception:
            logger.exception("Anonymous document sweep failed")
        await asyncio.sleep(settings.anonymous_sweep_interval_minutes * 60)
