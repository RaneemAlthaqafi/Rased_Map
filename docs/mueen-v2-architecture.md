# Mu'een v2 (مُعين) — Architecture

Mu'een v2 is the on-prem, port-scoped QMO resource assistant for RASID. It
upgrades the deterministic v1 assistant into a hybrid tool-first +
LLM-augmented assistant while keeping every numeric answer traceable to QMO
evidence rows and every interaction port-scoped, read-only, and auditable.

The assistant remains specialized in QMO resource distribution. It is not a
general chatbot.

---

## Identity

- **Assistant name:** مُعين
- **Subtitle:** مساعد راصد الذكي لتوزيع الموارد
- **Surface:** Resource Status area on the RASID dashboard, scoped to the
  currently selected port.

## Core principles

1. **Tool-first for numbers.** Every numeric answer is produced by a
   deterministic QMO tool against `out_lanes.csv`. The LLM is never allowed
   to compute, infer, or recall numbers.
2. **Port-scoped by design.** Every request requires
   `selected_port_code`. Every tool filters by that code. Cross-port queries
   are refused with localized copy.
3. **Read-only.** No QMO data, files, or production state is mutated by the
   assistant.
4. **Arabic-first.** Saudi business Arabic by default; English only when the
   user asks in English.
5. **LLM as a language layer.** The LLM rewrites the deterministic draft,
   nothing more. Its output is post-validated and discarded on the slightest
   sign of hallucination.
6. **Graceful degradation.** If the local LLM is unreachable, the dashboard
   keeps working and the deterministic answer ships as-is.
7. **Governance-aligned (SDAIA).** On-prem only, RBAC, sensitive-data
   redaction, auditability, decision-support framing, explainability via
   evidence rows.

---

## Pipeline (7 steps)

```
                            ┌──────────────────────────────────┐
selected_port_code, date,   │  1. Validate request             │
message, language, history ►│     port present, date well-formed│
                            └──────────────────────────────────┘
                                          │
                                          ▼
                            ┌──────────────────────────────────┐
                            │  2. Classify intent (deterministic)│
                            │     LLM never bypasses scope here │
                            └──────────────────────────────────┘
                                          │
                                          ▼
                            ┌──────────────────────────────────┐
                            │  3. Run QMO tool (port-scoped)    │
                            │     12 named tools in qmo_tools.py│
                            └──────────────────────────────────┘
                                          │
                                          ▼
                            ┌──────────────────────────────────┐
                            │  4. Compose prompt: system +      │
                            │     selected-port context +       │
                            │     tool result + short history   │
                            └──────────────────────────────────┘
                                          │
                                          ▼
                            ┌──────────────────────────────────┐
                            │  5. Generate via local LLM (vLLM) │
                            │     primary: Qwen3-32B; fallback: │
                            │     Qwen3-14B                     │
                            └──────────────────────────────────┘
                                          │
                                          ▼
                            ┌──────────────────────────────────┐
                            │  6. Post-validate                 │
                            │     - every number ∈ tool evidence│
                            │     - no other port mentioned     │
                            │     - stays in QMO scope          │
                            │     fail ⇒ keep deterministic draft│
                            └──────────────────────────────────┘
                                          │
                                          ▼
                            ┌──────────────────────────────────┐
                            │  7. Audit (redacted)              │
                            │     intent, tool, evidence count, │
                            │     model, revision, fallback,    │
                            │     latency, post_validation      │
                            └──────────────────────────────────┘
```

If any step fails, the pipeline keeps the deterministic draft and ships that.
The dashboard never breaks because the LLM is down or slow.

---

## Module layout

