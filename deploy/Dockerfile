# MADAME web server: static app + API (Node 24). R methods are off in this image; use Dockerfile.r for them.
#   docker build -f deploy/Dockerfile -t madame --build-arg MADAME_REVISION=$(git rev-parse HEAD) app
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# the image has no .git folder: the commit and its date are given by the build (docker-compose.yml, README.md)
ARG MADAME_REVISION=""
ARG MADAME_RELEASED=""
RUN npm run build && npm run build:server

FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PORT=8787 \
    MADAME_HOST=0.0.0.0 \
    MADAME_R=off \
    MADAME_SHARE_DIR=/data/shares
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/server-dist ./server-dist
COPY --from=build /app/server/r ./server/r
RUN mkdir -p /data/shares && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server-dist/index.mjs"]
