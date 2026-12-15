# syntax=docker/dockerfile:1

# ---- dependencies -----------------------------------------------------------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- backend build ----------------------------------------------------------
FROM deps AS build
WORKDIR /app
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY prisma ./prisma
COPY src ./src
RUN npx prisma generate && npm run build

# ---- web build --------------------------------------------------------------
FROM deps AS web
WORKDIR /app
COPY web ./web
RUN npm run build:web

# ---- runtime ----------------------------------------------------------------
FROM node:22-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache openssl
ENV NODE_ENV=production \
    PRISMA_SKIP_POSTINSTALL_GENERATE=true

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Prisma's generated client and its query engine.
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma/client ./node_modules/@prisma/client

COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=web /app/web/dist ./web/dist

EXPOSE 3000
USER node
CMD ["node", "dist/main.js"]
