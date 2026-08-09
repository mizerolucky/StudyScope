import asyncio
import math
import tempfile
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, UploadFile
from pypdf import PdfReader

from app.auth import Actor, get_actor
from app.config import settings
from app.db import get_pool
from app.pipeline import process_document
from app.schemas import DocumentOut, DocumentUploadOut
from app.storage import delete_file, upload_file

router = APIRouter(prefix="/api/documents", tags=["documents"])

ALLOWED_EXTENSIONS = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}

UPLOAD_CHUNK_SIZE = 1024 * 1024  # 1MB


def _count_pdf_pages(path: Path) -> int:
    return len(PdfReader(str(path)).pages)


async def _save_upload_to_disk(file: UploadFile, tmp_path: Path) -> None:
    """Stream the incoming upload to disk in chunks rather than buffering the
    whole file in memory, enforcing the size limit as bytes arrive."""
    total_bytes = 0
    with open(tmp_path, "wb") as tmp:
        while chunk := await file.read(UPLOAD_CHUNK_SIZE):
            total_bytes += len(chunk)
            if total_bytes > settings.max_upload_bytes:
                raise HTTPException(
                    status_code=413,
                    detail=f"File exceeds the {settings.max_upload_mb}MB upload limit",
                )
            await asyncio.to_thread(tmp.write, chunk)


@router.post("/upload", response_model=DocumentUploadOut)
async def upload_document(
    file: UploadFile,
    background_tasks: BackgroundTasks,
    actor: Actor = Depends(get_actor),
) -> DocumentUploadOut:
    filename = file.filename or ""
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Only .pdf and .docx files are supported")

    page_count: int | None = None
    estimated_minutes: int | None = None

    with tempfile.TemporaryDirectory() as tmp_dir:
        tmp_path = Path(tmp_dir) / f"upload{ext}"
        await _save_upload_to_disk(file, tmp_path)

        if ext == ".pdf":
            page_count = await asyncio.to_thread(_count_pdf_pages, tmp_path)
            if page_count > settings.max_pages:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"This PDF has {page_count} pages, which exceeds the "
                        f"{settings.max_pages}-page limit."
                    ),
                )
            if page_count > settings.page_count_warning_threshold:
                estimated_minutes = max(
                    1, math.ceil(page_count * settings.seconds_per_page_estimate / 60)
                )

        document_id = uuid4()
        storage_path = f"{document_id}{ext}"
        await upload_file(storage_path, tmp_path, ALLOWED_EXTENSIONS[ext])

    pool = get_pool()
    row = await pool.fetchrow(
        """
        insert into documents
            (id, filename, storage_path, status, page_count, processing_stage, user_id, session_id)
        values ($1, $2, $3, 'processing', $4, 'extracting', $5, $6)
        returning id, filename, status
        """,
        document_id,
        filename,
        storage_path,
        page_count,
        actor.user_id,
        actor.session_id,
    )

    background_tasks.add_task(process_document, document_id, filename, storage_path)

    return DocumentUploadOut(**row, page_count=page_count, estimated_minutes=estimated_minutes)


@router.get("", response_model=list[DocumentOut])
async def list_documents(actor: Actor = Depends(get_actor)) -> list[DocumentOut]:
    pool = get_pool()
    rows = await pool.fetch(
        """
        select
            d.id, d.filename, d.status, d.created_at, d.error,
            d.chunks_done, d.chunks_total, d.processing_stage,
            count(c.id) as chunk_count
        from documents d
        left join chunks c on c.document_id = d.id
        where d.user_id = $1::uuid or d.session_id = $2::text
        group by d.id
        order by d.created_at desc
        """,
        actor.user_id,
        actor.session_id,
    )
    return [DocumentOut(**row) for row in rows]


@router.delete("/{document_id}", status_code=204)
async def delete_document(document_id: UUID, actor: Actor = Depends(get_actor)) -> None:
    pool = get_pool()
    row = await pool.fetchrow(
        "select storage_path from documents where id = $1 and (user_id = $2::uuid or session_id = $3::text)",
        document_id,
        actor.user_id,
        actor.session_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Document not found")

    await delete_file(row["storage_path"])
    # chunks are removed via the documents.id foreign key's on delete cascade
    await pool.execute("delete from documents where id = $1", document_id)


@router.delete("/{document_id}/processing", status_code=204)
async def cancel_processing(document_id: UUID, actor: Actor = Depends(get_actor)) -> None:
    pool = get_pool()
    row = await pool.fetchrow(
        "select status from documents where id = $1 and (user_id = $2::uuid or session_id = $3::text)",
        document_id,
        actor.user_id,
        actor.session_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Document not found")
    if row["status"] != "processing":
        raise HTTPException(
            status_code=400,
            detail=f"Document is not currently processing (status: {row['status']})",
        )
    await pool.execute(
        "update documents set cancel_requested = true where id = $1", document_id
    )