| File | Purpose |
| --- | --- |
| [backend/app/services/qmo_store.py](../backend/app/services/qmo_store.py) | Reads `out_lanes.csv`, builds the shift-level Resource Status table, applies the spec's column mapping (`Number of Lanes`, `employees_assigned`), and grays out not-applicable procedures (Passport / Insurance). |
| [backend/app/services/qmo_tools.py](../backend/app/services/qmo_tools.py) | The 12 deterministic Mu'een tools. Every tool returns the canonical envelope `{answer_data, evidence_rows, missing_data_reason, source, selected_port_code, date}`. |
| [backend/app/services/qmo_llm_client.py](../backend/app/services/qmo_llm_client.py) | OpenAI-compatible client for the on-prem vLLM endpoint. Pins the HF revision, falls back from `Qwen3-32B` to `Qwen3-14B` on one failure, never raises into the caller. |
| [backend/app/services/qmo_rag.py](../backend/app/services/qmo_rag.py) | RAG scaffolding (disabled by default). Documents the contract a future approved-context retriever will satisfy. |
| [backend/app/services/qmo_assistant.py](../backend/app/services/qmo_assistant.py) | Orchestrates the 7-step pipeline. Owns intent classification, deterministic answer composition, LLM enhancement, post-validation, and audit. |

## The 12 deterministic tools

Each tool returns the same envelope shape:

```json
{
  "answer_data":         { "...": "tool-specific" },
  "evidence_rows":       [ { "port_code": 31, "...": "..." } ],
  "missing_data_reason": "no_qmo_data_for_date" | null,
  "source":              "qmo_resource_tools",
  "selected_port_code":  31,
  "date":                "2026-05-13"
}
```

| Tool | Inputs | What it answers |
| --- | --- | --- |
| `get_resource_summary` | port, date | Overall risk + lane/employee totals for the selected port/date. |
| `get_resource_gaps` | port, date | Total extra lanes + employees needed across the port. |
| `get_lane_gaps` | port, date | Rows that need extra lanes, with `extra_lanes` per row. |
| `get_employee_gaps` | port, date | Rows that need extra employees, with `extra_employees` per row. |
| `get_shift_breakdown` | port, date | Per-shift counts of critical/attention rows and gap totals. |
| `get_shift_stability` | port, date, shift_id | Whether a specific shift is stable for the selected port. |
| `get_critical_reason` | port, date | Why the port is Critical, with the critical rows as evidence. |
| `get_attention_rows` | port, date | Rows currently flagged as attention. |
| `get_stable_rows` | port, date | Rows currently flagged as stable. |
| `get_priority_rows` | port, date | Top operational priorities for the selected port. |
| `get_procedure_status` | port, date, procedure | Status for a specific procedure (refused with no numbers for Passport / Insurance). |
| `get_direction_status` | port, date, direction | Status for a specific direction (arrival/departure). |

### Evidence row schema

```
port_name, port_code, date, direction, procedure, lane_type, shift,
current_lanes, recommended_lanes, extra_lanes_needed,
current_employees, recommended_employees, extra_employees_needed,
status, attention_flag, source_file
```

---

## LLM runtime

- **Primary runtime:** vLLM (OpenAI-compatible) on the RTX 4090 host.
- **Primary model:** `Qwen/Qwen3-32B` — pin the HF snapshot revision via
  `QMO_LLM_MODEL_REVISION` before deployment. Floating "latest" is forbidden.
- **Fallback model:** `Qwen/Qwen3-14B` — used only if Qwen3-32B latency,
  VRAM, or stability is not acceptable.
- **Arabic baseline comparison:** ALLaM, Jais. Evaluate Arabic quality,
  operational tone, and instruction-following before promotion.
- **Embeddings:** `qwen3-embedding` primary, `bge-m3` fallback (RAG only).
- **Reranking:** `qwen3-reranker` primary, `bge-reranker-v2-m3` fallback.
- **Vector store:** pgvector or qdrant.
- **Ollama:** developer-machine POC fallback only. Not a staging path.

### Recommended vLLM command

