import json
import logging
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from app.auth import Actor, get_actor, get_client_ip
from app.db import get_pool
from app.prompts import (
    EXPLAIN_SYSTEM_PROMPT,
    MULTI_SOURCE_SYSTEM_PROMPT,
    build_explanation_prompt,
    build_multi_source_prompt,
)
from app.rate_limit import enforce
from app.retrieve import retrieve_chunks, retrieve_chunks_multi
from app.schemas import QueryIn, RetrievedChunk
from app.services.llm import generate

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/query", tags=["query"])


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@router.post("")
async def query_document(
    payload: QueryIn,
    actor: Actor = Depends(get_actor),
    client_ip: str = Depends(get_client_ip),
) -> StreamingResponse:
    if not payload.question.strip():
        raise HTTPException(status_code=400, detail="question must not be empty")
    if not payload.document_ids:
        raise HTTPException(status_code=400, detail="At least one document must be selected")

    pool = get_pool()
    # Scoping by owner here means a document the caller doesn't own falls
    # into the same "missing" bucket as one that doesn't exist at all —
    # a 404, never a 403, so existence of someone else's document is never
    # revealed.
    rows = await pool.fetch(
        """
        select id, filename, status from documents
        where id = any($1::uuid[]) and (user_id = $2::uuid or session_id = $3::text)
        """,
        payload.document_ids,
        actor.user_id,
        actor.session_id,
    )
    found_ids = {row["id"] for row in rows}
    missing = [str(doc_id) for doc_id in payload.document_ids if doc_id not in found_ids]
    if missing:
        raise HTTPException(
            status_code=404, detail=f"Document(s) not found: {', '.join(missing)}"
        )

    not_ready = [row["filename"] for row in rows if row["status"] != "ready"]
    if not_ready:
        raise HTTPException(
            status_code=400,
            detail=f"These documents are not ready for querying: {', '.join(not_ready)}",
        )

    # Enforced only once the request is known to be well-formed and for
    # documents the caller actually owns — a typo'd document id shouldn't
    # cost anyone a slot of their daily quota.
    await enforce(actor, client_ip, "query")

    await pool.execute(
        "update documents set last_active_at = now() where id = any($1::uuid[])",
        payload.document_ids,
    )

    is_multi = len(payload.document_ids) > 1
    if is_multi:
        chunk_rows = await retrieve_chunks_multi(payload.document_ids, payload.question)
    else:
        chunk_rows = await retrieve_chunks(payload.document_ids[0], payload.question)
    chunks = [RetrievedChunk(**row) for row in chunk_rows]

    async def event_stream() -> AsyncIterator[str]:
        yield _sse("sources", {"chunks": [c.model_dump(mode="json") for c in chunks]})

        if not chunks:
            scope = "these documents" if is_multi else "this document"
            yield _sse(
                "token",
                {"text": f"The notes for {scope} don't cover anything relevant to that question."},
            )
            yield _sse("done", {})
            return

        if is_multi:
            prompt = build_multi_source_prompt(payload.question, chunks)
            system = MULTI_SOURCE_SYSTEM_PROMPT
        else:
            prompt = build_explanation_prompt(payload.question, chunks)
            system = EXPLAIN_SYSTEM_PROMPT

        try:
            async for token in generate(prompt, system=system):
                yield _sse("token", {"text": token})
        except Exception:
            logger.exception("LLM generation failed")
            yield _sse("error", {"message": "Failed to generate an explanation. Please try again."})
            return

        yield _sse("done", {})

    return StreamingResponse(event_stream(), media_type="text/event-stream")
