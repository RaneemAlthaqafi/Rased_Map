# syntax=docker/dockerfile:1

FROM python:3.12-slim

WORKDIR /app

ARG GIT_SHA=dev
ARG BUILD_DATE=unknown
ARG IMAGE_TAG=local

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV GIT_SHA=${GIT_SHA}
ENV BUILD_DATE=${BUILD_DATE}
ENV RASED_IMAGE_TAG=${IMAGE_TAG}

LABEL org.opencontainers.image.title="Rased Backend"
LABEL org.opencontainers.image.revision="${GIT_SHA}"
LABEL org.opencontainers.image.created="${BUILD_DATE}"
LABEL org.opencontainers.image.version="${IMAGE_TAG}"

COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.txt

COPY . .

RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --create-home --home-dir /home/app --no-log-init app \
    && mkdir -p /app/data \
    && chown -R app:app /app /home/app

USER app

# Persistent volume for uploaded Excel files.
VOLUME /app/data

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
