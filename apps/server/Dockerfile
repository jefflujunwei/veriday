FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json ./packages/core/
COPY apps/server/package.json apps/server/tsconfig.json ./apps/server/

RUN npm install --workspace=@daybook/core --workspace=@daybook/server

COPY packages/core/src ./packages/core/src
COPY apps/server/src ./apps/server/src

RUN npm run build --workspace=@daybook/core && npm run build --workspace=@daybook/server

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV DATA_DIR=/data

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/core/package.json ./packages/core/
COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/apps/server/package.json ./apps/server/
COPY --from=builder /app/apps/server/dist ./apps/server/dist

VOLUME ["/data"]
EXPOSE 8787
CMD ["node", "apps/server/dist/index.js"]
