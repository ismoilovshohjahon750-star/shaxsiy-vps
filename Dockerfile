# NodeDesk Relay — Production container for Render / Railway
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm install --include=dev

COPY . .
RUN npm run build && npm run build:server

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

RUN apk add --no-cache python3 py3-pip

COPY package*.json ./
RUN npm install --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server
COPY --from=builder /app/server/assets ./server/assets

RUN mkdir -p /app/.data/sites /app/.data/apps && chown -R node:node /app
USER node

EXPOSE 3000
CMD ["node", "dist-server/server.mjs"]
