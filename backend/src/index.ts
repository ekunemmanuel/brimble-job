import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { Database } from "bun:sqlite";
import { spawn } from "child_process";
import { EventEmitter } from "events";
import path from "path";
import fs from "fs/promises";

// ─── Database ────────────────────────────────────────────────────────────────
const db = new Database("deployments.db");
db.run(`
  CREATE TABLE IF NOT EXISTS deployments (
    id       TEXT PRIMARY KEY,
    name     TEXT UNIQUE,
    gitUrl   TEXT,
    status   TEXT,
    imageTag TEXT,
    logs     TEXT DEFAULT '',
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);
try { db.run("ALTER TABLE deployments ADD COLUMN env_json TEXT DEFAULT '{}'"); } catch {}

// ─── In-memory log broadcaster ───────────────────────────────────────────────
const logBus = new EventEmitter();
logBus.setMaxListeners(100);

function setStatus(id: string, status: string, imageTag?: string) {
  db.prepare(
    "UPDATE deployments SET status = ?, imageTag = COALESCE(?, imageTag) WHERE id = ?"
  ).run(status, imageTag ?? null, id);
}

function pushLog(id: string, line: string) {
  db.prepare("UPDATE deployments SET logs = logs || ? WHERE id = ?").run(line, id);
  logBus.emit(id, line);
}

// ─── App ─────────────────────────────────────────────────────────────────────
const app = new Hono();

// Simple request logger — no CORS needed (same origin via Caddy path routing)
app.use("*", async (c, next) => {
  console.log(`→ ${c.req.method} ${c.req.path}`);
  await next();
});

// ─── Routes ──────────────────────────────────────────────────────────────────

app.get("/health", (c) => c.text("OK"));

// List all deployments
app.get("/deployments", (c) => {
  const rows = db.query("SELECT * FROM deployments ORDER BY createdAt DESC").all() as any[];
  const deployments = rows.map(r => ({
    ...r,
    env: JSON.parse(r.env_json || '{}')
  }));
  return c.json(deployments);
});

// Create a new deployment
app.post("/deploy", async (c) => {
  const { gitUrl, name, env = {} } = await c.req.json<{ gitUrl: string; name?: string; env?: Record<string, string> }>();
  let id: string;
  const appName = (name?.trim() || `app-${crypto.randomUUID().slice(0, 8)}`)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-");
  
  const existing = db.prepare("SELECT id FROM deployments WHERE name = ?").get(appName) as { id: string } | undefined;

  if (existing) {
    id = existing.id;
    // Reset logs and status for redeploy
    db.prepare("UPDATE deployments SET gitUrl = ?, status = ?, logs = '', env_json = ? WHERE id = ?")
      .run(gitUrl, "PENDING", JSON.stringify(env), id);
  } else {
    id = crypto.randomUUID();
    db.prepare(
      "INSERT INTO deployments (id, name, gitUrl, status, env_json) VALUES (?, ?, ?, ?, ?)"
    ).run(id, appName, gitUrl, "PENDING", JSON.stringify(env));
  }

  // Fire-and-forget pipeline
  runPipeline(id, gitUrl, appName, env).catch(() => {});

  return c.json({ id, name: appName, status: "PENDING" }, 201);
});

// Delete a deployment
app.delete("/deployments/:id", async (c) => {
  const { id } = c.req.param();
  const row = db.prepare("SELECT name FROM deployments WHERE id = ?").get(id) as { name: string } | null;
  
  if (!row) return c.json({ error: "Not found" }, 404);

  // Stop and remove docker container (if running)
  await exec(["docker", "rm", "-f", row.name], process.cwd(), () => {}).catch(() => {});

  // Remove work dir
  const workDir = path.join("/app/deployments", id);
  await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});

  // Remove DB record
  db.prepare("DELETE FROM deployments WHERE id = ?").run(id);
  
  return c.json({ success: true });
});

// Stream live logs via SSE
app.get("/deployments/:id/logs", (c) => {
  const { id } = c.req.param();

  return streamSSE(c, async (stream) => {
    // 1. Send buffered logs first
    const row = db.prepare("SELECT logs FROM deployments WHERE id = ?").get(id) as
      | { logs: string }
      | null;
    if (row?.logs) {
      await stream.writeSSE({ data: row.logs });
    }

    // 2. Stream new lines in real-time
    const handler = async (line: string) => {
      await stream.writeSSE({ data: line });
    };
    logBus.on(id, handler);

    // 3. Keep alive until client disconnects
    c.req.raw.signal.addEventListener("abort", () => logBus.off(id, handler));
    while (!c.req.raw.signal.aborted) {
      await new Promise((r) => setTimeout(r, 500));
    }
  });
});

// ─── Pipeline ────────────────────────────────────────────────────────────────
async function runPipeline(id: string, gitUrl: string, name: string, env: Record<string, string> = {}) {
  const workDir = path.join("/app/deployments", id);
  await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  await fs.mkdir(workDir, { recursive: true });

  const log = (msg: string) => pushLog(id, msg + "\n");

  try {
    // 1. Clone
    setStatus(id, "BUILDING");
    log(`---> Cloning ${gitUrl}`);
    // --depth 1 = shallow clone (latest commit only).
    // Avoids GnuTLS recv errors caused by large transfers inside Docker on Windows/WSL2.
    // http.postBuffer increase prevents buffer overflow on slower networks.
    await exec(
      ["git", "clone",
        "--depth", "1",
        "--config", "http.version=HTTP/1.1",
        "--config", "http.postBuffer=524288000",
        gitUrl, "."
      ],
      workDir,
      log
    );

    // 2. Build with Railpack
    const tag = `${name}:${Date.now()}`;
    log(`---> Building image: ${tag}`);
    log(`---> This may take 3-5 minutes on first build (pulling base images)...`);
    // Start a heartbeat so the log stream stays active and user knows it's alive
    const heartbeat = setInterval(() => log(`    [still building... ${new Date().toISOString()}]`), 15000);
    try {
      await exec(["railpack", "build", ".", "--name", tag], workDir, log);
    } finally {
      clearInterval(heartbeat);
    }
    setStatus(id, "DEPLOYING", tag);

    // 3. Start temp container
    const tmp = `${name}-tmp-${Date.now()}`;
    log(`---> Starting temp container: ${tmp}`);
    
    // Enforce PORT=3000 for Caddy routing
    delete env["PORT"];
    
    // Dynamically build the environment arguments array
    const envArgs: string[] = [];
    for (const [k, v] of Object.entries(env)) {
      if (k && v) {
        envArgs.push("-e", `${k}=${v}`);
      }
    }

    await exec(
      ["docker", "run", "-d", "--name", tmp, "--network", "brimble-net", ...envArgs, "-e", "PORT=3000", tag],
      workDir,
      log
    );

    // 4. Health check (30 retries × 1 s)
    const port = "3000";
    log(`---> Waiting for ${tmp} to become healthy on port ${port}…`);
    let healthy = false;
    for (let i = 0; i < 30; i++) {
      try {
        const r = await fetch(`http://${tmp}:${port}`);
        if (r.ok) { healthy = true; break; }
      } catch { /* not ready */ }
      await new Promise((r) => setTimeout(r, 1000));
    }

    if (!healthy) {
      log(`\n---> Health check failed! Fetching container logs...`);
      await exec(["docker", "logs", tmp], workDir, log).catch(() => {});
      await exec(["docker", "rm", "-f", tmp], workDir, () => {});
      throw new Error(`Health check timed out — container never responded on :${port}`);
    }

    // 5. Atomic swap: remove old, rename temp → live
    log(`---> Health check passed. Swapping traffic…`);
    await exec(["docker", "rm", "-f", name], workDir, () => {}); // ignore if not exists
    await exec(["docker", "rename", tmp, name], workDir, log);

    setStatus(id, "RUNNING");
    log(`---> Live at http://${name}.localhost`);
  } catch (err: any) {
    setStatus(id, "FAILED");
    log(`\n!!! FAILED: ${err.message}`);
    console.error(err);
  }
}

function exec(
  args: string[],
  cwd: string,
  log: (s: string) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const [cmd, ...rest] = args;
    const proc = spawn(cmd!, rest, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    (proc.stdout as NodeJS.ReadableStream).on("data", (d: Buffer) => log(d.toString()));
    (proc.stderr as NodeJS.ReadableStream).on("data", (d: Buffer) => log(d.toString()));
    proc.on("close", (code: number | null) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code ?? "null"}`))
    );
  });
}

// ─── Server ──────────────────────────────────────────────────────────────────
// idleTimeout: 0 disables the 10s timeout so SSE log streams stay alive
Bun.serve({ fetch: app.fetch, port: 3001, idleTimeout: 0 });
console.log("Brimble backend ready on :3001");
