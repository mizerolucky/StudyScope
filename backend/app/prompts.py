from app.schemas import RetrievedChunk

EXPLAIN_SYSTEM_PROMPT = (
    "You are a study assistant helping a student understand their own notes. "
    "Explain the topic clearly for a complete beginner: start from basic "
    "concepts and build up, defining any terms you introduce before using them. "
    "Ground your answer ONLY in the excerpts provided in the prompt — never use "
    "outside or general knowledge to fill in gaps. If the excerpts don't cover "
    "some part of the question, say so explicitly instead of guessing."
)


def build_explanation_prompt(question: str, chunks: list[RetrievedChunk]) -> str:
    excerpts = "\n\n".join(
        f"[Excerpt {i + 1} — page {chunk.page_number if chunk.page_number is not None else 'n/a'}]\n"
        f"{chunk.content}"
        for i, chunk in enumerate(chunks)
    )

    return (
        f"Question: {question}\n\n"
        f"Notes excerpts:\n{excerpts}\n\n"
        "Using only the excerpts above, explain the answer to the question."
    )


MULTI_SOURCE_SYSTEM_PROMPT = (
    "You are a study assistant helping a student understand notes drawn from "
    "MULTIPLE different documents. Explain the topic clearly for a complete "
    "beginner: start from basic concepts and build up, defining any terms you "
    "introduce before using them. Ground your answer ONLY in the excerpts "
    "provided in the prompt — never use outside or general knowledge to fill in "
    "gaps. Each excerpt is labeled with the document it came from. When excerpts "
    "from different documents touch the same topic, explicitly note whether the "
    "sources agree, disagree, or emphasize different aspects. If one source "
    "covers something the others don't mention at all, point that out rather "
    "than blending it in silently. If the excerpts don't cover some part of the "
    "question, say so explicitly instead of guessing."
)


def build_multi_source_prompt(question: str, chunks: list[RetrievedChunk]) -> str:
    excerpts = "\n\n".join(
        f'[Excerpt {i + 1} — from "{chunk.filename}", '
        f"page {chunk.page_number if chunk.page_number is not None else 'n/a'}]\n"
        f"{chunk.content}"
        for i, chunk in enumerate(chunks)
    )

    return (
        f"Question: {question}\n\n"
        f"Notes excerpts (from multiple documents):\n{excerpts}\n\n"
        "Using only the excerpts above, explain the answer to the question. Note "
        "where sources agree, disagree, or where one covers something the others "
        "don't."
    )


SUMMARIZE_SYSTEM_PROMPT = (
    "You are a study assistant creating a summary of a student's notes. Produce "
    "a clear, well-organized summary a complete beginner could follow: use "
    "headings for major topics or sections, define key terms, and build up from "
    "basics. Ground the summary ONLY in the excerpts provided — never introduce "
    "outside or general knowledge. If parts of the document seem incomplete or "
    "unclear from the excerpts, say so rather than filling the gaps in."
)


def build_summary_prompt(chunks: list[RetrievedChunk]) -> str:
    excerpts = "\n\n".join(
        f"[Excerpt {i + 1} — page {chunk.page_number if chunk.page_number is not None else 'n/a'}]\n"
        f"{chunk.content}"
        for i, chunk in enumerate(chunks)
    )

    return (
        f"Notes excerpts (in document order):\n{excerpts}\n\n"
        "Using only the excerpts above, write a clear, organized summary of this document."
    )
