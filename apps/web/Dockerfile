FROM node:22-alpine AS build
RUN apk add --no-cache openssl libc6-compat && corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json eslint.config.mjs ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN pnpm install --frozen-lockfile --filter @pointage/web... --filter @pointage/db...
RUN pnpm --filter @pointage/db generate
# plafond mémoire : sans lui, le build peut saturer une VM Docker Desktop de 8 Go
ENV NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=3072
RUN pnpm --filter @pointage/web build

# Pas de sortie "standalone" : son traçage oublie le moteur Prisma et les binaires
# natifs d'argon2 dans un monorepo pnpm. Image plus lourde, mais qui démarre.
FROM node:22-alpine
RUN apk add --no-cache openssl libc6-compat && corepack enable
WORKDIR /repo
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
COPY --from=build --chown=node:node /repo ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["pnpm", "--filter", "@pointage/web", "start"]
