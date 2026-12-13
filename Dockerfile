# Build the dashboard, then run the server on Node with ping and ip installed.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci
COPY client client
RUN npm run build

FROM node:22-bookworm-slim
LABEL org.opencontainers.image.source=https://github.com/seeburginrun/markLaniscan
# ping and ip (neighbour table); setcap lets ping work without root
RUN apt-get update \
 && apt-get install -y --no-install-recommends iputils-ping iproute2 libcap2-bin \
 && setcap cap_net_raw+ep /bin/ping \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=4000 DATA_DIR=/data
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --omit=dev --workspace server && npm cache clean --force
COPY server/src server/src
COPY --from=build /app/client/dist client/dist
COPY entrypoint.sh /entrypoint.sh
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["sh", "/entrypoint.sh"]
CMD ["node", "server/src/index.js"]
