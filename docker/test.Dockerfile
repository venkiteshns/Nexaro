FROM node:24-bookworm-slim

WORKDIR /test/back-end
COPY --chown=node:node back-end/package.json back-end/package-lock.json ./
RUN chown node:node /test/back-end
USER node
RUN npm ci --no-audit --no-fund

WORKDIR /test
COPY --chown=node:node back-end/src ./back-end/src
COPY --chown=node:node back-end/test ./back-end/test
COPY --chown=node:node scripts/run-tests.mjs scripts/test-no-fetch.mjs ./scripts/
