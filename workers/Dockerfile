FROM node:22-alpine AS deps
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages ./packages
COPY workers ./workers
RUN pnpm install --frozen-lockfile --filter @pointage/workers... \
 && pnpm --filter @pointage/db generate

FROM node:22-alpine
RUN apk add --no-cache openssl && corepack enable
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=deps /repo ./
USER node
CMD ["pnpm", "--filter", "@pointage/workers", "start"]
