# API and worker image (same image, different start command). Build context: the repo root.
#   docker build -f apps/api/Dockerfile -t sernus-api .
# Railway: set RAILWAY_DOCKERFILE_PATH=apps/api/Dockerfile; start commands per service (docs/architecture.md).
FROM node:24-slim
# Prisma's migration engine needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=true
RUN corepack enable
WORKDIR /repo

COPY . .
# The API and the workspace packages it uses only. Dev dependencies stay: the pre-deploy
# migration runs the Prisma CLI from this image.
RUN pnpm install --frozen-lockfile --filter "@sernus/api..." \
 && pnpm turbo run build --filter "@sernus/api..."

ENV NODE_ENV=production
WORKDIR /repo/apps/api
EXPOSE 3000
CMD ["node", "dist/main.js"]
