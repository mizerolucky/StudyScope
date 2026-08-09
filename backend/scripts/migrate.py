"""Run SQL migrations against DIRECT_URL (a direct, non-pooled connection).

Tracks applied migrations in a schema_migrations table so re-running this
script is safe — already-applied files are skipped rather than re-executed.

Usage: python -m scripts.migrate
"""

import asyncio
from pathlib import Path

import asyncpg

from app.config import settings

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"


async def main() -> None:
    conn = await asyncpg.connect(settings.direct_url)
    try:
        await conn.execute(
            """
            create table if not exists schema_migrations (
                filename text primary key,
                applied_at timestamptz not null default now()
            )
            """
        )
        applied = {
            row["filename"] for row in await conn.fetch("select filename from schema_migrations")
        }

        for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
            if path.name in applied:
                print(f"Skipping {path.name} (already applied)")
                continue
            print(f"Applying {path.name}...")
            sql = path.read_text()
            async with conn.transaction():
                await conn.execute(sql)
                await conn.execute(
                    "insert into schema_migrations (filename) values ($1)", path.name
                )
        print("Migrations complete.")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
