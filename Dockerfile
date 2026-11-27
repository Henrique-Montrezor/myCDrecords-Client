FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NODE_OPTIONS=--max-old-space-size=768 \
    VITE_API_URL=/api
COPY package*.json ./
RUN npm ci --include=dev
COPY index.html tsconfig*.json vite.config.ts ./
COPY src ./src
RUN npm run build

FROM caddy:2-alpine AS runtime
COPY --from=build /app/dist /srv
