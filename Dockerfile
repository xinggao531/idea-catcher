# Train of Thought: the web app plus its account/sync server, in one small image.
FROM node:22-slim

ENV NODE_ENV=production \
    PORT=8080 \
    PUBLIC_DIR=/app/public \
    DB_PATH=/data/idea-catcher.db

WORKDIR /app
COPY server/package.json server/package.json
COPY server/src server/src
COPY index.html app.js db.js ai.js sync.js settings.js sketch.js avatar.js train.js theme.js dialog.js ui.js board.js projects.js related.js richtext.js pinboard.js places.js places.bin sw.js styles.css manifest.webmanifest privacy.html terms.html public/
COPY icons public/icons
COPY vendor public/vendor

EXPOSE 8080
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.js"]
