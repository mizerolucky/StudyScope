import asyncio
import logging
from uuid import UUID

import asyncpg

from app.chunk import chunk_pages
from app.config import settings
from app.db import get_pool
from app.embed import embed_texts
from app.extract import extract_text
from app.storage import download_file

logger = logging.getLogger(__name__)


async def _is_cancelled(pool: asyncpg.Pool, document_id: UUID) -> bool:
    return bool(
        await pool.fetchval(
            "select cancel_requested from documents where id = $1", document_id
        )
    )


async def _handle_cancel(pool: asyncpg.Pool, document_id: UUID) -> None:
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute("delete from chunks where document_id = $1", document_id)
        await conn.execute(
            """
            update documents
            set status = 'cancelled',
                chunks_done = 0,
                chunks_total = null,
                processing_stage = null,
                cancel_requested = false
            where id = $1
            """,
            document_id,
        )
    logger.info("Document %s: processing cancelled by user", document_id)


async def process_document(document_id: UUID, filename: str, storage_path: str) -> None:
    pool = get_pool()
    try:
        await pool.execute(
            "update documents set processing_stage = 'extracting' where id = $1", document_id
        )
        content = await download_file(storage_path)
        pages = await asyncio.to_thread(extract_text, filename, content)

        await pool.execute(
            "update documents set processing_stage = 'chunking' where id = $1", document_id
        )
        chunks = await asyncio.to_thread(chunk_pages, pages)

        await pool.execute(
            "update documents set chunks_total = $2, processing_stage = 'embedding' where id = $1",
            document_id,
            len(chunks),
        )

        batch_size = settings.embedding_batch_size
        total_batches = (len(chunks) + batch_size - 1) // batch_size if chunks else 0
        chunks_done = 0

        for batch_index in range(total_batches):
            if await _is_cancelled(pool, document_id):
                await _handle_cancel(pool, document_id)
                return

            batch = chunks[batch_index * batch_size : (batch_index + 1) * batch_size]
            embeddings = await asyncio.to_thread(embed_texts, [c.content for c in batch])
            logger.info(
                "Document %s: embedded batch %d/%d (%d chunks)",
                document_id,
                batch_index + 1,
                total_batches,
                len(batch),
            )

            async with pool.acquire() as conn, conn.transaction():
                await conn.executemany(
                    """
                    insert into chunks (document_id, chunk_index, content, page_number, embedding)
                    values ($1, $2, $3, $4, $5)
                    """,
                    [
                        (document_id, chunk.index, chunk.content, chunk.page_number, embedding)
                        for chunk, embedding in zip(batch, embeddings)
                    ],
                )

            chunks_done += len(batch)
            await pool.execute(
                "update documents set chunks_done = $2 where id = $1", document_id, chunks_done
            )

        if await _is_cancelled(pool, document_id):
            await _handle_cancel(pool, document_id)
            return

        await pool.execute(
            "update documents set status = 'ready', processing_stage = null where id = $1",
            document_id,
        )
    except Exception as exc:
        logger.exception("Document %s: processing failed", document_id)
        await pool.execute(
            "update documents set status = 'failed', error = $2, processing_stage = null where id = $1",
            document_id,
            str(exc),
        )
