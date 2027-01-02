FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir -p /app/state && chown node:node /app/state
COPY --chown=node:node *.mjs ./
USER node
ENV SYNC_STATE_DIR=/app/state
CMD ["node","scheduler.mjs"]
