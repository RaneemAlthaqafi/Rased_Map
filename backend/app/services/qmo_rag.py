"""RAG scaffolding for Mu'een v2.

Disabled by default. This module documents the contract a future RAG layer
will satisfy and provides a safe no-op so the assistant pipeline can call it
unconditionally.

Hard rules (enforced by the pipeline, not this module):

* RAG MUST NOT be used for numeric QMO answers. Numbers come from
  :mod:`app.services.qmo_tools` exclusively.
* RAG is only for approved policy / definitions / context material.
* Retrieved snippets are filtered by ``selected_port_code`` whenever the
  snippet has port scope, and rejected outright if they carry another port's
  scope.

The intended production wiring (when ``QMO_RAG_ENABLED=true``):

* Embeddings via ``QMO_EMBEDDING_MODEL`` (primary: ``qwen3-embedding``,
  fallback: ``bge-m3``)
* Reranking via ``QMO_RERANKER_MODEL`` (primary: ``qwen3-reranker``,
  fallback: ``bge-reranker-v2-m3``)
* Storage in ``QMO_VECTOR_STORE`` (pgvector or qdrant)
* Only documents approved by the governance reviewer are indexed.

Until that lands, ``retrieve_context`` returns an empty list.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass

from ..config import (
    QMO_EMBEDDING_MODEL,
    QMO_RAG_ENABLED,
    QMO_RERANKER_MODEL,
    QMO_VECTOR_STORE,
)

_LOG = logging.getLogger("rased.qmo_rag")


@dataclass(frozen=True)
class RetrievedSnippet:
    """A single approved context snippet returned to the pipeline."""

    text: str
    source: str
    score: float
    port_code: int | None = None


def is_enabled() -> bool:
    return bool(QMO_RAG_ENABLED)


def runtime_summary() -> dict[str, object]:
    return {
        "enabled": is_enabled(),
        "vector_store": QMO_VECTOR_STORE,
        "embedding_model": QMO_EMBEDDING_MODEL,
        "reranker_model": QMO_RERANKER_MODEL,
    }


def retrieve_context(
    *,
    selected_port_code: int,
    question: str,
    limit: int = 4,
) -> list[RetrievedSnippet]:
    """Return approved policy/definition snippets relevant to the question.

    The default implementation returns an empty list. When RAG is enabled in
    a future iteration, the implementation MUST:

    * filter by ``selected_port_code`` when the snippet carries port scope,
    * never return snippets that carry a different port's scope,
    * never return snippets that contain raw resource numbers (those belong
      in the QMO tool layer), and
    * cap text length so the LLM prompt stays within budget.
    """
    if not is_enabled():
        return []

    # When implemented: embed ``question`` with QMO_EMBEDDING_MODEL, search
    # QMO_VECTOR_STORE filtered by allowed scope, rerank with
    # QMO_RERANKER_MODEL, and return the top ``limit`` snippets that pass the
    # governance whitelist.
    _LOG.debug(
        "qmo_rag_retrieve_noop port=%s question_len=%s limit=%s",
        selected_port_code,
        len(question or ""),
        limit,
    )
    return []
