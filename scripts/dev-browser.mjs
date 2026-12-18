// Drive either the local web app in a throwaway headless Chrome/Edge or an
// already-running Electron dev window (launched with `electron:dev -- --cdp`).
// Everything speaks the Chrome DevTools Protocol directly over Node's built-in
// WebSocket, so there is no Playwright dependency and no downloaded browser.
//
// Examples:
//   node scripts/dev-browser.mjs --demo --wait-for "[data-search-ready]" \
//     --fill "input[aria-label='Search portfolios and holdings']" VWRP \
//     --wait-for "[aria-label='Clear account search']" \
//     --screenshot .screenshots/search.png
//   node scripts/dev-browser.mjs --cdp 9222 --eval "location.href" --screenshot .screenshots/electron.png
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { findBrowserExecutable } from "./lib/browser-path.mjs";
import { BROWSER_USAGE, parseBrowserArgs } from "./lib/dev-browser-args.mjs";
import { DEMO_COOKIE, ensureDemoSession } from "./lib/demo-session.mjs";
import { killProcessTree } from "./lib/process-tree.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");

class CdpClient {
  constructor(webSocketUrl) {
    this.webSocketUrl = webSocketUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.socket = new WebSocket(this.webSocketUrl);
    await new Promise((resolve, reject) => {
      const socket = this.socket;
      const onOpen = () => {
        socket.removeEventListener("error", onError);
        resolve();
      };
      const onError = () => {
        socket.removeEventListener("open", onOpen);
        reject(new Error("Could not open the DevTools WebSocket."));
      };
      socket.addEventListener("open", onOpen, { once: true });
      socket.addEventListener("error", onError, { once: true });
    });
    this.socket.addEventListener("message", (event) => this.handleMessage(event));
    this.socket.addEventListener("close", () =>
      this.rejectPending(new Error("DevTools socket closed.")),
    );
    await this.send("Page.enable");
    await this.send("Runtime.enable");
    await this.send("Network.enable");
  }

  handleMessage(event) {
    let message;
    try {
      message = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (typeof message.id === "number") {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
      else pending.resolve(message.result);
      return;
    }
    if (typeof message.method !== "string") return;
    const listeners = this.listeners.get(message.method);
    if (!listeners) return;
    for (const listener of [...listeners]) listener(message.params);
  }

  rejectPending(error) {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  send(method, params = {}, timeoutMs = 30_000) {
    if (!this.socket) return Promise.reject(new Error("DevTools socket is not connected."));
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`DevTools ${method} timed out after ${timeoutMs}ms.`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, {
        method,
        resolve: (result) => {
          clearTimeout(timer);
          resolve(result);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) ?? new Set();
    listeners.add(listener);
    this.listeners.set(method, listeners);
    return () => listeners.delete(listener);
  }

  waitForEvent(method, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Timed out waiting for ${method}.`));
      }, timeoutMs);
      timer.unref?.();
      const off = this.on(method, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  close() {
    try {
      this.socket?.close();
    } catch {
      // Already closed.
    }
  }
}

function resolveTargetUrl(baseUrl, target) {
  if (/^https?:\/\//i.test(target)) return target;
  return new URL(target, `${baseUrl.replace(/\/$/, "")}/`).href;
}

async function listTargets(browserBase) {
  const response = await fetch(`${browserBase}/json/list`, { signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`CDP target list returned ${response.status}.`);
  return response.json();
}

function pickTarget(targets, match) {
  const pages = targets.filter(
    (target) => target.type === "page" && typeof target.webSocketDebuggerUrl === "string",
  );
  if (pages.length === 0) throw new Error("No debuggable page target is open.");
  if (match) {
    const matched = pages.find((target) =>
      `${target.url ?? ""} ${target.title ?? ""}`.includes(match),
    );
    if (!matched) {
      throw new Error(
        `No CDP page matches "${match}". Available pages: ${pages.map((target) => target.url).join(", ")}`,
      );
    }
    return matched;
  }
  // Electron exposes the local shell page (file://) and the remote app page;
  // prefer the app page so --cdp drives Olantis rather than the title bar.
  return pages.find((target) => /^https?:/.test(target.url ?? "")) ?? pages[0];
}

async function connectPage(cdp, match, timeoutMs) {
  const browserBase = /^\d+$/.test(cdp) ? `http://127.0.0.1:${cdp}` : cdp.replace(/\/+$/, "");
  const deadline = Date.now() + Math.min(timeoutMs, 15_000);
  let lastError;
  while (Date.now() < deadline) {
    try {
      const target = pickTarget(await listTargets(browserBase), match);
      const client = new CdpClient(target.webSocketDebuggerUrl);
      await client.connect();
      return { client, target, browserBase };
    } catch (error) {
      lastError = error;
      await delay(100);
    }
  }
  throw new Error(
    `Could not connect to CDP at ${browserBase}: ${lastError instanceof Error ? lastError.message : lastError}`,
  );
}

async function launchBrowser(options) {
  const executable = findBrowserExecutable();
  const profileDir = path.resolve(
    options.profile ?? path.join(repoRoot, ".dev", "browser-profile"),
  );
  if (options.freshProfile) rmSync(profileDir, { recursive: true, force: true });
  mkdirSync(profileDir, { recursive: true });
  const portFile = path.join(profileDir, "DevToolsActivePort");
  rmSync(portFile, { force: true });

  const child = spawn(
    executable,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDir}`,
      `--window-size=${options.width},${options.height}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--disable-extensions",
      "--disable-default-apps",
      "--disable-gpu",
      "--hide-scrollbars",
      "--mute-audio",
      // Keep the reusable profile small instead of letting the HTTP cache grow.
      "--disk-cache-size=52428800",
      "--media-cache-size=10485760",
      "about:blank",
    ],
    {
      stdio: ["ignore", "ignore", "pipe"],
      detached: process.platform !== "win32",
      windowsHide: true,
    },
  );
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-4000);
  });

  const deadline = Date.now() + 15_000;
  await waitForPortFile(child, portFile, deadline, () => stderr);
  const port = Number(readFileSync(portFile, "utf8").split(/\r?\n/, 1)[0]);
  if (!Number.isInteger(port) || port < 1) {
    killProcessTree(child);
    throw new Error("Browser wrote an invalid DevTools port.");
  }
  return { child, port };
}

