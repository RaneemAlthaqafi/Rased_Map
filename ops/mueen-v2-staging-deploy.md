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

## One-time: prepare the Qwen image on your primary (internet-enabled) device

The `C:\Rased` second device is firewalled — no git, no huggingface
download, no external pulls at container startup. The Qwen model has to
be packaged on your primary build device and arrive on `C:\Rased` purely
through `docker pull` (or a one-off image tarball transfer). The GPU runs
on `C:\Rased`; only the model preparation happens elsewhere.

Before packaging, pin both runtime and model:

- `VLLM_IMAGE=<PINNED_VLLM_IMAGE_REF>`
  - tag form: `vllm/vllm-openai:<PINNED_VLLM_TAG>`
  - digest form: `vllm/vllm-openai@sha256:<PINNED_VLLM_DIGEST>`
- `QWEN_MODEL=Qwen/Qwen3-32B-AWQ`
- `QWEN_REVISION=0499c3ac83fdef8810b907a23894ba91e95eddd8`

Do not use floating `latest` for the vLLM image or the Qwen model
snapshot. The Qwen revision is the value that must be copied into
`QMO_LLM_MODEL_REVISION`.

Pick **one** packaging style.

### Style A — bake the model into a vLLM image (single `docker pull`)

Self-contained: the second device runs one `docker pull` and the model is
already inside the image. Trade-off: the image is large (~60 GB+ for
full Qwen3-32B; the AWQ image is smaller and more realistic for RTX 4090).

Use the checked-in helper from this repo:

```powershell
.\ops\build-mueen-vllm-image.ps1 -Push
```

The helper resolves the Hugging Face revision if you leave it blank, builds
`raneemalan/rased-vllm-qwen:staging`, pushes it, and prints the exact
staging env values to copy into `C:\Rased`.

Manual equivalent:

`Dockerfile.vllm-qwen` on your primary device:

```dockerfile
ARG VLLM_IMAGE=<PINNED_VLLM_IMAGE_REF>
FROM ${VLLM_IMAGE}

RUN pip install --no-cache-dir huggingface_hub && \
    huggingface-cli download Qwen/Qwen3-32B-AWQ \
      --revision <PINNED_HF_REVISION_OR_COMMIT> \
      --local-dir /models/Qwen3-32B-AWQ
ENV HF_HOME=/models
CMD ["--model", "/models/Qwen3-32B-AWQ", \
     "--served-model-name", "Qwen/Qwen3-32B-AWQ", \
     "--host", "0.0.0.0", "--port", "8000", \
     "--trust-remote-code", \
     "--gpu-memory-utilization", "0.90"]
```

Build and publish:

```bash
docker build \
  --build-arg VLLM_IMAGE=<PINNED_VLLM_IMAGE_REF> \
  --build-arg QWEN_MODEL=Qwen/Qwen3-32B-AWQ \
  --build-arg QWEN_REVISION=0499c3ac83fdef8810b907a23894ba91e95eddd8 \
  --build-arg QWEN_MODEL_DIR=Qwen3-32B-AWQ \
  -f ops/Dockerfile.vllm-qwen \
  -t raneemalan/rased-vllm-qwen:staging .
docker push raneemalan/rased-vllm-qwen:staging
```

Record the resolved 40-char commit SHA — that becomes
`QMO_LLM_MODEL_REVISION` on the backend.

### Style B — ship the model as a volume tarball (smaller image + one file transfer)

Trade-off: the image stays small but the model has to be transferred to
`C:\Rased` once (USB drive, internal share).

On your primary device:

```bash
huggingface-cli download Qwen/Qwen3-32B-AWQ \
  --revision <PINNED_HF_REVISION_OR_COMMIT> \
  --local-dir ./Qwen3-32B-AWQ
tar -czf qwen3-32b-awq.tar.gz ./Qwen3-32B-AWQ
```

Transfer `qwen3-32b-awq.tar.gz` to `C:\Rased`. There, populate a named
Docker volume from it once:

```powershell
docker volume create qwen-models
docker run --rm `
  -v qwen-models:/dest `
  -v ${PWD}:/src alpine `
  sh -c "cd /dest && tar -xzf /src/qwen3-32b-awq.tar.gz"
```

Mount `qwen-models` into the official
`<PINNED_VLLM_IMAGE_REF>`
image and pass `--model /models/Qwen3-32B-AWQ` in the compose command.

### Fallback model

If Qwen3-32B-AWQ does not fit on the second device's GPU or its latency is
unacceptable, repeat the chosen style with `Qwen/Qwen3-14B-AWQ` and set
`QMO_LLM_MODEL=Qwen/Qwen3-14B-AWQ` plus
`QMO_LLM_FALLBACK_MODEL=Qwen/Qwen3-14B-AWQ`. The backend's per-call
fallback still kicks in for transient failures.

### What the second-device operator never has to do

- Run git or `huggingface-cli`.
- Hit any external network at container startup.
- Download Qwen weights from Hugging Face.

## Second device (Docker-only, `C:\Rased`)

Use only the staging compose file. Make sure the compose file defines a
`staging-vllm` service that uses either the baked image (Style A) or the
official `vllm/vllm-openai` image with the `qwen-models` volume mounted
(Style B), exposes port 8000 inside the compose network, and has GPU
access (`deploy.resources.reservations.devices` or the legacy
`runtime: nvidia` flag, depending on your Docker Desktop setup).

The backend reaches it at `http://staging-vllm:8000/v1`.

