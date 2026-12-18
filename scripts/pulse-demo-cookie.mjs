import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { appendFileSync } from "node:fs";
import { createServer } from "node:net";

const baseTimeoutMs = 60_000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise((resolve) => server.close(resolve));
  if (!port) throw new Error("Could not allocate a local port for the demo seed preview");
  return port;
}

function startPreview(port) {
  const args = ["run", "start", "--", "--hostname", "127.0.0.1", "--port", String(port)];
  const child =
    process.platform === "win32"
      ? spawn(`npm ${args.join(" ")}`, {
          cwd: process.cwd(),
          env: process.env,
          shell: true,
          stdio: ["ignore", "pipe", "pipe"],
        })
      : spawn("npm", args, {
          cwd: process.cwd(),
          env: process.env,
          detached: true,
          stdio: ["ignore", "pipe", "pipe"],
        });
  const tail = { stdout: "", stderr: "" };
  const capture = (chunk, target) => {
    const next = (tail[target] + chunk.toString()).slice(-4000);
    tail[target] = next;
  };
  child.stdout.on("data", (chunk) => capture(chunk, "stdout"));
  child.stderr.on("data", (chunk) => capture(chunk, "stderr"));
  return { child, tail };
}

async function stopPreview(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }
  await Promise.race([once(child, "exit"), sleep(5_000)]).catch(() => {});
}

async function waitForServer(baseUrl, child, tail) {
  const deadline = Date.now() + baseTimeoutMs;
  let detail = "no response yet";
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`preview server exited with code ${child.exitCode} before becoming ready`);
    }
    try {
      const response = await fetch(`${baseUrl}/`, {
        redirect: "follow",
        signal: AbortSignal.timeout(3_000),
      });
      await response.body?.cancel().catch(() => {});
      if (response.ok) return;
      detail = `HTTP ${response.status}`;
    } catch (error) {
      detail = error instanceof Error ? error.message : String(error);
    }
    await sleep(250);
  }
  const logs = [tail.stdout.trim(), tail.stderr.trim()].filter(Boolean).join("\n");
  throw new Error(`timed out waiting for ${baseUrl} (last: ${detail})${logs ? `\n${logs}` : ""}`);
}

async function main() {
  const requestedPort = process.argv[2] ? Number(process.argv[2]) : await freePort();
  if (!Number.isInteger(requestedPort) || requestedPort < 1 || requestedPort > 65535) {
    throw new Error("Port must be an integer between 1 and 65535");
  }
  const baseUrl = `http://127.0.0.1:${requestedPort}`;
  const { child, tail } = startPreview(requestedPort);
  try {
    await waitForServer(baseUrl, child, tail);
    const response = await fetch(`${baseUrl}/api/demo?warm=1`, {
      redirect: "manual",
      signal: AbortSignal.timeout(30_000),
    });
    await response.body?.cancel().catch(() => {});
    if (!response.ok) {
      const logs = [tail.stdout.trim(), tail.stderr.trim()].filter(Boolean).join("\n");
      throw new Error(
        `GET /api/demo?warm=1 returned HTTP ${response.status}${logs ? `\n${logs}` : ""}`,
      );
    }
    const headers = response.headers.getSetCookie?.() ?? [response.headers.get("set-cookie") ?? ""];
    const match = headers.join("\n").match(/olantis_demo=([^;\s]+)/);
    const value = match?.[1];
    if (!value) {
      throw new Error("GET /api/demo?warm=1 did not set an olantis_demo cookie");
    }
    process.stdout.write(`::add-mask::${value}\n`);
    const entry = `PULSE_OLANTIS_DEMO_VALUE=${value}\n`;
    if (process.env.GITHUB_ENV) {
      appendFileSync(process.env.GITHUB_ENV, entry);
    } else {
      process.stdout.write(entry);
    }
    console.warn(`seeded demo session from ${baseUrl}/api/demo?warm=1`);
  } finally {
    await stopPreview(child);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
