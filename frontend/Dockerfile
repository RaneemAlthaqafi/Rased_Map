# syntax=docker/dockerfile:1

# Stage 1: Build
FROM node:24-slim AS builder
WORKDIR /app

ARG GIT_SHA=dev
ARG BUILD_DATE=unknown
ARG IMAGE_TAG=local
ARG RASED_BASE_PATH=
# LightningChart JS license — inlined into the client bundle at build time
# (NEXT_PUBLIC_*). Empty by default → lcjs uses the community license.
ARG NEXT_PUBLIC_LCJS_LICENSE=

ENV NEXT_TELEMETRY_DISABLED=1
ENV GIT_SHA=${GIT_SHA}
ENV BUILD_DATE=${BUILD_DATE}
ENV RASED_IMAGE_TAG=${IMAGE_TAG}
ENV RASED_BASE_PATH=${RASED_BASE_PATH}
ENV NEXT_PUBLIC_RASED_BUILD_SHA=${GIT_SHA}
ENV NEXT_PUBLIC_RASED_IMAGE_TAG=${IMAGE_TAG}
ENV NEXT_PUBLIC_RASED_BASE_PATH=${RASED_BASE_PATH}
ENV NEXT_PUBLIC_LCJS_LICENSE=${NEXT_PUBLIC_LCJS_LICENSE}

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

COPY . .
RUN npm run build

# Stage 2: Production
FROM node:24-slim AS runner
WORKDIR /app

ARG GIT_SHA=dev
ARG BUILD_DATE=unknown
ARG IMAGE_TAG=local
ARG RASED_BASE_PATH=

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV GIT_SHA=${GIT_SHA}
ENV BUILD_DATE=${BUILD_DATE}
ENV RASED_IMAGE_TAG=${IMAGE_TAG}
ENV RASED_BASE_PATH=${RASED_BASE_PATH}
ENV NEXT_PUBLIC_RASED_BUILD_SHA=${GIT_SHA}
ENV NEXT_PUBLIC_RASED_IMAGE_TAG=${IMAGE_TAG}
ENV NEXT_PUBLIC_RASED_BASE_PATH=${RASED_BASE_PATH}

LABEL org.opencontainers.image.title="Rased Frontend"
LABEL org.opencontainers.image.revision="${GIT_SHA}"
LABEL org.opencontainers.image.created="${BUILD_DATE}"
LABEL org.opencontainers.image.version="${IMAGE_TAG}"

COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

USER node

EXPOSE 3000

CMD ["node", "server.js"]
