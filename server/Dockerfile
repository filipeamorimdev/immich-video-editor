FROM node:22-alpine

RUN apk add --no-cache ffmpeg tini

WORKDIR /app
COPY package.json ./
COPY src ./src

ENV NODE_ENV=production \
    PORT=3005 \
    WORK_DIR=/work

RUN mkdir -p /work && chown node:node /work
USER node

EXPOSE 3005
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3005/health || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "src/index.js"]
