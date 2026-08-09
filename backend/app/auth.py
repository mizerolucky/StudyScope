"""Server-side verification of Supabase-issued JWTs, plus the actor model
used to scope every document to either a signed-in user or an anonymous
session.

user_id always comes from the verified token's `sub` claim — never from a
request body or header — so no request can ever read or act on another
user's documents by simply supplying a different id.
"""

import asyncio
import logging
from dataclasses import dataclass
from uuid import UUID

import jwt
from fastapi import Header, HTTPException, Request
from jwt import PyJWKClient

from app.config import settings

logger = logging.getLogger(__name__)

_JWKS_URL = f"{settings.supabase_url}/auth/v1/.well-known/jwks.json"
_ISSUER = f"{settings.supabase_url}/auth/v1"
# Fetches and caches Supabase's signing keys in-process, keyed by `kid`; only
# hits the network again if it sees a key id it doesn't already have.
_jwk_client = PyJWKClient(_JWKS_URL)


@dataclass(frozen=True)
class Actor:
    """Exactly one of these is set: a signed-in caller is identified by
    user_id, an anonymous caller by the client-generated session_id. Every
    `documents` row has exactly one of the two columns set to match (enforced
    by a CHECK constraint), so scoping a query to whichever field is set on
    the Actor scopes it to exactly this caller's documents."""

    user_id: UUID | None
    session_id: str | None


def _verify(token: str) -> UUID:
    signing_key = _jwk_client.get_signing_key_from_jwt(token)
    payload = jwt.decode(
        token,
        signing_key.key,
        algorithms=["ES256", "RS256"],
        audience="authenticated",
        issuer=_ISSUER,
    )
    return UUID(payload["sub"])


async def get_actor(
    authorization: str | None = Header(default=None),
    x_session_id: str | None = Header(default=None, alias="X-Session-Id"),
) -> Actor:
    if authorization:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not token:
            raise HTTPException(status_code=401, detail="Invalid Authorization header")
        try:
            # Off the event loop: a cache-miss makes a blocking network call
            # to fetch Supabase's JWKS document before it can verify.
            user_id = await asyncio.to_thread(_verify, token)
        except jwt.PyJWTError:
            logger.info("Rejected an invalid or expired access token")
            raise HTTPException(status_code=401, detail="Invalid or expired token") from None
        return Actor(user_id=user_id, session_id=None)

    if x_session_id:
        return Actor(user_id=None, session_id=x_session_id)

    raise HTTPException(status_code=401, detail="Missing Authorization or X-Session-Id header")


def get_client_ip(request: Request) -> str:
    """Best-effort real client IP, used only for anonymous rate limiting
    (never for document ownership — that stays session_id, see Actor).

    Prefers the first hop in X-Forwarded-For, which is what a reverse proxy
    in front of this app (Render, Railway, nginx, etc.) sets to the true
    client address — request.client.host alone would just be the proxy's
    own address in that setup. Caveat: if this app is ever deployed WITHOUT
    a trusted proxy sanitizing that header, a client could forge it to dodge
    the anonymous rate limit; revisit this if the deployment topology
    changes.
    """
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
