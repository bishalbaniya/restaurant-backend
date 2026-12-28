FROM oven/bun:1.3.14-debian AS builder
WORKDIR /workspace
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json ./
COPY src/ src/
COPY docs/openapi-v2.json docs/openapi-v2.json
COPY drizzle.config.ts ./
COPY drizzle/ drizzle/
RUN bun run build
FROM oven/bun:1.3.14-debian
WORKDIR /app
COPY --from=builder /workspace/dist ./dist
USER bun
ENV HOST=0.0.0.0 PORT=3309 NODE_ENV=production
EXPOSE 3309
HEALTHCHECK --interval=30s --timeout=5s CMD bun -e "if(!(await fetch('http://localhost:3309/api/v2/health')).ok)process.exit(1)"
CMD ["bun","dist/index.js"]
