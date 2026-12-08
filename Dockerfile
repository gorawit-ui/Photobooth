# TDFB Photo Booth — static site on Cloud Run (or any container host).
# Build: Vite → /dist. Serve: nginx on $PORT (8080), SPA fallback, cache headers.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Optional: Apps Script URL for Drive upload + QR (see drive/README.md)
ARG VITE_DRIVE_UPLOAD_URL=""
ARG VITE_DRIVE_UPLOAD_KEY="tdfb-booth"
ENV VITE_DRIVE_UPLOAD_URL=$VITE_DRIVE_UPLOAD_URL VITE_DRIVE_UPLOAD_KEY=$VITE_DRIVE_UPLOAD_KEY
RUN npm run build

FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
