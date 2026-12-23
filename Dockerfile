FROM node:24@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f AS builder
WORKDIR /build
# Manifests and the root lockfile only: the server's dependencies are installed at the
# versions of pnpm-lock.yaml, never resolved again at build time.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY server/package.json ./server/
# The pnpm version of package.json's packageManager, without a Corepack hash suffix.
RUN npm install -g "$(node -p "require('./package.json').packageManager.split('+')[0]")"
# Fails if the lockfile doesn't match the manifests: pnpm deploy doesn't check it.
RUN CI=true pnpm install --frozen-lockfile --lockfile-only --ignore-scripts
# The server's production dependencies only, into /app. pnpm 10's deploy needs
# inject-workspace-packages; no workspace package depends on another one here.
RUN CI=true pnpm --config.inject-workspace-packages=true --filter ./server deploy \
  --prod --frozen-lockfile --ignore-scripts /app
WORKDIR /app
# Compiled by `pnpm build` before the image build.
COPY ./server/dist ./dist

FROM node:24@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f
WORKDIR /app
COPY --chown=node:node --from=builder /app ./
CMD ["npm", "start"]
EXPOSE 8080
