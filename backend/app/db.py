from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import asyncpg
from pgvector.asyncpg import register_vector

from app.config import settings

pool: asyncpg.Pool | None = None


def _strip_pgbouncer_param(dsn: str) -> str:
    """Supabase's pooled connection string includes ?pgbouncer=true as a hint for
    other clients; asyncpg doesn't recognize it as a DSN parameter, so drop it."""
    parts = urlsplit(dsn)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k.lower() != "pgbouncer"]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


async def connect() -> None:
    global pool
    dsn = _strip_pgbouncer_param(settings.database_url)
    # statement_cache_size=0: required when connecting through PgBouncer in
    # transaction pooling mode, which doesn't support prepared statements.
    pool = await asyncpg.create_pool(
        dsn, min_size=1, max_size=10, statement_cache_size=0, init=register_vector
    )


async def disconnect() -> None:
    global pool
    if pool is not None:
        await pool.close()
        pool = None


def get_pool() -> asyncpg.Pool:
    if pool is None:
        raise RuntimeError("Database pool is not initialized")
    return pool
