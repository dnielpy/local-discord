FROM node:24-alpine
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .
RUN mkdir -p public/fonts && cp node_modules/@fontsource-variable/noto-sans/files/noto-sans-latin-wght-normal.woff2 node_modules/@fontsource-variable/noto-sans/files/noto-sans-latin-ext-wght-normal.woff2 public/fonts/
ENV DATA_DIR=/data PORT=8000 NODE_NO_WARNINGS=1
EXPOSE 8000
CMD ["sh", "/app/entrypoint.sh"]
