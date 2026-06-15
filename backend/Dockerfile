FROM node:24-slim
ENV NODE_ENV=production UPLOAD_DIR=/data/uploads
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY src ./src
COPY scripts ./scripts
COPY docker-entrypoint.sh /usr/local/bin/
EXPOSE 4000
# Starts as root only to prepare the mounted volume; the app itself runs as "node".
ENTRYPOINT ["sh", "/usr/local/bin/docker-entrypoint.sh"]
