# syntax=docker/dockerfile:1
# Quran reader: Next.js static export (output: "export") served by nginx.
FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# Public support links and sync relay, inlined into the static export (see .env.example).
ARG NEXT_PUBLIC_SUPPORT_PITI_URL=""
ARG NEXT_PUBLIC_SUPPORT_TELEGRAM_URL=""
ARG NEXT_PUBLIC_SYNC_RELAY_URL=""
RUN pnpm build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/out /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
