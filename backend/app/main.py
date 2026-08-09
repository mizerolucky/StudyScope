import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.anonymous_sweep import run_anonymous_sweep
from app.config import settings
from app.db import connect, disconnect
from app.embed import load_model
from app.routes.documents import router as documents_router
from app.routes.limits import router as limits_router
from app.routes.query import router as query_router
from app.routes.session import router as session_router
from app.routes.summarize import router as summarize_router
from app.routes.usage import router as usage_router
from app.storage import ensure_bucket_exists
from app.watchdog import run_watchdog

logging.basicConfig(level=logging.INFO, format="%(levelname)s:%(name)s:%(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    await connect()
    await ensure_bucket_exists()
    # Load once at startup and reuse for every request; instantiating a
    # SentenceTransformer per request would reload the model's weights every time.
    await asyncio.to_thread(load_model)
    watchdog_task = asyncio.create_task(run_watchdog())
    sweep_task = asyncio.create_task(run_anonymous_sweep())
    yield
    watchdog_task.cancel()
    sweep_task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await watchdog_task
    with contextlib.suppress(asyncio.CancelledError):
        await sweep_task
    await disconnect()


app = FastAPI(title="StudyScope API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(documents_router)
app.include_router(query_router)
app.include_router(summarize_router)
app.include_router(limits_router)
app.include_router(session_router)
app.include_router(usage_router)
