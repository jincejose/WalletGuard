FROM node:22-alpine
WORKDIR /workspace/contracts
COPY contracts/package.json contracts/package-lock.json ./
RUN npm ci --ignore-scripts
COPY contracts/ ./
ENV REGISTRY_ARTIFACT_PATH=/workspace/WalletGuardRegistry.json REGISTRY_DEPLOYMENT_PATH=/deployments/31337.json
RUN npm run compile
CMD ["npm", "run", "deploy:local"]
