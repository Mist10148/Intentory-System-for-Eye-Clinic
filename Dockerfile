FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.api.json ./
RUN npm ci
COPY src/api ./src/api
RUN npm run build:api && npm prune --omit=dev

FROM node:24-bookworm-slim
ENV NODE_ENV=production API_HOST=0.0.0.0 API_PORT=3000 DB_TLS=true NODE_EXTRA_CA_CERTS=/etc/ssl/certs/aws-rds-global.pem
WORKDIR /app
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/aws-rds-global.pem
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist/api ./dist/api
COPY db/migrations ./db/migrations
USER node
EXPOSE 3000
CMD ["node", "dist/api/main.js"]
