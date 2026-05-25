# Mu'een v2 — staging deployment notes

These notes apply to the **staging** track only. Production is untouched.

## Branch + image

- Branch: `feature/login-auth-staging`
- Backend changes: `backend/app/services/{qmo_assistant,qmo_tools,qmo_llm_client,qmo_rag}.py`,
  `backend/app/config.py`
- Frontend changes: `frontend/src/features/rased/components/QmoAssistantLauncher.tsx`
- Compose env updates: `docker-compose.yml` (backend service)
- Tests: `backend/tests/test_qmo_assistant.py` (27 new)

CI builds the staging images from this branch
(`.github/workflows/build-images.yml`). The second device only pulls the
images — it does not need git, internet model downloads, or the Qwen model
on disk for the dashboard to keep working with the deterministic answer.

## One-time: prepare the on-prem Qwen artefacts (primary host only)

The second device is firewalled and Docker-only. The Qwen model assets must
be prepared on the primary build/GPU environment and made reachable from the
second device.

1. On the primary GPU host, pull the pinned Hugging Face snapshot:

   ```bash
   huggingface-cli download Qwen/Qwen3-32B \
     --revision <PINNED_HF_REVISION_OR_COMMIT> \
     --local-dir /opt/qwen/Qwen3-32B
   ```

2. Record the resolved 40-char commit SHA. That value is what
   `QMO_LLM_MODEL_REVISION` will hold on every backend container.

3. Start the vLLM endpoint on the GPU host (or in a separate container
   reachable from the second device):

   ```bash
   python -m vllm.entrypoints.openai.api_server \
     --model Qwen/Qwen3-32B \
     --served-model-name Qwen/Qwen3-32B \
     --host 0.0.0.0 \
     --port 8000 \
     --trust-remote-code \
     --gpu-memory-utilization 0.90
   ```

   Verify it answers:

   ```bash
   curl http://<on-prem-llm-host>:8000/v1/models
   ```

4. If Qwen3-32B does not fit or its latency on the RTX 4090 is unacceptable,
   serve `Qwen/Qwen3-14B` the same way and set
   `QMO_LLM_FALLBACK_MODEL=Qwen/Qwen3-14B`. The backend will then fall
   back automatically on Qwen3-32B failures.

5. **Do not ask the second-device operator to run Git, run huggingface-cli,
   or download Qwen.** Only prebuilt images and the running vLLM endpoint
   need to be reachable from the second device.

## Second device (Docker-only, `C:\Rased`)

Use only the staging compose file. **Do not** use `docker compose down` or
`-v`. Do not recreate the production stack.

```powershell
cd C:\Rased

docker compose -f .\docker-compose.yml pull staging-backend staging-frontend

docker compose -f .\docker-compose.yml run --rm staging-data-permissions

docker compose -f .\docker-compose.yml up -d --no-deps staging-backend

docker compose -f .\docker-compose.yml up -d --no-deps staging-frontend

Invoke-WebRequest http://127.0.0.1:8080/staging/api/build-version -UseBasicParsing |
  Select-Object StatusCode, Content

docker compose -f .\docker-compose.yml ps
```

## Env vars to set on the second device for v2

Set these on the staging backend service (`staging-backend`). All have
backward-compatible defaults — Mu'een keeps answering deterministically if
the LLM block is omitted, but turning the LLM on requires at minimum
`QMO_LLM_ENABLED=true` and a real `QMO_LLM_BASE_URL`.

```
QMO_ASSISTANT_ENABLED=true
QMO_LLM_ENABLED=true
QMO_LLM_PROVIDER=vllm
QMO_LLM_BASE_URL=http://<on-prem-llm-host>:8000/v1
QMO_LLM_MODEL=Qwen/Qwen3-32B
QMO_LLM_MODEL_REVISION=<PINNED_HF_REVISION_OR_COMMIT>
QMO_LLM_FALLBACK_MODEL=Qwen/Qwen3-14B
QMO_LLM_TIMEOUT_SECONDS=20
QMO_LLM_MAX_TOKENS=700
QMO_LLM_TEMPERATURE=0.2
QMO_RAG_ENABLED=false
QMO_VECTOR_STORE=qdrant
QMO_EMBEDDING_MODEL=qwen3-embedding
QMO_RERANKER_MODEL=qwen3-reranker
```

## Smoke test after deploy (no production impact)

1. Open the dashboard, select a port from the map.
2. Open Mu'een. Confirm the chip row shows the spec prompts:
   - "وش حالة الموارد؟"
   - "وين أكبر نقص؟"
   - "أي مناوبة تحتاج موظفين؟"
   - "ليش المنفذ حرج؟"
   - "وش الأولوية الآن؟"
3. Click "وش حالة الموارد؟" — confirm an Arabic answer with an evidence
   table.
4. Type "كيف حال الخفجي؟" while a different port is selected — confirm the
   refusal copy stays on the selected port.
5. Type a Passport question — confirm Mu'een replies with the
   not-applicable refusal, no numbers.
6. Tail the backend logs and look for `qmo_assistant_answer`. Confirm:
   - `llm_configured=True`
   - `llm_model=Qwen/Qwen3-32B`
   - `llm_revision=<your pinned SHA>`
   - `post_validation=passed` on most lines
   - `post_validation=failed:hallucinated_number:...` is the only acceptable
     failure mode (and very rare)
7. Stop the vLLM endpoint briefly. Re-ask a question. Confirm:
   - Dashboard keeps working
   - Answer is the deterministic draft (Arabic, with evidence)
   - Audit line shows `llm_model_used=` empty + `error=` populated.

## What NOT to do

- Do not run `docker compose down`.
- Do not pass `-v` to any docker compose command.
- Do not touch the production stack or any production compose file.
- Do not remove the `rased-data` volume.
- Do not change the existing production-track branch
  (`feature/rased-production-deployment`).
- Do not rely on floating "latest" for the Qwen model — always set
  `QMO_LLM_MODEL_REVISION`.
- Do not enable RAG (`QMO_RAG_ENABLED=true`) until the governance reviewer
  has approved the source corpus. RAG must never be used for numbers.

## Rollback (staging only)

If a v2 backend image is bad, re-pull the previous tag for the staging
service:

```powershell
cd C:\Rased

docker compose -f .\docker-compose.yml pull staging-backend
docker compose -f .\docker-compose.yml up -d --no-deps staging-backend
```

(Replace `:latest` with the prior digest in your `.env` if you have it
pinned that way.) The production stack and volumes are untouched throughout.
