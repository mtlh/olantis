// Development-only affordances used by scripts/electron-dev.mjs. Every helper
// is inert in a packaged build: a shipped app cannot be steered into remote
// debugging or a demo session by environment variables.

function devRemoteDebuggingPort({ isPackaged, env = process.env }) {
  if (isPackaged) return null;
  const raw =
    typeof env.OLANTIS_REMOTE_DEBUGGING_PORT === "string"
      ? env.OLANTIS_REMOTE_DEBUGGING_PORT.trim()
      : "";
  if (!/^\d+$/.test(raw)) return null;
  const port = Number(raw);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : null;
}

function devLowMemory({ isPackaged, env = process.env }) {
  return !isPackaged && env.OLANTIS_DEV_LOW_MEMORY === "1";
}

function applyDevSwitches({ commandLine, isPackaged, env = process.env } = {}) {
  const port = devRemoteDebuggingPort({ isPackaged, env });
  const lowMemory = Boolean(devLowMemory({ isPackaged, env }));
  if (port === null && !lowMemory) return null;
  if (port !== null) {
    commandLine.appendSwitch("remote-debugging-port", String(port));
    // Node/Playwright CDP clients do not send a browser Origin; Chromium
    // rejects devtools WebSockets from origins it does not recognise unless
    // allowed. The port is only opened for an explicit dev flag.
    commandLine.appendSwitch("remote-allow-origins", "*");
  }
  if (lowMemory) {
    // Dev automation does not need hardware acceleration. Software compositing
    // keeps the same pixels while trimming the GPU process's memory footprint.
    commandLine.appendSwitch("disable-gpu");
  }
  return { port, lowMemory };
}

function devDemoCookie({ isPackaged, env = process.env }) {
  if (isPackaged) return null;
  if (env.OLANTIS_DEV_DEMO !== "1") return null;
  const value = typeof env.OLANTIS_DEMO_COOKIE === "string" ? env.OLANTIS_DEMO_COOKIE.trim() : "";
  return value.length > 0 ? value : null;
}

async function installDevDemoCookie({ session, appUrl, isPackaged, env = process.env } = {}) {
  const value = devDemoCookie({ isPackaged, env });
  if (!value || !session?.defaultSession?.cookies) return false;
  const url = new URL(appUrl);
  await session.defaultSession.cookies.set({
    url: url.origin,
    name: "olantis_demo",
    value,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: url.protocol === "https:",
  });
  return true;
}

module.exports = {
  applyDevSwitches,
  devDemoCookie,
  devLowMemory,
  devRemoteDebuggingPort,
  installDevDemoCookie,
};
