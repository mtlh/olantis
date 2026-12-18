import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { ensureDemoSession } from "./lib/demo-session.mjs";
import { killProcessTree } from "./lib/process-tree.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");
const require = createRequire(import.meta.url);
const nextCli = require.resolve("next/dist/bin/next");
const electronDir = path.join(repoRoot, "electron");
const devDir = path.join(repoRoot, ".dev");

function hasFlag(argv, name) {
  return argv.includes(name);
}

function optionValue(argv, name) {
  const index = argv.indexOf(name);
  const prefix = `${name}=`;
  if (index === -1) {
    const inline = argv.find((arg) => arg.startsWith(prefix));
    return inline ? inline.slice(prefix.length) : null;
  }
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} needs a value.`);
  return value;
}

function optionalPort(argv, names, fallback) {
  for (const name of names) {
    const prefix = `${name}=`;
    const inline = argv.find((arg) => arg.startsWith(prefix));
    if (inline) return inline.slice(prefix.length);
    const index = argv.indexOf(name);
    if (index === -1) continue;
    const next = argv[index + 1];
    if (next && /^\d+$/.test(next)) return next;
    if (name === "--remote-debugging-port") throw new Error(`${name} needs a port number.`);
    return String(fallback);
  }
  return null;
}

function parsePort(raw, label) {
  if (raw === null) return null;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error(`${label} must be a port between 1 and 65535.`);
  return port;
}

const args = process.argv.slice(2);
if (hasFlag(args, "--help") || hasFlag(args, "-h")) {
  console.log(`Usage: node scripts/electron-dev.mjs [options]

Starts or reuses the local Next.js dev server on port 3000, then opens the
Electron shell with an isolated development profile under .dev/.

  --demo                    Sign in with the cached demo workspace session
  --refresh-demo            Mint a fresh demo session instead of reusing the cache
  --cdp [port]              Expose the app page over Chrome DevTools Protocol (default 9222)
  --port <port>             Local Next.js port (default 3000)
  --profile <dir>           Electron profile directory (default .dev/electron-profile)
  --fresh-profile           Wipe the Electron profile before launching
  --low-memory              Disable the GPU process (software compositing; less RAM)
  --smoke-test              Run the self-check and exit`);
  process.exit(0);
}

const smokeTest = hasFlag(args, "--smoke-test");
const demo = hasFlag(args, "--demo");
const refreshDemo = hasFlag(args, "--refresh-demo");
const freshProfile = hasFlag(args, "--fresh-profile");
const lowMemory = hasFlag(args, "--low-memory") || process.env.OLANTIS_DEV_LOW_MEMORY === "1";
const port = parsePort(
  optionValue(args, "--port") ?? process.env.OLANTIS_DEV_PORT ?? "3000",
  "--port",
);
const cdpPort = parsePort(optionalPort(args, ["--cdp", "--remote-debugging-port"], 9222), "--cdp");
const appUrl = `http://localhost:${port}`;
const profileDir = path.resolve(
  optionValue(args, "--profile") ??
    process.env.OLANTIS_ELECTRON_PROFILE ??
    path.join(devDir, "electron-profile"),
);

let nextServer;
let electronApp;
let shuttingDown = false;

function resolveElectronBinary() {
  try {
    const electronRequire = createRequire(path.join(electronDir, "package.json"));
    return electronRequire("electron");
  } catch {
    throw new Error(
      "Electron is not installed in electron/. Run `npm run dev:setup` or `npm --prefix electron ci`.",
    );
  }
}

async function serverReady() {
  for (const host of ["127.0.0.1", "localhost"]) {
    try {
      // A route with no page render: probing "/" used to compile the landing
      // page on every Electron launch even when the app only needed /dashboard.
      const response = await fetch(`http://${host}:${port}/api/version`, {
        cache: "no-store",
        signal: AbortSignal.timeout(1500),
      });
      if (response.ok) return true;
    } catch {
      // Not listening on this host yet.
    }
  }
  return false;
}

