# syntax=docker/dockerfile:1
FROM node:26-alpine AS build
WORKDIR /app
ARG VITE_API_URL=http://localhost:3000/api
ENV VITE_API_URL=$VITE_API_URL
ARG STATUS_SIMULATOR_ENABLED=false
ENV STATUS_SIMULATOR_ENABLED=$STATUS_SIMULATOR_ENABLED
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace shared --workspace frontend --include-workspace-root
COPY shared shared
COPY frontend frontend
# The brand kit is read straight from docs/brand (Vite @brand alias).
COPY docs/brand docs/brand
COPY scripts scripts
RUN npm run build -w shared && npm run build -w frontend

FROM nginx:1.27-alpine AS runtime
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
