FROM oven/bun:latest

# Install Docker CLI
RUN apt-get update && apt-get install -y curl && \
    curl -fsSL https://get.docker.com | sh

# Install Railpack
RUN curl -fsSL https://railpack.com/install.sh | sh

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install

COPY . .

# Create directory for clones
RUN mkdir -p /app/deployments

EXPOSE 3001

CMD ["bun", "run", "src/index.ts"]
