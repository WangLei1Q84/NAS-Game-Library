FROM oven/bun:1.3.14-slim AS resources
WORKDIR /app
COPY . .
RUN bun scripts/prepare-docker-resources.mjs

FROM oven/bun:1.3.14-slim

LABEL org.opencontainers.image.title="NAS Game Library" \
      org.opencontainers.image.source="https://github.com/WangLei1Q84/NAS-Game-Library" \
      org.opencontainers.image.version="2.0.1"

WORKDIR /app
COPY --from=resources --chown=bun:bun /app/games/ ./games/
COPY --from=resources --chown=bun:bun /app/assets/ ./assets/
COPY --from=resources --chown=bun:bun /app/package.json /app/server.mjs /app/catalog.json /app/NOTICE.md /app/DISCLAIMER.md ./
COPY --from=resources --chown=bun:bun /app/src/ ./src/
COPY --from=resources --chown=bun:bun /app/web/ ./web/
RUN bun -e "const games=await Bun.file('catalog.json').json();for(const g of games){if(g.id!=='balatro'&&!await Bun.file('games/'+g.id+'/installed.json').exists())throw new Error('Missing game: '+g.id)}"
RUN mkdir -p /data/saves && chown bun:bun /data/saves
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 SAVES_DIR=/data/saves
USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:3000/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["bun", "server.mjs"]
