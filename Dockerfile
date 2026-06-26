FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ecosystem.config.cjs ./
COPY src ./src

RUN mkdir -p data

ENV NODE_ENV=production

CMD ["node", "--experimental-sqlite", "--import", "tsx", "src/index.ts"]