async function waitForPortFile(child, portFile, deadline, readStderr) {
  while (!existsSync(portFile)) {
    if (child.exitCode !== null) {
      throw new Error(
        `Browser exited before DevTools started (code ${child.exitCode}).${readStderr() ? `\n${readStderr().trim()}` : ""}`,
      );
    }
    if (Date.now() > deadline) {
      killProcessTree(child);
      throw new Error(
        `Browser did not expose a DevTools port within 15s.${readStderr() ? `\n${readStderr().trim()}` : ""}`,
      );
    }
    await delay(50);
  }
  return undefined;
}

async function evaluate(client, expression, timeoutMs = 30_000) {
  const result = await client.send(
    "Runtime.evaluate",
    { expression, awaitPromise: true, returnByValue: true, userGesture: true },
    timeoutMs,
  );
  if (result.exceptionDetails) {
    const description =
      result.exceptionDetails.exception?.description ??
      result.exceptionDetails.text ??
      "Evaluation failed.";
    throw new Error(description);
  }
  return result.result?.value;
}

async function waitFor(client, expression, description, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate(client, expression, Math.min(timeoutMs, 5000))) return;
    await delay(100);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${description}.`);
}

async function setCookies(client, origin, cookies) {
  for (const cookie of cookies) {
    const result = await client.send("Network.setCookie", {
      name: cookie.name,
      value: cookie.value,
      url: `${origin}/`,
      path: "/",
      httpOnly: Boolean(cookie.httpOnly),
      sameSite: "Lax",
      secure: origin.startsWith("https:"),
    });
    if (result.success === false)
      throw new Error(`Could not set cookie "${cookie.name}" for ${origin}.`);
  }
}

async function navigate(client, url, timeoutMs) {
  const loaded = client.waitForEvent("Page.loadEventFired", timeoutMs);
  const result = await client.send("Page.navigate", { url }, timeoutMs);
  if (result.errorText) throw new Error(`Navigation to ${url} failed: ${result.errorText}`);
  try {
    await loaded;
  } catch {
    const readyState = await evaluate(client, "document.readyState");
    if (readyState !== "complete")
      throw new Error(`Navigation to ${url} did not finish loading within ${timeoutMs}ms.`);
  }
  await evaluate(
    client,
    "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
    timeoutMs,
  );
}

function clickScript(selector) {
  return `(() => {
    const selector = ${JSON.stringify(selector)};
    const element = document.querySelector(selector);
    if (!element) throw new Error("No element matches " + selector);
    element.scrollIntoView({ block: "center", inline: "center" });
    if (typeof element.focus === "function") element.focus({ preventScroll: true });
    element.click();
    return { tag: element.tagName, text: (element.innerText || element.getAttribute("aria-label") || "").slice(0, 80) };
  })()`;
}

function fillScript(selector, value) {
  return `(() => {
    const selector = ${JSON.stringify(selector)};
    const value = ${JSON.stringify(value)};
    const element = document.querySelector(selector);
    if (!element) throw new Error("No element matches " + selector);
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
    if (typeof element.focus === "function") element.focus({ preventScroll: true });
    if (descriptor && descriptor.set) descriptor.set.call(element, value);
    else element.value = value;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return element.value;
  })()`;
}

async function captureScreenshot(client, file, fullPage) {
  const resolved = path.resolve(file);
  mkdirSync(path.dirname(resolved), { recursive: true });
  const params = { format: "png", fromSurface: true, captureBeyondViewport: fullPage };
  if (fullPage) {
    const metrics = await client.send("Page.getLayoutMetrics");
    const size = metrics.cssContentSize ?? metrics.contentSize;
    if (size)
      params.clip = {
        x: 0,
        y: 0,
        width: Math.ceil(size.width),
        height: Math.ceil(size.height),
        scale: 1,
      };
  }
  const { data } = await client.send("Page.captureScreenshot", params);
  writeFileSync(resolved, Buffer.from(data, "base64"));
  return resolved;
}

async function main() {
  const options = parseBrowserArgs(process.argv.slice(2));
  if (options.help) {
    console.log(BROWSER_USAGE);
    return;
  }
  let browserChild;
  let client;
  try {
    let cdp = options.cdp;
    if (!cdp) {
      const launched = await launchBrowser(options);
      browserChild = launched.child;
      cdp = String(launched.port);
    }
    const connected = await connectPage(cdp, options.target, options.timeoutMs);
    client = connected.client;
    // An Electron window behind the terminal can stay occluded/throttled;
    // bringing its page forward lets idle callbacks and paints run normally.
    await client.send("Page.bringToFront").catch(() => undefined);

    const requested = options.url ?? (options.cdp ? null : options.demo ? "/dashboard" : "/");
    const targetUrl = requested ? resolveTargetUrl(options.baseUrl, requested) : null;
    const cookieOrigin = targetUrl
      ? new URL(targetUrl).origin
      : /^https?:/.test(connected.target.url ?? "")
        ? new URL(connected.target.url).origin
        : new URL(options.baseUrl).origin;

    if (!options.cdp || options.sizeExplicit) {
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: options.width,
        height: options.height,
        deviceScaleFactor: 1,
        mobile: false,
      });
    }

    const cookies = [...options.cookies];
    if (options.demo) {
      const token = await ensureDemoSession(options.baseUrl, {
        cacheFile: path.join(repoRoot, ".dev", "demo-session.json"),
        refresh: options.refreshDemo,
      });
      cookies.unshift({ name: DEMO_COOKIE, value: token, httpOnly: true });
    }
    if (cookies.length > 0) await setCookies(client, cookieOrigin, cookies);
    if (targetUrl) await navigate(client, targetUrl, options.timeoutMs);

    const evaluated = [];
    const screenshots = [];
    for (const action of options.actions) {
      switch (action.type) {
        case "waitFor":
          await waitFor(
            client,
            `Boolean(document.querySelector(${JSON.stringify(action.selector)}))`,
            `selector ${action.selector}`,
            options.timeoutMs,
          );
          break;
        case "waitText":
          await waitFor(
            client,
            `Boolean(document.body && document.body.innerText.includes(${JSON.stringify(action.text)}))`,
            `text ${JSON.stringify(action.text)}`,
            options.timeoutMs,
          );
          break;
        case "click":
          await evaluate(client, clickScript(action.selector), options.timeoutMs);
          break;
        case "fill":
          await evaluate(client, fillScript(action.selector, action.value), options.timeoutMs);
          break;
        case "eval": {
          const value = await evaluate(client, action.expression, options.timeoutMs);
          evaluated.push({ expression: action.expression, value });
          break;
        }
        case "screenshot": {
          const file = await captureScreenshot(client, action.file, options.fullPage);
          screenshots.push(file);
          break;
        }
        case "sleep":
          await delay(action.ms);
          break;
      }
    }

    const page = await evaluate(client, "({ href: location.href, title: document.title })");
    console.log(
      JSON.stringify({
        ok: true,
        target: connected.target.url,
        href: page?.href ?? null,
        title: page?.title ?? null,
        screenshots,
        evaluated,
      }),
    );
  } finally {
    client?.close();
    if (browserChild) killProcessTree(browserChild);
  }
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
const self = fileURLToPath(import.meta.url);
const isMain =
  process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
if (isMain) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