```
python -m vllm.entrypoints.openai.api_server \
  --model Qwen/Qwen3-32B \
  --served-model-name Qwen/Qwen3-32B \
  --host 0.0.0.0 \
  --port 8000 \
  --trust-remote-code \
  --gpu-memory-utilization 0.90
```

If Qwen3-32B does not fit or is too slow:

```
... --model Qwen/Qwen3-14B --served-model-name Qwen/Qwen3-14B ...
```

### OpenAI-compatible endpoint

```
POST http://<on-prem-llm-host>:8000/v1/chat/completions
```

## Backend env vars

| Variable | Purpose | Default |
| --- | --- | --- |
| `QMO_ASSISTANT_ENABLED` | Master switch for the assistant. | `true` |
| `QMO_LLM_ENABLED` | Turn the LLM language layer on. | `false` |
| `QMO_LLM_PROVIDER` | `vllm` (staging) or `ollama` (dev POC). | `vllm` |
| `QMO_LLM_BASE_URL` | OpenAI-compatible base URL on the on-prem host. | `http://<on-prem-llm-host>:8000/v1` |
| `QMO_LLM_MODEL` | Primary model id. | `Qwen/Qwen3-32B` |
| `QMO_LLM_MODEL_REVISION` | **Pinned HF snapshot SHA.** Required before deployment. | `""` |
| `QMO_LLM_FALLBACK_MODEL` | Fallback model id. | `Qwen/Qwen3-14B` |
| `QMO_LLM_API_KEY` | Bearer token if the local endpoint requires one. | `""` |
| `QMO_LLM_TIMEOUT_SECONDS` | Per-call timeout. | `20` |
| `QMO_LLM_MAX_TOKENS` | Per-call max output tokens. | `700` |
| `QMO_LLM_TEMPERATURE` | Sampling temperature. | `0.2` |
| `QMO_RAG_ENABLED` | Approved-context RAG layer. **Never used for numbers.** | `false` |
| `QMO_VECTOR_STORE` | `pgvector` or `qdrant`. | `qdrant` |
| `QMO_EMBEDDING_MODEL` | Embedding model id. | `qwen3-embedding` |
| `QMO_RERANKER_MODEL` | Reranker id. | `qwen3-reranker` |

---

## Post-validation guarantees

After every LLM rewrite the pipeline checks:

1. **No invented numbers.** Every numeric token in the rewrite must already
   appear in the deterministic draft, the recommendation, an evidence row,
   the selected port code, or the date. Anything else → reject.
2. **No cross-port mention.** The rewrite is normalized and scanned against
   the alias list of every other port. Any match → reject.
3. **Non-empty.** Trivial output → reject.

On reject, the deterministic draft is shipped instead. The `_audit` line
records `post_validation=failed:<reason>` so reviewers can spot drift over
time.

## Refusal copy

- No selected port:
  `اختر منفذا من الخريطة أو الجدول أولاً عشان أقدر أجاوب من بيانات QMO.`
- Another port mentioned:
  `أنا حاليا مرتبط بمنفذ [selected port]. اختر المنفذ الآخر عشان أجاوب عليه.`
- Not-applicable procedure (Passport / Insurance):
  `هذا الإجراء ظاهر كغير مطبق في جدول الموارد، لذلك لا أعرض له احتياج مسارات أو موظفين.`
- LLM unavailable (dashboard still works, deterministic answer ships):
  `مُعين غير متاح مؤقتا. لوحة راصد ستستمر بالعمل، وحاول مرة أخرى لاحقا.`

## Governance

- On-prem only. No external API calls for QMO data.
- RBAC enforced at the API edge.
- Sensitive data redaction in the audit log (no raw user text, no row
  payloads, no employee names).
- Auditability: every turn writes a structured `qmo_assistant_answer` line.
- Human-in-the-loop framing: recommendations always say "review with
  supervisor before any operational decision".
- Explainability: evidence rows accompany every numeric answer.
- Refusal of unsafe, unrelated, or unauthorized requests is built into the
  intent classifier.
