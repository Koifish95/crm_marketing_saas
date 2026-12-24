# Standalone marketing image. Not a customer product image.
# Build from the repository root:
#   docker build -f marketing_site/Dockerfile --build-arg RELEASE_ID=<12-char commit> -t nuxxion-marketing:<commit> .
FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /src
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml .npmrc ./
COPY marketing_site/package.json ./marketing_site/
RUN pnpm install --frozen-lockfile --filter nuxxion-marketing...
COPY marketing_site ./marketing_site
WORKDIR /src/marketing_site
RUN pnpm build

FROM node:22-bookworm-slim AS runner
ARG RELEASE_ID=dev
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=5050
ENV RELEASE_ID=${RELEASE_ID}
ENV NUXT_PUBLIC_SITE_URL=http://localhost:5050
ENV NUXT_PUBLIC_ANALYTICS_ENABLED=false
COPY --from=build /src/marketing_site/.output ./
EXPOSE 5050
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:5050/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "server/index.mjs"]