Example `staging-vllm` service for **Style A**:

```yaml
staging-vllm:
  image: raneemalan/rased-vllm-qwen:staging
  container_name: rased-staging-vllm
  command:
    - --model
    - /models/Qwen3-32B-AWQ
    - --served-model-name
    - Qwen/Qwen3-32B-AWQ
    - --host
    - 0.0.0.0
    - --port
    - "8000"
    - --trust-remote-code
    - --gpu-memory-utilization
    - "0.90"
  networks:
    - rased-network
  restart: unless-stopped
  deploy:
    resources:
      reservations:
        devices:
          - driver: nvidia
            count: 1
            capabilities: [gpu]
```

Example service for **Style B**:

```yaml
staging-vllm:
  image: <PINNED_VLLM_IMAGE_REF>
  container_name: rased-staging-vllm
  command:
    - --model
    - /models/Qwen3-32B-AWQ
    - --served-model-name
    - Qwen/Qwen3-32B-AWQ
    - --host
    - 0.0.0.0
    - --port
    - "8000"
    - --trust-remote-code
    - --gpu-memory-utilization
    - "0.90"
  volumes:
    - qwen-models:/models
  networks:
    - rased-network
  restart: unless-stopped
  deploy:
    resources:
      reservations:
        devices:
          - driver: nvidia
            count: 1
            capabilities: [gpu]
```

**Do not** use `docker compose down` or `-v`. Do not recreate the
production stack.

```powershell
cd C:\Rased

docker compose -f .\docker-compose.yml pull staging-backend staging-frontend staging-vllm

docker compose -f .\docker-compose.yml run --rm staging-data-permissions

docker compose -f .\docker-compose.yml up -d --no-deps staging-vllm

docker compose -f .\docker-compose.yml up -d --no-deps staging-backend

docker compose -f .\docker-compose.yml up -d --no-deps staging-frontend

Invoke-WebRequest http://127.0.0.1:8080/staging/api/build-version -UseBasicParsing |
  Select-Object StatusCode, Content

docker compose -f .\docker-compose.yml ps
```

Confirm vLLM is healthy from the second device:

```powershell
docker compose -f .\docker-compose.yml exec staging-backend `
  python -c "import urllib.request,json; print(urllib.request.urlopen('http://staging-vllm:8000/v1/models', timeout=5).read())"
```

## Env vars to set on the second device for v2

Set these on the staging backend service (`staging-backend`). All have
backward-compatible defaults — Mu'een keeps answering deterministically if
the LLM block is omitted, but turning the LLM on requires at minimum
`QMO_LLM_ENABLED=true` and a real `QMO_LLM_BASE_URL`. Since vLLM runs as
the `staging-vllm` service inside the same compose network, the URL is
the compose service name, not an external host.

```
QMO_ASSISTANT_ENABLED=true
QMO_LLM_ENABLED=true
QMO_LLM_PROVIDER=vllm
QMO_LLM_BASE_URL=http://staging-vllm:8000/v1
QMO_LLM_MODEL=Qwen/Qwen3-32B-AWQ
QMO_LLM_MODEL_REVISION=0499c3ac83fdef8810b907a23894ba91e95eddd8
QMO_LLM_FALLBACK_MODEL=Qwen/Qwen3-14B-AWQ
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
   - `llm_model=Qwen/Qwen3-32B-AWQ`
   - `llm_revision=<your pinned SHA>`
   - `post_validation=passed` on most lines
   - `post_validation=failed:hallucinated_number:...` is the only acceptable
     failure mode (and very rare)
7. Stop the `staging-vllm` container briefly
   (`docker compose -f .\docker-compose.yml stop staging-vllm`). Re-ask a
   question in Mu'een. Confirm:
   - Dashboard keeps working
   - Answer is the deterministic draft (Arabic, with evidence)
   - Audit line shows `llm_model_used=` empty + `error=` populated.
   Restart with
   `docker compose -f .\docker-compose.yml start staging-vllm`.

## What NOT to do

- Do not run `docker compose down`.
- Do not pass `-v` to any docker compose command.
- Do not touch the production stack or any production compose file.
- Do not remove the `rased-data` volume.
- Do not change the existing production-track branch
  (`feature/rased-production-deployment`).
- Do not rely on floating "latest" for vLLM or the Qwen model — always pin
  the vLLM image tag/digest and set `QMO_LLM_MODEL_REVISION`.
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
