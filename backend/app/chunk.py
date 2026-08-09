from dataclasses import dataclass

from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.config import settings
from app.extract import ExtractedPage


@dataclass
class Chunk:
    index: int
    content: str
    page_number: int | None


def chunk_pages(pages: list[ExtractedPage]) -> list[Chunk]:
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=settings.chunk_size,
        chunk_overlap=settings.chunk_overlap,
    )

    chunks: list[Chunk] = []
    for page in pages:
        for piece in splitter.split_text(page.text):
            chunks.append(Chunk(index=len(chunks), content=piece, page_number=page.page_number))

    return chunks
