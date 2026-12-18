# Production Dockerfile for aratraders.space (Full-Stack Express + Vite React + AHRAXHY QUANT AI)
FROM node:22-alpine AS base
WORKDIR /app

# Install dependencies cleanly
COPY package.json ./
RUN npm install --legacy-peer-deps

# Copy full application source, build Vite frontend, and prune dev/frontend-only deps
COPY . .
RUN npm run build && npm prune --omit=dev

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["npm", "start"]
