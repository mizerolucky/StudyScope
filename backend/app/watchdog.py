import asyncio
import logging

from app.config import settings
from app.db import get_pool

logger = logging.getLogger(__name__)

_CHECK_INTERVAL_SECONDS = 60


async def _timeout_stale_documents() -> None:
    pool = get_pool()
    # Larger documents legitimately take longer to process, so the cutoff scales
    # with page_count instead of being a single flat duration for every upload.
    # A document with no known page count (e.g. .docx) falls back to the base minutes.
    rows = await pool.fetch(
        """
        with due as (
            select
                id,
                greatest(
                    $1,
                    ceil(coalesce(page_count, 0) * $2 / 60.0 * $3)
                )::int as timeout_minutes
            from documents
            where status = 'processing'
        )
        update documents d
        set status = 'failed',
            error = 'Processing timed out after ' || due.timeout_minutes || ' minutes.'
        from due
        where d.id = due.id
          and d.created_at < now() - (due.timeout_minutes * interval '1 minute')
        returning d.id, due.timeout_minutes
        """,
        settings.processing_timeout_base_minutes,
        settings.seconds_per_page_estimate,
        settings.processing_timeout_safety_multiplier,
    )
    for row in rows:
        logger.warning(
            "Document %s marked failed: exceeded %d minute processing timeout",
            row["id"],
            row["timeout_minutes"],
        )


async def run_watchdog() -> None:
    """Periodically fail documents stuck in 'processing' past their timeout —
    catches both hung pipeline runs and rows orphaned by a server restart."""
    while True:
        try:
            await _timeout_stale_documents()
        except Exception:
            logger.exception("Processing-timeout watchdog sweep failed")
        await asyncio.sleep(_CHECK_INTERVAL_SECONDS)
