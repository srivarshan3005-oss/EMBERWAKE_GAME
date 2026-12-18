FROM node:22-alpine
WORKDIR /app
COPY package.json index.mjs ./
COPY lib ./lib
ENV EMBERWAKE_DATA_DIR=/data PORT=8787
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
EXPOSE 8787
USER node
CMD ["node", "index.mjs"]
