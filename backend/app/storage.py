import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import httpx

from app.config import settings


def _headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {settings.supabase_secret_key}",
        "apikey": settings.supabase_secret_key,
    }


async def ensure_bucket_exists() -> None:
    async with httpx.AsyncClient(base_url=settings.supabase_url, timeout=10) as client:
        resp = await client.get(f"/storage/v1/bucket/{settings.supabase_bucket}", headers=_headers())
        if resp.status_code == 200:
            return
        resp = await client.post(
            "/storage/v1/bucket",
            headers=_headers(),
            json={"name": settings.supabase_bucket, "public": False},
        )
        if resp.status_code not in (200, 201) and "already exists" not in resp.text:
            resp.raise_for_status()


async def _iter_file(path: Path, chunk_size: int = 1024 * 1024) -> AsyncIterator[bytes]:
    """Read a local file in chunks off the event loop, so large uploads to
    Supabase Storage never require holding the whole file in memory."""

    def _read(f) -> bytes:
        return f.read(chunk_size)

    with open(path, "rb") as f:
        while chunk := await asyncio.to_thread(_read, f):
            yield chunk


async def upload_file(storage_path: str, local_path: Path, content_type: str) -> None:
    """Stream a file already on disk up to Supabase Storage."""
    async with httpx.AsyncClient(base_url=settings.supabase_url, timeout=120) as client:
        resp = await client.post(
            f"/storage/v1/object/{settings.supabase_bucket}/{storage_path}",
            headers={**_headers(), "Content-Type": content_type},
            content=_iter_file(local_path),
        )
        resp.raise_for_status()


async def delete_file(storage_path: str) -> None:
    async with httpx.AsyncClient(base_url=settings.supabase_url, timeout=30) as client:
        resp = await client.request(
            "DELETE",
            f"/storage/v1/object/{settings.supabase_bucket}",
            headers=_headers(),
            json={"prefixes": [storage_path]},
        )
        resp.raise_for_status()


async def download_file(path: str) -> bytes:
    async with httpx.AsyncClient(base_url=settings.supabase_url, timeout=60) as client:
        resp = await client.get(
            f"/storage/v1/object/{settings.supabase_bucket}/{path}",
            headers=_headers(),
        )
        resp.raise_for_status()
        return resp.content
