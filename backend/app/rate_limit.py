"""Backend-enforced daily rate limiting. Never trust a client-supplied
count — every check here re-derives the caller's usage from the database
inside the same transaction that increments it, so concurrent requests at
the boundary can't both slip through (see the `where ... < $limit` guard on
each UPDATE: if the row is already at its cap, the update simply doesn't
match any row, and RETURNING yields nothing).
"""

from datetime import date, datetime, timedelta, timezone
from uuid import UUID

import asyncpg
from fastapi import HTTPException

from app.auth import Actor
from app.config import settings
from app.db import get_pool

Kind = str  # "query" | "summary"


def _per_actor_limits(kind: Kind) -> tuple[int, int]:
    """Returns (signed_in_limit, anonymous_limit) for `kind`."""
    if kind == "query":
        return settings.max_queries_per_day_signed_in, settings.max_queries_per_day_anonymous
    return settings.max_summaries_per_day_signed_in, settings.max_summaries_per_day_anonymous


def _global_limit(kind: Kind) -> int:
    return settings.global_daily_query_limit if kind == "query" else settings.global_daily_summary_limit


def _today_utc() -> date:
    return datetime.now(timezone.utc).date()


def _next_reset() -> datetime:
    """Midnight UTC of the next day — when every daily counter resets."""
    tomorrow = _today_utc() + timedelta(days=1)
    return datetime(tomorrow.year, tomorrow.month, tomorrow.day, tzinfo=timezone.utc)


async def _increment_user(
    conn: asyncpg.Connection, user_id: UUID, day: date, kind: Kind, limit: int
) -> int | None:
    column = f"{kind}_count"  # kind is always our own "query"/"summary" literal, never request input
    row = await conn.fetchrow(
        f"""
        insert into usage (user_id, day, {column})
        values ($1, $2, 1)
        on conflict (user_id, day) where user_id is not null
        do update set {column} = usage.{column} + 1
        where usage.{column} < $3
        returning {column}
        """,
        user_id,
        day,
        limit,
    )
    return row[column] if row else None


async def _increment_ip(conn: asyncpg.Connection, ip: str, day: date, kind: Kind, limit: int) -> int | None:
    column = f"{kind}_count"
    row = await conn.fetchrow(
        f"""
        insert into usage (ip, day, {column})
        values ($1, $2, 1)
        on conflict (ip, day) where ip is not null
        do update set {column} = usage.{column} + 1
        where usage.{column} < $3
        returning {column}
        """,
        ip,
        day,
        limit,
    )
    return row[column] if row else None


async def _increment_global(conn: asyncpg.Connection, day: date, kind: Kind, limit: int) -> int | None:
    column = f"{kind}_count"
    row = await conn.fetchrow(
        f"""
        insert into global_usage (day, {column})
        values ($1, 1)
        on conflict (day)
        do update set {column} = global_usage.{column} + 1
        where global_usage.{column} < $2
        returning {column}
        """,
        day,
        limit,
    )
    return row[column] if row else None


def _limit_error(message: str) -> HTTPException:
    resets_at = _next_reset()
    seconds_until_reset = max(0, int((resets_at - datetime.now(timezone.utc)).total_seconds()))
    return HTTPException(
        status_code=429,
        detail={
            "message": f"{message} Resets at midnight UTC ({resets_at.isoformat()}).",
            "resets_at": resets_at.isoformat(),
        },
        headers={"Retry-After": str(seconds_until_reset)},
    )


async def enforce(actor: Actor, ip: str, kind: Kind) -> None:
    """Atomically checks and increments both the caller's per-actor daily
    quota and the global daily ceiling for `kind`. Raises HTTPException(429)
    if either is already exhausted; both increments happen in one
    transaction, so a global-limit rejection also rolls back the per-actor
    increment — a request that didn't go through never costs the caller any
    of their own quota."""
    signed_in_limit, anon_limit = _per_actor_limits(kind)
    day = _today_utc()
    pool = get_pool()

    async with pool.acquire() as conn, conn.transaction():
        if actor.user_id is not None:
            result = await _increment_user(conn, actor.user_id, day, kind, signed_in_limit)
            if result is None:
                raise _limit_error(f"You've reached your daily limit of {signed_in_limit} {kind} requests.")
        else:
            result = await _increment_ip(conn, ip, day, kind, anon_limit)
            if result is None:
                raise _limit_error(
                    f"You've reached the daily limit of {anon_limit} {kind} requests for anonymous "
                    "use. Sign in for a higher limit."
                )

        global_limit = _global_limit(kind)
        global_result = await _increment_global(conn, day, kind, global_limit)
        if global_result is None:
            raise _limit_error("StudyScope has hit its overall daily usage limit for everyone.")


async def get_usage(actor: Actor, ip: str) -> dict:
    """Read-only snapshot of today's usage for the frontend's quota display —
    does not increment anything."""
    day = _today_utc()
    pool = get_pool()

    if actor.user_id is not None:
        row = await pool.fetchrow(
            "select query_count, summary_count from usage where user_id = $1 and day = $2",
            actor.user_id,
            day,
        )
        query_limit, summary_limit = _per_actor_limits("query")[0], _per_actor_limits("summary")[0]
    else:
        row = await pool.fetchrow(
            "select query_count, summary_count from usage where ip = $1 and day = $2", ip, day
        )
        query_limit, summary_limit = _per_actor_limits("query")[1], _per_actor_limits("summary")[1]

    return {
        "query_limit": query_limit,
        "query_used": row["query_count"] if row else 0,
        "summary_limit": summary_limit,
        "summary_used": row["summary_count"] if row else 0,
        "resets_at": _next_reset(),
    }
