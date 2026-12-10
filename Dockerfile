# Stage 1: Install dependencies & generate Prisma Client
FROM node:lts-alpine AS deps
WORKDIR /app

# Build tools needed if native addons (e.g., bcrypt) compile from source
RUN apk add --no-cache python3 make g++ openssl

COPY package*.json ./
COPY prisma ./prisma/

RUN npm ci --omit=dev && npx prisma generate

# Stage 2: Production runtime
FROM node:lts-alpine AS runner
WORKDIR /app

RUN apk add --no-cache openssl

ENV NODE_ENV=production

COPY --from=deps /app/node_modules ./node_modules
COPY package*.json ./
COPY prisma ./prisma/
COPY src ./src/
COPY public ./public/
COPY app.js server.js ecosystem.config.js docker-entrypoint.sh ./

RUN mkdir -p uploads/documents uploads/icons uploads/vehicles \
  && sed -i 's/\r$//' docker-entrypoint.sh \
  && chmod +x docker-entrypoint.sh

EXPOSE 5000

ENTRYPOINT ["./docker-entrypoint.sh"]
