from uuid import UUID

import asyncpg

from app.config import settings
from app.db import get_pool
from app.embed import embed_texts

_CHUNK_SELECT = """
    select
        c.chunk_index, c.page_number, c.content,
        1 - (c.embedding <=> $1) as score,
        d.id as document_id, d.filename
    from chunks c
    join documents d on d.id = c.document_id
    where c.document_id = $2
    order by c.embedding <=> $1
    limit $3
"""


async def _top_k_for(document_id: UUID) -> int:
    pool = get_pool()
    chunk_count = await pool.fetchval(
        "select count(*) from chunks where document_id = $1", document_id
    )
    return (
        settings.retrieval_top_k_large
        if chunk_count > settings.retrieval_top_k_chunk_threshold
        else settings.retrieval_top_k_small
    )


async def retrieve_chunks(document_id: UUID, question: str) -> list[asyncpg.Record]:
    pool = get_pool()
    top_k = await _top_k_for(document_id)

    # bge-small-en-v1.5 was trained with this instruction prefix on the query side
    # only; document chunks are embedded as-is, never with this prefix.
    prefixed_question = f"{settings.embedding_query_prefix}{question}"
    embedding = embed_texts([prefixed_question])[0]

    return await pool.fetch(_CHUNK_SELECT, embedding, document_id, top_k)


async def retrieve_chunks_multi(
    document_ids: list[UUID], question: str
) -> list[asyncpg.Record]:
    """Retrieve top-K independently from EACH document — so one large or
    highly-relevant document can't monopolise the results — then merge by
    score and keep only the best N overall."""
    pool = get_pool()
    prefixed_question = f"{settings.embedding_query_prefix}{question}"
    embedding = embed_texts([prefixed_question])[0]

    all_rows: list[asyncpg.Record] = []
    for document_id in document_ids:
        top_k = await _top_k_for(document_id)
        rows = await pool.fetch(_CHUNK_SELECT, embedding, document_id, top_k)
        all_rows.extend(rows)

    all_rows.sort(key=lambda row: row["score"], reverse=True)
    n = min(10, 4 * len(document_ids))
    return all_rows[:n]


async def fetch_all_chunks(document_id: UUID) -> list[asyncpg.Record]:
    pool = get_pool()
    return await pool.fetch(
        """
        select
            c.chunk_index, c.page_number, c.content,
            d.id as document_id, d.filename
        from chunks c
        join documents d on d.id = c.document_id
        where c.document_id = $1
        order by c.chunk_index
        """,
        document_id,
    )
