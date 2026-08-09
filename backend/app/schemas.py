from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


class DocumentUploadOut(BaseModel):
    id: UUID
    filename: str
    status: str
    page_count: int | None = None
    estimated_minutes: int | None = None


class DocumentOut(BaseModel):
    id: UUID
    filename: str
    status: str
    created_at: datetime
    chunk_count: int
    error: str | None
    chunks_done: int
    chunks_total: int | None
    processing_stage: str | None


class QueryIn(BaseModel):
    document_ids: list[UUID]
    question: str


class RetrievedChunk(BaseModel):
    chunk_index: int
    page_number: int | None
    content: str
    score: float
    document_id: UUID
    filename: str


class QueryOut(BaseModel):
    chunks: list[RetrievedChunk]


class SummarizeIn(BaseModel):
    document_id: UUID


class SummarySourceInfo(BaseModel):
    chunk_count: int
    min_page: int | None
    max_page: int | None


class LimitsOut(BaseModel):
    max_summary_chunks: int


class SessionEndIn(BaseModel):
    session_id: str


class UsageOut(BaseModel):
    query_limit: int
    query_used: int
    summary_limit: int
    summary_used: int
    resets_at: datetime
