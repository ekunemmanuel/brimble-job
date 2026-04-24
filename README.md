# Brimble PaaS Take-Home Task

This is a functional prototype of the Brimble PaaS, built to handle automated container deployments with subdomains, live log streaming, environment variable management, and zero-downtime redeployments.

## 🚀 Getting Started

1.  **Prerequisites**: Ensure you have [Docker](https://www.docker.com/) and [Docker Compose](https://docs.docker.com/compose/) installed.
2.  **Launch**: Run the entire stack with a single command:
    ```bash
    docker compose up --build
    ```
3.  **Access**:
    - **Frontend**: [http://localhost](http://localhost)
    - **API**: [http://localhost/api](http://localhost/api)
    - **Deployments**: `http://<app-name>.localhost`

*Note: Modern browsers resolve `*.localhost` to `127.0.0.1` automatically. If you have issues on Windows, add `127.0.0.1 api.localhost` and your app names to `C:\Windows\System32\drivers\etc\hosts`.*

## 🛠 Tech Stack

- **Backend**: [Bun](https://bun.sh/) + [Hono](https://hono.dev/). Lightweight, fast, and uses native SQLite for state and environment variable persistence.
- **Frontend**: [Vite](https://vitejs.dev/) + [React](https://react.dev/). Powered by [TanStack Query](https://tanstack.com/query) for state management and [Lucide](https://lucide.dev/) for iconography.
- **Ingress**: [Caddy](https://caddyserver.com/). Acting as a dynamic reverse proxy using a **Wildcard Host** pattern.
- **Pipeline**: [Railpack](https://railpack.com/). Automatically detects project types and builds OCI-compliant images without Dockerfiles.

## 🏗 Architecture Decisions

### 1. Dynamic Subdomain Routing
Instead of path-based routing (`localhost/app`), I chose **Subdomain Routing** (`app.localhost`). 
- **The "Infra" Why**: This mimics real-world PaaS behavior (like `myapp.brimble.app`). 
- **Implementation**: Caddy is configured with a wildcard block `*.localhost` that extracts the subdomain part and routes it to a container with that exact name on the internal `brimble-net` network.

### 2. Railpack for Zero-Config Builds
- **The "Infra" Why**: Manual Dockerfiles are a burden for developers. Railpack provides a "Source-to-Image" flow. 
- **Implementation**: The backend triggers `railpack build` inside a container that has access to the host's Docker socket. This keeps the build process isolated but fast.

### 3. Live Log Streaming (SSE)
- **The "Infra" Why**: Polling is expensive and slow. **Server-Sent Events (SSE)** provide a persistent, one-way stream from the server to the browser, perfect for build logs.
- **Implementation**: The backend uses an `EventEmitter` to push stdout/stderr lines from the build process directly to the frontend's EventSource.

### 4. Zero-Downtime Deployments (Atomic Swaps)
- **The "Infra" Why**: Users shouldn't experience downtime while a new version of their app is spinning up.
- **Implementation**: During a redeploy, the system spins up a temporary container (`app-tmp-123`) and performs health checks. Once healthy, it rapidly stops the old container and renames the temp container to the target subdomain name, instantly swapping Caddy's traffic.

### 5. Persistent Environment Variables
- **The "Infra" Why**: Applications need secrets and configuration injected at runtime without hardcoding them in the repo.
- **Implementation**: Environment variables are stored as JSON strings in the local SQLite DB and are securely injected into the deployment container via `docker run -e` flags at boot time.

### 6. Robust Git Integration
- **The "Infra" Why**: PaaS platforms must handle large repos and network drops gracefully.
- **Implementation**: Uses shallow cloning (`--depth 1`) and increased HTTP buffers to prevent memory crashes during large transfers (especially critical in Docker-on-Windows/WSL environments). Also safely cleans up the workdir between runs to prevent clone conflicts.

### 7. The `deployments/` Directory
- **The "Infra" Why**: To build containers, the system needs a temporary workspace on the host machine to clone code into before injecting it into the build pipeline.
- **Implementation**: The backend mounts the local `./deployments/` directory (see `docker-compose.yml`) as its `/app/deployments/` workspace. When you deploy an app, its source code is briefly cloned into a subfolder here so Railpack can build it. 
- **Important**: This folder **should not be pushed to GitHub** (it is excluded via `.gitignore`), because it contains temporary source code from other repositories that Git will flag as embedded submodules. It is entirely safe to delete it—it will automatically recreate itself upon the next deployment.

### 8. Local SSL Certificate (HTTPS)
- **The "Infra" Why**: Caddy automatically provisions HTTPS for `localhost` by generating its own Certificate Authority (CA). However, because Caddy runs isolated inside a Docker container, it cannot automatically install this CA into your host operating system's trust store.
- **The Fix**: If you see a "Not Secure" warning in your browser when visiting `https://localhost`, you can extract Caddy's root certificate and trust it manually:
  1. Extract the certificate from the running container:
     ```bash
     docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .\caddy_root.crt
     ```
  2. **On Windows**: Double-click `caddy_root.crt` -> **Install Certificate** -> **Local Machine** -> **Place all certificates in the following store** -> **Trusted Root Certification Authorities**.
  3. **On Mac**: Drag the `.crt` file into your Keychain Access (System keychain) and set it to "Always Trust".
  4. Restart your browser. The connection will now be fully secure with a green padlock.
  *(Note: `*.crt` files are ignored in `.gitignore` so you don't accidentally commit your local certificates.)*
