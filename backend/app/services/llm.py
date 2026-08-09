import json
import logging
from collections.abc import AsyncIterator

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
FALLBACK_PROVIDER = "groq"


class _ProviderError(Exception):
    def __init__(self, status_code: int, body: str):
        self.status_code = status_code
        self.body = body
        super().__init__(f"provider request failed with status {status_code}")


async def generate(prompt: str, system: str | None = None) -> AsyncIterator[str]:
    """Stream a completion from the configured LLM provider.

    If the primary provider's initial response is a 429 or 5xx, transparently
    retries the whole request against the groq fallback and logs the failover.
    No provider names or errors are ever surfaced to callers of this function.
    """
    primary = settings.llm_provider

    try:
        async for chunk in _stream(primary, prompt, system):
            yield chunk
        return
    except _ProviderError as exc:
        if primary == FALLBACK_PROVIDER or exc.status_code not in RETRYABLE_STATUS_CODES:
            raise RuntimeError("The language model is temporarily unavailable.") from exc
        logger.warning(
            "Primary LLM provider failed with status %s; falling back to %s",
            exc.status_code,
            FALLBACK_PROVIDER,
        )

    try:
        async for chunk in _stream(FALLBACK_PROVIDER, prompt, system):
            yield chunk
    except _ProviderError as exc:
        raise RuntimeError("The language model is temporarily unavailable.") from exc


def _stream(provider: str, prompt: str, system: str | None) -> AsyncIterator[str]:
    if provider == "gemini":
        return _stream_gemini(prompt, system)
    if provider == "groq":
        return _stream_groq(prompt, system)
    raise RuntimeError(f"Unknown LLM provider: {provider}")


async def _stream_gemini(prompt: str, system: str | None) -> AsyncIterator[str]:
    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.gemini_model}:streamGenerateContent"
    )
    body: dict = {"contents": [{"role": "user", "parts": [{"text": prompt}]}]}
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}

    async with httpx.AsyncClient(timeout=60) as client, client.stream(
        "POST",
        url,
        params={"alt": "sse", "key": settings.gemini_api_key},
        json=body,
    ) as response:
        if response.status_code >= 400:
            error_body = (await response.aread()).decode(errors="replace")
            raise _ProviderError(response.status_code, error_body)

        async for line in response.aiter_lines():
            if not line.startswith("data:"):
                continue
            payload = line[len("data:") :].strip()
            if not payload:
                continue
            event = json.loads(payload)
            for candidate in event.get("candidates", []):
                for part in candidate.get("content", {}).get("parts", []):
                    text = part.get("text")
                    if text:
                        yield text


async def _stream_groq(prompt: str, system: str | None) -> AsyncIterator[str]:
    messages = []
    if system:
        messages.append({"role": "system", "content": system})
    messages.append({"role": "user", "content": prompt})

    async with httpx.AsyncClient(timeout=60) as client, client.stream(
        "POST",
        "https://api.groq.com/openai/v1/chat/completions",
        headers={"Authorization": f"Bearer {settings.groq_api_key}"},
        json={"model": settings.groq_model, "messages": messages, "stream": True},
    ) as response:
        if response.status_code >= 400:
            error_body = (await response.aread()).decode(errors="replace")
            raise _ProviderError(response.status_code, error_body)

        async for line in response.aiter_lines():
            if not line.startswith("data:"):
                continue
            payload = line[len("data:") :].strip()
            if not payload or payload == "[DONE]":
                continue
            event = json.loads(payload)
            for choice in event.get("choices", []):
                text = choice.get("delta", {}).get("content")
                if text:
                    yield text
