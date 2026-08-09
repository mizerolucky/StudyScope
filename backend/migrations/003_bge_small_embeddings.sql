-- Switching embedding models (all-mpnet-base-v2, 768-dim -> bge-small-en-v1.5,
-- 384-dim). Existing embeddings are from the old model/dimension and are no
-- longer valid, so they're cleared and affected documents are flagged for
-- re-upload rather than left showing a stale 'ready' state.

delete from chunks;

update documents
set status = 'failed',
    error = 'Embedding model changed (now BAAI/bge-small-en-v1.5, 384 dimensions). Please re-upload this document.'
where status = 'ready';

drop index if exists chunks_embedding_hnsw_idx;

alter table chunks alter column embedding type vector(384);

create index chunks_embedding_hnsw_idx
    on chunks using hnsw (embedding vector_cosine_ops);
