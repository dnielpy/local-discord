FROM node:24-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json turbo.json ./
COPY apps/web/package.json apps/web/package.json
RUN npm ci --workspace apps/web --include-workspace-root
COPY apps/web apps/web
RUN npm run build --workspace apps/web

FROM nginx:1.29-alpine
RUN apk add --no-cache openssl
COPY apps/web/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/web/docker/entrypoint.sh /docker-entrypoint.d/40-tls-certificate.sh
RUN chmod +x /docker-entrypoint.d/40-tls-certificate.sh
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
ENV DATA_DIR=/data
EXPOSE 8000
