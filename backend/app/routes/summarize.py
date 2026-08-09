import json
import logging
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from app.auth import Actor, get_actor, get_client_ip
from app.config import settings
from app.db import get_pool
from app.prompts import SUMMARIZE_SYSTEM_PROMPT, build_summary_prompt
from app.rate_limit import enforce
from app.retrieve import fetch_all_chunks
from app.schemas import RetrievedChunk, SummarizeIn, SummarySourceInfo
from app.services.llm import generate

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/summarize", tags=["summarize"])


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@router.post("")
async def summarize_document(
    payload: SummarizeIn,
    actor: Actor = Depends(get_actor),
    client_ip: str = Depends(get_client_ip),
) -> StreamingResponse:
    pool = get_pool()
    document = await pool.fetchrow(
        "select status from documents where id = $1 and (user_id = $2::uuid or session_id = $3::text)",
        payload.document_id,
        actor.user_id,
        actor.session_id,
    )
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found")
    if document["status"] != "ready":
        raise HTTPException(
            status_code=400,
            detail=f"Document is not ready for summarizing (status: {document['status']})",
        )

    chunk_count = await pool.fetchval(
        "select count(*) from chunks where document_id = $1", payload.document_id
    )
    if chunk_count == 0:
        raise HTTPException(status_code=400, detail="This document has no content to summarize.")
    if chunk_count > settings.max_summary_chunks:
        raise HTTPException(
            status_code=400,
            detail=(
                f"This document has {chunk_count} chunks, which exceeds the "
                f"{settings.max_summary_chunks}-chunk limit for a full summary. "
                "Try asking about a specific topic instead."
            ),
        )

    # Enforced only once the request is known to be well-formed, for a
    # document the caller actually owns, and within the chunk-count cap
    # above — that cap applies regardless of who's asking, with no
    # per-actor override.
    await enforce(actor, client_ip, "summary")

    await pool.execute(
        "update documents set last_active_at = now() where id = $1", payload.document_id
    )

    rows = await fetch_all_chunks(payload.document_id)
    chunks = [RetrievedChunk(score=1.0, **row) for row in rows]
    pages = [c.page_number for c in chunks if c.page_number is not None]
    source_info = SummarySourceInfo(
        chunk_count=len(chunks),
        min_page=min(pages) if pages else None,
        max_page=max(pages) if pages else None,
    )

    async def event_stream() -> AsyncIterator[str]:
        yield _sse("sources", source_info.model_dump())

        prompt = build_summary_prompt(chunks)
        try:
            async for token in generate(prompt, system=SUMMARIZE_SYSTEM_PROMPT):
                yield _sse("token", {"text": token})
        except Exception:
            logger.exception("LLM summarization failed")
            yield _sse("error", {"message": "Failed to generate a summary. Please try again."})
            return

        yield _sse("done", {})

    return StreamingResponse(event_stream(), media_type="text/event-stream")
