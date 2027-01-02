FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node server.mjs control.mjs catalog-write.mjs ./
RUN mkdir -p /app/state && chown node:node /app/state
ENV HOST=0.0.0.0 PORT=8080 CONTROL_STATE_DIR=/app/state GATEWAY_ENABLED=false
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
