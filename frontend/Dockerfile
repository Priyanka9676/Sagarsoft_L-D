# --- Build -----------------------------------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
# Vite bakes these into the bundle, so they must be present at build time (Railway passes service
# variables to declared build args).
ARG VITE_API_BASE_URL
ARG VITE_USE_MOCK=false
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_USE_MOCK=$VITE_USE_MOCK
RUN npm run build

# --- Serve -----------------------------------------------------------------------------------------
FROM nginx:1.27-alpine
# The nginx image renders /etc/nginx/templates/*.template into conf.d at startup, filling in $PORT.
ENV PORT=8080
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
