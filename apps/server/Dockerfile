# Keepfin Server: the web page and the download engine in one container.
# Build from the repository root: docker build -f apps/server/Dockerfile -t keepfin .   Run: see docs/server/compose.yaml

# The shared core is Kotlin compiled to JavaScript, so the build stage needs a JDK beside Node.
# Its output is plain JavaScript: it runs on the building machine's processor, whatever the image is for.
FROM --platform=$BUILDPLATFORM node:24-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends openjdk-17-jdk-headless && rm -rf /var/lib/apt/lists/*
WORKDIR /src
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts && npm rebuild esbuild
COPY . .
# A Windows checkout gives the Gradle script CRLF endings and no exec bit.
RUN sed -i 's/\r$//' core/gradlew && chmod +x core/gradlew
# The generated icons are committed, so the icon step (which also writes the Android launcher icons) is not run here.
RUN npm run server:build

# Only the runtime packages; ffmpeg-static fetches the Linux build of its binary here.
FROM node:24-bookworm-slim AS modules
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm rebuild ffmpeg-static

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /config /media && chown node:node /config /media
WORKDIR /app
COPY --from=modules /app/node_modules ./node_modules
COPY --from=build /src/package.json ./package.json
COPY --from=build /src/build/server ./build/server
COPY --from=build /src/build/web ./build/web
# Starts as root only to prepare the two folders, then runs the server as PUID:PGID.
COPY apps/server/entrypoint.sh ./entrypoint.sh
RUN sed -i 's/\r$//' entrypoint.sh && chmod +x entrypoint.sh
ENV NODE_ENV=production KEEPFIN_CONFIG=/config KEEPFIN_MEDIA=/media PORT=8420 PUID=1000 PGID=1000 HOME=/home/node
VOLUME ["/config", "/media"]
EXPOSE 8420
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8420)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "/app/entrypoint.sh"]
CMD ["node", "build/server/server.js"]
