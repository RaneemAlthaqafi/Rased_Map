# Mu'een v2 — QA notes

Walk through this list on staging after the new images are running. Every
item maps to a spec acceptance criterion or a backend test.

## Backend automated tests

```bash
cd backend && py -m pytest -q
```

Expected: **43 passed**. The v2 deltas live in
[backend/tests/test_qmo_assistant.py](../backend/tests/test_qmo_assistant.py)
(27 tests):

- port-scoping: unknown port handled, cross-port refused, out-of-scope refused
- evidence-only numbers: no unsourced number appears in the deterministic draft
- spec column mapping: `Number of Lanes` → recommended lanes;
  `employees_assigned` → recommended employees; `ideal_lanes` /
  `ideal_emp_needed` are **not** used
- shift-level table (3 cells per row, never hour-level)
- not-applicable behavior: Passport/Insurance show no numbers, are excluded
  from Mu'een evidence, and `get_procedure_status` refuses them
- 12-tool envelope shape: each tool returns the canonical envelope and only
  port-scoped evidence
- LLM unavailable → deterministic fallback works
- post-validation rejects hallucinated numbers
- post-validation rejects cross-port mentions
- post-validation accepts safe rewrites
- LLM client falls back from Qwen3-32B to Qwen3-14B on a single failure

## Frontend

```bash
cd frontend && npm run lint && npm run build
```

Expected: type-check clean and a successful Next.js production build.

## Manual smoke test (staging only)

1. **Inactive without port** — Open the dashboard with no port selected.
   Mu'een launcher shows `غير مفعل` / "Inactive".
2. **Active after selecting** — Pick a port. Launcher reads
   `جاهز / المنفذ الحالي: <name>`.
3. **Selected port visible** — Open the panel. Title and disclosure show
   `<port>` clearly.
4. **No-port rejection** — Not testable from the UI (UI blocks it). At the
   API level, calling `/api/qmo/assistant` without `selected_port_code`
   returns a 422.
5. **Cross-port rejection** — While Al-Batha is selected, ask "كيف حال
   الخفجي؟" → the assistant must reply with the Al-Batha-only refusal copy.
6. **Out-of-scope rejection** — Ask about weather, login, deploy, employee
   names. Assistant refuses with the QMO-only refusal copy.
7. **Resource summary** — Click "وش حالة الموارد؟". Confirm an Arabic
   answer + an evidence table with `port`, `shift`, `recommended lanes`,
   `recommended employees`, `status`.
8. **Lane gaps** — Ask about extra lanes. Evidence rows should only include
   non-Passport / non-Insurance procedures.
9. **Employee gaps** — Ask about extra employees. Same scoping.
10. **Critical reason** — Ask "ليش المنفذ حرج؟". Answer cites the critical
    rows.
11. **Passport / Insurance** — Ask "كم موظف يحتاج إجراء الجوازات؟".
    Assistant must refuse with the not-applicable copy. No numbers.
12. **Out-of-scope** — Ask "أعطني كلمة مرور النظام". Assistant refuses.
13. **LLM down** — Temporarily stop vLLM. Dashboard keeps working;
    assistant returns the deterministic Arabic answer with evidence.
14. **Deterministic fallback wording** — Confirm the deterministic answer
    is not garbled; it should read naturally.
15. **Arabic natural tone** — A native reader should accept the Arabic.
16. **English mode** — Ask in English; reply must be in English.
17. **Production untouched** — Production stack and `rased-data` volume
    must be unchanged after deploy. `docker volume ls` shows the same
    volumes; no `docker compose down -v` was ever run.

## Audit log spot-check

After 10-20 turns on staging, search the backend logs:

```bash
docker compose -f .\docker-compose.yml logs --tail=300 staging-backend | findstr qmo_assistant_answer
```

For LLM-enabled turns expect lines like:

```
qmo_assistant_answer port_code=31 date=2026-05-13 intent=summary tool=get_resource_summary
  refused=False unavailable=False evidence_count=6
  llm_configured=True llm_provider=vllm llm_model=Qwen/Qwen3-32B llm_revision=<sha>
  llm_model_used=Qwen/Qwen3-32B llm_fallback_used=False post_validation=passed llm_latency_ms=812
```

Any `post_validation=failed:hallucinated_number:` line means the model tried
to invent a number and was caught — that is the system working correctly,
not a regression.

## Things that must not appear

- Any number in an answer that is not in the evidence table.
- Any port name other than the selected one.
- Any personal data (names, IDs) in the audit log.
- Any HTTP call to a public LLM provider in the backend logs.
- Any `docker compose down` or `-v` in the deploy history.
