# TDFB Photo Booth — static site on Cloud Run (or any container host).
# Build: Vite → /dist. Serve: nginx on $PORT (8080), SPA fallback, cache headers.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Drive upload URL for the QR code: normally comes from .env.production in the
# repo. A non-empty build arg (DRIVE_UPLOAD_URL in deploy/gcp-deploy.sh)
# overrides it; an empty one is dropped so it cannot blank the file's value.
ARG VITE_DRIVE_UPLOAD_URL
RUN if [ -z "$VITE_DRIVE_UPLOAD_URL" ]; then unset VITE_DRIVE_UPLOAD_URL; fi; npm run build

FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
