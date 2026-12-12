FROM node:22-alpine AS build
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY apps/shell/package.json apps/shell/package.json
COPY apps/portfolio-mfe/package.json apps/portfolio-mfe/package.json
COPY apps/security-mfe/package.json apps/security-mfe/package.json
COPY apps/alerts-mfe/package.json apps/alerts-mfe/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/wallet/package.json packages/wallet/package.json
RUN npm ci
COPY tsconfig.base.json ./
COPY packages/ packages/
COPY apps/ apps/
RUN npm run build

FROM nginx:1.28-alpine
COPY infra/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/shell/dist /usr/share/nginx/html
COPY --from=build /workspace/apps/portfolio-mfe/dist /usr/share/nginx/html/remotes/portfolio
COPY --from=build /workspace/apps/security-mfe/dist /usr/share/nginx/html/remotes/security
COPY --from=build /workspace/apps/alerts-mfe/dist /usr/share/nginx/html/remotes/alerts
EXPOSE 80
