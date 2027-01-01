# The game server's image (`videogame-play`): Node and the one file `pnpm server:build` writes,
# nothing else. No node_modules: zod and ws are inside the bundle.
#
# Built from the bundle's folder, so nothing else of the repository is sent to Docker:
#
#   pnpm server:build
#   docker build -f server/Dockerfile -t videogame-play dist/play
#
# node:26-slim is .nvmrc's Node on Debian 13, which carries the libatomic Node 26 needs (Amplify's
# build image lacks it). It starts on amd64, which the droplet runs, and on arm64.
FROM node:26-slim

WORKDIR /app
COPY server.mjs ./
ENV NODE_ENV=production
USER node
EXPOSE 4002

# Node is process 1, as the API is in its own container, so it handles SIGTERM itself: no new
# sockets, every one closed with 1012, and out within Docker's 10 s. Its heap is capped at 64 MB,
# under the container's own cap (compose.yml), which also holds Node's program and the physics
# engine. --liftoff-only keeps V8's second compiler off that engine's WebAssembly: optimizing it
# takes over 100 MB for a moment, which the cap would have to hold for good.
CMD ["node", "--max-old-space-size=64", "--liftoff-only", "server.mjs"]
