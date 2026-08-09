import re
from dataclasses import dataclass
from io import BytesIO

import docx
from pypdf import PdfReader

MIN_EXTRACTED_CHARS = 100


class ExtractionError(Exception):
    pass


@dataclass
class ExtractedPage:
    page_number: int | None
    text: str


def extract_text(filename: str, content: bytes) -> list[ExtractedPage]:
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

    if ext == ".pdf":
        pages = _extract_pdf(content)
    elif ext == ".docx":
        pages = _extract_docx(content)
    else:
        raise ExtractionError(f"Unsupported file type: {ext}")

    pages = [
        ExtractedPage(page_number=page.page_number, text=_normalize_whitespace(page.text))
        for page in pages
    ]

    total_chars = sum(len(page.text.strip()) for page in pages)
    if total_chars < MIN_EXTRACTED_CHARS:
        raise ExtractionError(
            "This document appears to be a scanned PDF with no extractable text "
            "layer (only found {} characters of text). Try a version with a text "
            "layer or run OCR first.".format(total_chars)
        )

    return pages


def _normalize_whitespace(text: str) -> str:
    text = re.sub(r"[ \t]+", " ", text)
    text = "\n".join(line.rstrip() for line in text.split("\n"))
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _extract_pdf(content: bytes) -> list[ExtractedPage]:
    reader = PdfReader(BytesIO(content))
    return [
        ExtractedPage(page_number=i, text=page.extract_text() or "")
        for i, page in enumerate(reader.pages, start=1)
    ]


def _extract_docx(content: bytes) -> list[ExtractedPage]:
    document = docx.Document(BytesIO(content))
    text = "\n".join(paragraph.text for paragraph in document.paragraphs)
    return [ExtractedPage(page_number=None, text=text)]
