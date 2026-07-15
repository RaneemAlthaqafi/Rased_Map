"""On-prem LLM client for Mu'een v2.

Talks to an OpenAI-compatible Chat Completions endpoint (vLLM in staging /
production, Ollama only as a developer-machine POC fallback). The client never
produces numbers itself — its single job is to call the configured model with
the deterministic tool result already in the prompt, and return raw text.

Design constraints:

* Stateless. Memory of past turns lives in the caller.
* Pin the Hugging Face revision in the request payload when configured, so the
  pinned snapshot is part of the audit log even though OpenAI-compatible
  servers ignore the extra field at runtime.
* Try the primary model first; on hard failure (HTTP error, timeout, empty
  body), try the configured fallback model exactly once. Never blow up the
  caller — return ``None`` so the deterministic answer can ship instead.
* No retries beyond the single fallback. Latency budget is part of staging UX.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Mapping, Sequence

import httpx

from ..config import (
    QMO_LLM_API_KEY,
    QMO_LLM_BASE_URL,
    QMO_LLM_ENABLED,
    QMO_LLM_FALLBACK_MODEL,
    QMO_LLM_MAX_TOKENS,
    QMO_LLM_MODEL,
    QMO_LLM_MODEL_REVISION,
    QMO_LLM_PROVIDER,
    QMO_LLM_TEMPERATURE,
    QMO_LLM_TIMEOUT_SECONDS,
)

_LOG = logging.getLogger("rased.qmo_llm_client")


@dataclass(frozen=True)
class LlmResult:
    """Result of an LLM call.

    ``text`` is ``None`` when no model produced a non-empty response. Callers
    must fall back to the deterministic draft in that case.
    """

    text: str | None
    model_used: str | None
    revision: str | None
    fallback_used: bool
    error: str | None = None
    latency_ms: int | None = None


@dataclass(frozen=True)
class ChatMessage:
    role: str
    content: str

    def as_dict(self) -> dict[str, str]:
        return {"role": self.role, "content": self.content}


@dataclass(frozen=True)
class LlmRuntime:
    """Snapshot of the configured runtime for the audit log."""

    enabled: bool
    provider: str
    base_url: str
    model: str
    revision: str
    fallback_model: str
    timeout_seconds: float
    max_tokens: int
    temperature: float

    @property
    def configured(self) -> bool:
        if not self.enabled:
            return False
        base = (self.base_url or "").strip()
        if not base or "<" in base or "on-prem-llm-host" in base:
            return False
        return bool(self.model.strip())


def runtime() -> LlmRuntime:
    return LlmRuntime(
        enabled=QMO_LLM_ENABLED,
        provider=QMO_LLM_PROVIDER,
        base_url=QMO_LLM_BASE_URL,
        model=QMO_LLM_MODEL,
        revision=QMO_LLM_MODEL_REVISION,
        fallback_model=QMO_LLM_FALLBACK_MODEL,
        timeout_seconds=QMO_LLM_TIMEOUT_SECONDS,
        max_tokens=QMO_LLM_MAX_TOKENS,
        temperature=QMO_LLM_TEMPERATURE,
    )


def is_configured() -> bool:
    return runtime().configured


def chat(
    messages: Sequence[Mapping[str, str]] | Sequence[ChatMessage],
    *,
    rt: LlmRuntime | None = None,
    http_client: httpx.Client | None = None,
) -> LlmResult:
    """Call the configured LLM. Always returns; never raises into the caller."""
    rt = rt or runtime()
    if not rt.configured:
        return LlmResult(text=None, model_used=None, revision=None, fallback_used=False, error="not_configured")

    payload_messages = _normalize_messages(messages)

    primary = _try_model(
        model=rt.model,
        payload_messages=payload_messages,
        rt=rt,
        http_client=http_client,
    )
    if primary.text:
        return primary

    if rt.fallback_model and rt.fallback_model.strip() and rt.fallback_model != rt.model:
        fallback = _try_model(
            model=rt.fallback_model,
            payload_messages=payload_messages,
            rt=rt,
            http_client=http_client,
            mark_fallback=True,
        )
        if fallback.text:
            return fallback
        # Surface the more recent error, but report that we tried fallback.
        return LlmResult(
            text=None,
            model_used=None,
            revision=rt.revision or None,
            fallback_used=True,
            error=fallback.error or primary.error,
            latency_ms=fallback.latency_ms,
        )

    return primary


def _normalize_messages(
    messages: Sequence[Mapping[str, str]] | Sequence[ChatMessage],
) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for msg in messages:
        if isinstance(msg, ChatMessage):
            out.append(msg.as_dict())
            continue
        role = str(msg.get("role") or "").strip() or "user"
        content = str(msg.get("content") or "").strip()
        if not content:
            continue
        out.append({"role": role, "content": content})
    return out


def _try_model(
    *,
    model: str,
    payload_messages: list[dict[str, str]],
    rt: LlmRuntime,
    http_client: httpx.Client | None,
    mark_fallback: bool = False,
) -> LlmResult:
    url = f"{rt.base_url.rstrip('/')}/chat/completions"
    payload: dict[str, object] = {
        "model": model,
        "messages": payload_messages,
        "temperature": rt.temperature,
        "max_tokens": rt.max_tokens,
    }
    # Embed the pinned revision as request metadata so it is captured in audit
    # logs and any server-side proxies that respect ``metadata``. vLLM ignores
    # unknown fields, so this stays compatible.
    if rt.revision:
        payload["metadata"] = {"hf_revision": rt.revision}

    headers = {"Content-Type": "application/json"}
    if QMO_LLM_API_KEY:
        headers["Authorization"] = f"Bearer {QMO_LLM_API_KEY}"

    started = _now_ms()
    try:
        if http_client is not None:
            response = http_client.post(url, json=payload, headers=headers, timeout=rt.timeout_seconds)
        else:
            with httpx.Client(timeout=rt.timeout_seconds) as client:
                response = client.post(url, json=payload, headers=headers)
        response.raise_for_status()
        data = response.json()
    except Exception as exc:  # pragma: no cover - depends on on-prem runtime
        _LOG.warning(
            "qmo_llm_call_failed provider=%s model=%s fallback=%s error=%s",
            rt.provider,
            model,
            mark_fallback,
            exc,
        )
        return LlmResult(
            text=None,
            model_used=model,
            revision=rt.revision or None,
            fallback_used=mark_fallback,
            error=str(exc)[:200],
            latency_ms=_elapsed_ms(started),
        )

    text = _extract_text(data)
    latency = _elapsed_ms(started)
    if not text:
        return LlmResult(
            text=None,
            model_used=model,
            revision=rt.revision or None,
            fallback_used=mark_fallback,
            error="empty_response",
            latency_ms=latency,
        )

    return LlmResult(
        text=text,
        model_used=model,
        revision=rt.revision or None,
        fallback_used=mark_fallback,
        latency_ms=latency,
    )


def _extract_text(data: object) -> str | None:
    if not isinstance(data, dict):
        return None
    choices = data.get("choices") or []
    if not isinstance(choices, list) or not choices:
        return None
    first = choices[0]
    if not isinstance(first, dict):
        return None
    message = first.get("message") or {}
    if not isinstance(message, dict):
        return None
    content = message.get("content")
    if isinstance(content, str) and content.strip():
        return content.strip()
    return None


def _now_ms() -> int:
    import time

    return int(time.monotonic() * 1000)


def _elapsed_ms(started_ms: int) -> int:
    return max(0, _now_ms() - started_ms)
