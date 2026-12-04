# Container for Back4App / any Docker host. Secrets (MIDTRANS_SERVER_KEY) go in the host's env settings, never here.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY game ./game
ENV NODE_ENV=production MIDTRANS_IS_PRODUCTION=false PORT=8080
EXPOSE 8080
CMD ["node", "server/index.js"]
