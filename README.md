# StudyScope

**Ask questions about your own notes and get answers grounded in the pages you uploaded — never invented.**

Upload a PDF or Word document, ask about any topic inside it, and StudyScope explains it using only that document. Every answer shows the passages and page numbers it came from. When your notes don't cover something, it says so instead of filling the gap from general knowledge.

<!-- TODO: replace with your own screenshots -->
<img width="1919" height="1022" alt="image" src="https://github.com/user-attachments/assets/38d528bf-91ee-48a4-b786-1fb3848ff4a0" />

---

## Why this exists

Most document Q&A tools will happily answer questions the document never addresses, because the underlying model already knows the answer. That's the failure mode that makes them useless for studying — you can't tell which parts came from your textbook and which the model made up.

StudyScope is built around the opposite guarantee. Retrieval quality was verified in isolation before any generation was added, and the grounding constraint is tested directly:

<img width="1919" height="1024" alt="image" src="https://github.com/user-attachments/assets/65b11d17-1552-4ee5-ba06-c93bbe590e62" />

*Asked "what is a pointer" against a C++ beginners' handbook that never covers pointers — five chunks of C++ material in context, and it still declines rather than answering from the model's own knowledge.*

---

## What it does

- **Upload** PDF or DOCX files (page-limited, with page-count validation before processing)
- **Ask** about any topic — answers stream in and cite the pages they came from
- **Summarise** a whole document via map-reduce over every chunk, not retrieval
- **Query across multiple documents** at once, with per-document retrieval so one source can't monopolise the results
- **Sign in** to keep documents; use it anonymously and everything is cleaned up when the session ends
- Light, dark, and system themes

---

## Architecture

```
                 ┌──────────────────────────────┐
   PDF / DOCX ──▶│  extract  →  chunk  →  embed │──▶  pgvector
                 └──────────────────────────────┘      (Supabase)
                                                            │
                                                            ▼
   question ──▶ embed query ──▶ cosine similarity ──▶ top-k chunks
                                                            │
                                                            ▼
                                          prompt (chunks only) ──▶ LLM ──▶ streamed answer
                                                                              + source pages
```

**Two different pipelines, deliberately.** Topic questions use retrieval. Summarisation does not — it map-reduces over every chunk, because retrieving five chunks out of a thousand and calling the result a summary would silently omit most of the document.

---

## Stack

| Layer | Choice |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind CSS |
| Backend | FastAPI (Python 3.11) |
| Database | Supabase Postgres |
| Vector search | pgvector, HNSW index, cosine distance |
| File storage | Supabase Storage (private bucket) |
| Auth | Supabase Auth, email + password, invite-only |
| Text extraction | pypdf, python-docx |
| Chunking | `RecursiveCharacterTextSplitter` |
| Embeddings | `BAAI/bge-small-en-v1.5`, 384 dimensions, run locally |
| Generation | Gemini (primary), Groq (automatic fallback), Ollama (optional local) |

---

## Design decisions

The parts worth explaining, and the reasoning behind them.

**Retrieval was verified before generation was added.**
The query endpoint initially returned raw chunks and nothing else. Only once the correct passages were reliably ranking first was the LLM layer added. Bad retrieval underneath a fluent model produces confident wrong answers that look fine — and no amount of prompt tuning fixes a problem that lives one layer down.

**Embeddings run locally; only generation is an API call.**
Embedding a document is thousands of short, repetitive operations — exactly the workload that burns through a rate-limited free tier for no benefit. `bge-small` runs on CPU in seconds and costs nothing. Generation, where quality actually matters, uses a hosted model.

**bge query prefix, passages unprefixed.**
BGE models expect an instruction prefix on the query side only. Adding it lifted top-hit similarity from ~0.41 to ~0.66 on the same corpus, with no re-indexing, because stored passages are embedded without it.

**The embedding model is pinned and the vector column is dimension-locked.**
Vectors from different models aren't comparable. Changing `EMBEDDING_MODEL` invalidates every stored embedding, so the app detects a mismatch and fails the document with an explicit message rather than silently returning nonsense results.

**Multi-document retrieval is per-document, then merged.**
Naive top-k across several sources lets whichever document has the densest prose on a topic take every slot. Instead, each selected document is queried independently and the results merged, so every source the user chose gets considered.

**Session-mode pooler, not a direct connection.**
Supabase direct connections resolve to IPv6 only. The session-mode pooler is IPv4-compatible and supports prepared statements, which the transaction pooler does not — so migrations use the session pooler and the running app uses the transaction pooler.

**Background processing reports progress and fails loudly.**
FastAPI background tasks swallow exceptions by default, which produces documents stuck in `processing` with nothing in the logs. Every stage logs, every failure writes to the document row, and embedding progress is persisted per batch so the UI can show real percentages rather than an estimate.

**Anonymous sessions are memory-only.**
The session identifier is never written to `localStorage`, so it cannot outlive the tab. Documents are cleaned up on tab close via `sendBeacon`, with an idle sweep as a backstop for sessions that end uncleanly.

---

## Running locally

### Prerequisites

- Python 3.11+
- Node.js 18+
- A Supabase project (free tier is sufficient)
- A Gemini API key, and optionally a Groq key for fallback

### Supabase setup

1. Create a project, then enable pgvector in the SQL editor:
   ```sql
   create extension if not exists vector;
   ```
2. Create a **private** Storage bucket named `documents`.
3. Under Authentication → Providers → Email, enable the provider and **disable public sign-up** (accounts are created manually).
4. Create a user under Authentication → Users with **Auto Confirm** enabled.

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env             # then fill in your values
python -m scripts.migrate
python -m uvicorn app.main:app --reload --port 8000
```

### Frontend

```bash
cd frontend
npm install
cp .env.example .env.local       # then fill in your values
npm run dev
```

Open http://localhost:5173.

### Configuration

All configuration is environment-based. See `backend/.env.example` and `frontend/.env.example` for the full list. Notable values:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Transaction pooler (port 6543) — used by the app |
| `DIRECT_URL` | Session pooler (port 5432) — used by migrations only |
| `EMBEDDING_MODEL` / `EMBEDDING_DIM` | Must match the vector column dimension |
| `CHUNK_SIZE` / `CHUNK_OVERLAP` | Chunking behaviour |
| `RETRIEVAL_TOP_K` | Chunks retrieved per query |
| `MAX_PAGES` | Page ceiling for uploads |
| `LLM_PROVIDER` | `gemini`, `groq`, or `ollama` |

---

## Known limitations

Stated plainly, because they're consequences of deliberate trade-offs rather than oversights.

- **Not deployed.** The embedding model requires roughly 1GB of RAM, which exceeds every free container tier currently available. Moving embeddings to a hosted API would fit, at the cost of re-indexing every document. Run it locally to try it.
- **Large documents are slow.** A 480-page book produces ~1,300 chunks and takes several minutes to process on CPU. `MAX_PAGES` exists to keep this bounded.
- **Summarisation cost scales with document size.** Map-reduce means one model call per chunk, so full summaries are capped by chunk count.
- **Tables lose structure.** PDF extraction flattens tables into linear text. Content survives; layout does not.
- **Scanned PDFs are rejected.** There's no OCR — documents with no text layer are detected and failed with an explanatory message rather than indexed as empty.
- **No self-service password reset.** Accounts are provisioned manually, and no transactional email service is configured.

---

## License

MIT — see [LICENSE](LICENSE).
