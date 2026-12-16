# WORLD: THE LAST NATION — production image
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
COPY public ./public
COPY scripts ./scripts
# Runs as root so the hosting volume mounted at /app/data is always writable.
RUN mkdir -p /app/data
ENV DB_PATH=/app/data/world.db PORT=3000
EXPOSE 3000
# Data lives in /app/data: mount a persistent volume there (Railway volume, docker-compose volume).
CMD ["node", "--no-warnings", "src/server.ts"]
