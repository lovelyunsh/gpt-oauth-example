FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY js-version ./js-version
RUN mkdir -p .auth

EXPOSE 3000

CMD ["node", "js-version/server.mjs"]
