FROM node:26.15.0-slim
WORKDIR /app
COPY package.json main.ts ./
COPY src ./src
COPY public ./public
ENV NODE_ENV=production DB_PATH=/data/questions.db PORT=3000
EXPOSE 3000
# Root: the mounted data directory is root-owned.
CMD ["node", "main.ts"]