function stopChildren() {
  killProcessTree(electronApp);
  killProcessTree(nextServer);
}

process.once("exit", () => {
  // Best-effort backstop for unexpected throws; taskkill is synchronous.
  if (!shuttingDown) stopChildren();
});
process.once("SIGINT", () => {
  shuttingDown = true;
  stopChildren();
  process.exit(130);
});
process.once("SIGTERM", () => {
  shuttingDown = true;
  stopChildren();
  process.exit(143);
});

try {
  let ownsServer = false;
  let ready = await serverReady();
  if (ready) {
    console.log(`Using the existing Next.js server on localhost:${port}.`);
  } else {
    nextServer = spawn(
      process.execPath,
      [nextCli, "dev", "--hostname", "127.0.0.1", "--port", String(port)],
      {
        stdio: "inherit",
        cwd: repoRoot,
        detached: process.platform !== "win32",
        windowsHide: true,
        env: {
          ...process.env,
          NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED ?? "1",
        },
      },
    );
    ownsServer = true;
    nextServer.once("exit", (code) => {
      if (!shuttingDown && electronApp && electronApp.exitCode === null)
        killProcessTree(electronApp);
      if (!shuttingDown && code) process.exitCode = code;
    });

    for (let attempt = 0; attempt < 300; attempt += 1) {
      if (nextServer.exitCode !== null) {
        throw new Error(`Next.js exited before becoming ready (code ${nextServer.exitCode}).`);
      }
      if (await serverReady()) {
        ready = true;
        break;
      }
      await delay(200);
    }
  }

  if (!ready) throw new Error("Next.js did not become ready within 60 seconds.");

  mkdirSync(devDir, { recursive: true });
  if (freshProfile) rmSync(profileDir, { recursive: true, force: true });
  mkdirSync(profileDir, { recursive: true });

  const childEnv = {
    ...process.env,
    OLANTIS_ELECTRON_URL: appUrl,
    OLANTIS_ELECTRON_PROFILE: profileDir,
  };
  // Some terminals and coding agents export this; it turns Electron into plain
  // Node and the app never starts.
  delete childEnv.ELECTRON_RUN_AS_NODE;

  if (cdpPort !== null) {
    childEnv.OLANTIS_REMOTE_DEBUGGING_PORT = String(cdpPort);
    console.log(`Electron DevTools protocol on http://127.0.0.1:${cdpPort}/json/list (app page).`);
  }
  if (lowMemory) {
    childEnv.OLANTIS_DEV_LOW_MEMORY = "1";
    console.log("Low-memory dev mode: GPU compositing disabled.");
  }

  if (demo) {
    const token = await ensureDemoSession(appUrl, {
      cacheFile: path.join(devDir, "demo-session.json"),
      refresh: refreshDemo,
    });
    childEnv.OLANTIS_DEV_DEMO = "1";
    childEnv.OLANTIS_DEMO_COOKIE = token;
    console.log("Demo workspace session ready (cached under .dev/demo-session.json).");
  }

  const electronBinary = resolveElectronBinary();
  // cwd is the electron workspace, which is the app directory: "." tells
  // Electron to load that package.json's main (main.cjs). Passing "electron"
  // here resolved to electron/electron and never started at all.
  electronApp = spawn(electronBinary, [".", ...(smokeTest ? ["--smoke-test"] : [])], {
    stdio: "inherit",
    env: childEnv,
    cwd: electronDir,
  });

  const exitCode = await new Promise((resolve, reject) => {
    electronApp.once("error", reject);
    electronApp.once("exit", (code) => resolve(code ?? 0));
  });
  process.exitCode = exitCode;
  // Only the process that started Next.js may stop it; an existing server
  // belongs to whoever started it.
  if (ownsServer) {
    shuttingDown = true;
    killProcessTree(nextServer);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  shuttingDown = true;
  stopChildren();
}
