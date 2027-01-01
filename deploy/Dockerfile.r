# MADAME with the optional R back end (ALDEx2, ANCOM-BC2, LinDA/MicrobiomeStat, MaAsLin 3).
#   docker build -f deploy/Dockerfile.r -t madame-r --build-arg MADAME_REVISION=$(git rev-parse HEAD) app
# The image is large (about 2 GB) and the first build takes 20–40 minutes (Bioconductor packages compile).
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# the image has no .git folder: the commit and its date are given by the build (docker-compose.yml, README.md)
ARG MADAME_REVISION=""
ARG MADAME_RELEASED=""
RUN npm run build && npm run build:server

FROM rocker/r-ver:4.4.2
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates libglpk-dev libxml2-dev libcurl4-openssl-dev libssl-dev zlib1g-dev \
 && curl -fsSL https://deb.nodesource.com/setup_24.x | bash - && apt-get install -y --no-install-recommends nodejs \
 && rm -rf /var/lib/apt/lists/*
RUN R -q -e 'install.packages(c("BiocManager","jsonlite","remotes"), repos="https://cloud.r-project.org")' \
 && R -q -e 'BiocManager::install(c("ALDEx2","ANCOMBC","phyloseq","maaslin3"), ask=FALSE, update=FALSE)' \
 && R -q -e 'install.packages("MicrobiomeStat", repos="https://cloud.r-project.org")' \
 && R -q -e 'for (p in c("ALDEx2","ANCOMBC","MicrobiomeStat","maaslin3","jsonlite")) stopifnot(requireNamespace(p, quietly=TRUE))'
ENV NODE_ENV=production PORT=8787 MADAME_HOST=0.0.0.0 MADAME_R=on MADAME_SHARE_DIR=/data/shares \
    MADAME_R_TIMEOUT_S=600 MADAME_R_MAX_QUEUE=4
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/server-dist ./server-dist
COPY --from=build /app/server/r ./server/r
RUN useradd -m madame && mkdir -p /data/shares && chown -R madame /data
USER madame
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server-dist/index.mjs"]
