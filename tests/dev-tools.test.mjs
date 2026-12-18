import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { findBrowserExecutable } from "../scripts/lib/browser-path.mjs";
import { parseBrowserArgs } from "../scripts/lib/dev-browser-args.mjs";
import {
  parseSetCookie,
  readDemoCache,
  writeDemoCache,
  ensureDemoSession,
} from "../scripts/lib/demo-session.mjs";
import { killProcessTree, taskkillArgs } from "../scripts/lib/process-tree.mjs";
import { directorySize } from "../scripts/dev-clean.mjs";
import {
  copyTreeWithHardlinks,
  findMatchingDependencySource,
  hashFile,
  parseWorktreeList,
} from "../scripts/dev-setup.mjs";

const require = createRequire(import.meta.url);
const {
  applyDevSwitches,
  devDemoCookie,
  installDevDemoCookie,
} = require("../electron/dev-support.cjs");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

function withTempDir(callback) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "olantis-dev-test-"));
  try {
    const result = callback(dir);
    if (result && typeof result.then === "function") {
      return result.finally(() => rmSync(dir, { recursive: true, force: true }));
    }
    rmSync(dir, { recursive: true, force: true });
    return result;
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

test("set-cookie parsing finds the demo cookie among attributes and other cookies", () => {
  const headers = {
    getSetCookie: () => [
      "other=1; Path=/",
      "olantis_demo=s_abc.sig; HttpOnly; Path=/; SameSite=Lax",
    ],
  };
  assert.equal(parseSetCookie(headers), "s_abc.sig");
  assert.equal(parseSetCookie({ get: () => "olantis_demo=from-get; Path=/" }), "from-get");
  assert.equal(parseSetCookie({ getSetCookie: () => ["olantis_demo=; Path=/"] }), null);
  assert.equal(parseSetCookie({ getSetCookie: () => [] }), null);
});

test("the demo session cache is reused instead of minting a new tenant each run", () =>
  withTempDir(async (dir) => {
    const cacheFile = path.join(dir, "demo-session.json");
    const origin = "http://localhost:3000";
    writeDemoCache(cacheFile, { origin, cookie: "s_old.sig", now: 1_000 });
    assert.equal(readDemoCache(cacheFile, origin, { now: 2_000 }), "s_old.sig");
    assert.equal(readDemoCache(cacheFile, "http://127.0.0.1:3000", { now: 2_000 }), null);
    assert.equal(readDemoCache(cacheFile, origin, { now: 1_000 + 13 * 60 * 60 * 1000 }), null);

    let fetchCalls = 0;
    const fresh = await ensureDemoSession(origin, {
      cacheFile,
      now: 2_000,
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error("cache hit must not touch the network");
      },
    });
    assert.equal(fresh, "s_old.sig");
    assert.equal(fetchCalls, 0);

    let sentCookie = null;
    const refreshed = await ensureDemoSession(origin, {
      cacheFile: path.join(dir, "new.json"),
      fetchImpl: async (_url, init) => {
        sentCookie = init.headers.Cookie ?? null;
        return {
          ok: true,
          status: 200,
          headers: { getSetCookie: () => ["olantis_demo=s_new.sig; Path=/"] },
        };
      },
    });
    assert.equal(refreshed, "s_new.sig");
    assert.equal(sentCookie, null);
    assert.equal(readDemoCache(path.join(dir, "new.json"), origin), "s_new.sig");

    writeDemoCache(path.join(dir, "refresh.json"), { origin, cookie: "s_old.sig", now: 1_000 });
    const rotate = await ensureDemoSession(origin, {
      cacheFile: path.join(dir, "refresh.json"),
      refresh: true,
      now: 2_000,
      fetchImpl: async (_url, init) => {
        sentCookie = init.headers.Cookie ?? null;
        return {
          ok: true,
          status: 200,
          headers: { getSetCookie: () => ["olantis_demo=s_next.sig; Path=/"] },
        };
      },
    });
    assert.equal(rotate, "s_next.sig");
    assert.equal(sentCookie, "olantis_demo=s_old.sig");
  }));

test("rate limiting or a server error falls back to an existing demo cookie", () =>
  withTempDir(async (dir) => {
    const cacheFile = path.join(dir, "demo-session.json");
    const origin = "http://localhost:3000";
    writeDemoCache(cacheFile, { origin, cookie: "s_kept.sig", now: 1_000 });
    const token = await ensureDemoSession(origin, {
      cacheFile,
      now: 1_000 + 13 * 60 * 60 * 1000,
      fetchImpl: async () => ({ ok: false, status: 429, headers: { getSetCookie: () => [] } }),
    });
    assert.equal(token, "s_kept.sig");

    await assert.rejects(
      ensureDemoSession(origin, {
        cacheFile: path.join(dir, "missing.json"),
        fetchImpl: async () => ({ ok: false, status: 500, headers: { getSetCookie: () => [] } }),
      }),
      /Could not create a demo session/,
    );
  }));

test("dev-browser parses ordered actions and options", () => {
  const options = parseBrowserArgs(
    [
      "--demo",
      "--base-url",
      "http://127.0.0.1:3001",
      "--size",
      "390x844",
      "--wait-for",
      "[data-ready]",
      "--fill",
      "input[name=q]",
      "VWRP",
      "--click",
      "button[type=submit]",
      "--eval",
      "document.title",
      "--screenshot",
      ".screenshots/out.png",
      "--cdp",
    ],
    {},
  );
  assert.equal(options.demo, true);
  assert.equal(options.baseUrl, "http://127.0.0.1:3001");
  assert.equal(options.width, 390);
  assert.equal(options.height, 844);
  assert.equal(options.sizeExplicit, true);
  assert.equal(options.cdp, "9222");
  assert.deepEqual(
    options.actions.map((action) => action.type),
    ["waitFor", "fill", "click", "eval", "screenshot"],
  );
  assert.deepEqual(options.actions[1], { type: "fill", selector: "input[name=q]", value: "VWRP" });
  assert.equal(parseBrowserArgs(["--cdp=9333", "--cookie", "a=b=c"], {}).cdp, "9333");
  assert.deepEqual(parseBrowserArgs(["--cookie", "a=b=c"], {}).cookies, [
    { name: "a", value: "b=c" },
  ]);
  assert.throws(() => parseBrowserArgs(["--unknown"], {}), /Unknown option/);
  assert.throws(() => parseBrowserArgs(["--size", "wide"], {}), /Invalid size/);
});

test("browser lookup prefers explicit paths and falls back across installed browsers", () => {
  assert.equal(
    findBrowserExecutable({
      platform: "win32",
      env: { CHROME_PATH: "C:\\custom\\chrome.exe", ProgramFiles: "C:\\Program Files" },
      exists: (candidate) => candidate === "C:\\custom\\chrome.exe",
    }),
    "C:\\custom\\chrome.exe",
  );
  const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  assert.equal(
    findBrowserExecutable({
      platform: "win32",
      env: {},
      exists: (candidate) => candidate === edge,
    }),
    edge,
  );
  assert.throws(
    () => findBrowserExecutable({ platform: "linux", env: {}, exists: () => false }),
    /No Chrome or Edge/,
  );
});

test("process-tree cleanup kills the whole child tree on Windows and POSIX", () => {
  assert.deepEqual(taskkillArgs(123), ["/pid", "123", "/T", "/F"]);
  const calls = [];
  const child = { pid: 456, exitCode: null, kill: (signal) => calls.push(["signal", signal]) };
  assert.equal(
    killProcessTree(child, {
      platform: "win32",
      spawn: (command, args) => calls.push([command, args]),
    }),
    true,
  );
  assert.deepEqual(calls, [["taskkill", ["/pid", "456", "/T", "/F"]]]);

  const posixCalls = [];
  assert.equal(
    killProcessTree(
      { pid: 789, exitCode: null, kill: (signal) => posixCalls.push(["child", signal]) },
      {
        platform: "linux",
        kill: (pid, signal) => posixCalls.push(["group", pid, signal]),
      },
    ),
    true,
  );
  assert.deepEqual(posixCalls, [
    ["group", -789, "SIGKILL"],
    ["child", "SIGKILL"],
  ]);
  assert.equal(killProcessTree({ pid: 1, exitCode: 0 }, { platform: "win32" }), false);
});

test("dependency setup hardlinks matching trees and falls back to copying", () =>
  withTempDir((dir) => {
    const source = path.join(dir, "source");
    const target = path.join(dir, "target");
    mkdirSync(path.join(source, "pkg", "nested"), { recursive: true });
    writeFileSync(path.join(source, "index.js"), "export const x = 1;\n");
    writeFileSync(path.join(source, "pkg", "nested", "data.txt"), "hello");
    const stats = copyTreeWithHardlinks(source, target);
    assert.equal(stats.files, 2);
    assert.equal(stats.linked + stats.copied, 2);
    assert.equal(readFileSync(path.join(target, "index.js"), "utf8"), "export const x = 1;\n");
    assert.equal(readFileSync(path.join(target, "pkg", "nested", "data.txt"), "utf8"), "hello");

    const fallbackTarget = path.join(dir, "fallback");
    const copied = copyTreeWithHardlinks(source, fallbackTarget, {
      link: () => {
        throw new Error("EXDEV");
      },
      copy: copyFileSync,
    });
    assert.equal(copied.linked, 0);
    assert.equal(copied.copied, 2);
    assert.equal(
      readFileSync(path.join(fallbackTarget, "index.js"), "utf8"),
      "export const x = 1;\n",
    );
  }));

test("dependency setup only links from a checkout with a matching lockfile", () =>
  withTempDir((dir) => {
    const current = path.join(dir, "current");
    const stale = path.join(dir, "stale");
    const match = path.join(dir, "match");
    for (const checkout of [current, stale, match]) {
      mkdirSync(path.join(checkout, "node_modules"), { recursive: true });
      mkdirSync(path.join(checkout, "electron"), { recursive: true });
    }
    writeFileSync(path.join(current, "package-lock.json"), '{"lockfileVersion":3,"current":true}');
    writeFileSync(path.join(stale, "package-lock.json"), '{"lockfileVersion":3,"current":false}');
    writeFileSync(path.join(match, "package-lock.json"), '{"lockfileVersion":3,"current":true}');
    assert.equal(
      hashFile(path.join(match, "package-lock.json")),
      hashFile(path.join(current, "package-lock.json")),
    );
    assert.equal(
      findMatchingDependencySource({
        repoRoot: current,
        dependencyRel: "node_modules",
        lockRel: "package-lock.json",
        candidates: [current, stale, match],
      }),
      path.join(match, "node_modules"),
    );
    assert.equal(
      findMatchingDependencySource({
        repoRoot: current,
        dependencyRel: "electron/node_modules",
        lockRel: "electron/package-lock.json",
        candidates: [match],
      }),
      null,
    );
    assert.deepEqual(
      parseWorktreeList("worktree C:/a\nHEAD abc\n\nworktree C:/b c\nbranch refs/heads/x\n"),
      ["C:/a", "C:/b c"],
    );
  }));

test("dev-clean reports repo-local scratch size", () =>
  withTempDir((dir) => {
    mkdirSync(path.join(dir, "profile"), { recursive: true });
    writeFileSync(path.join(dir, "profile", "state.json"), "x".repeat(100));
    writeFileSync(path.join(dir, "demo-session.json"), "y".repeat(50));
    assert.equal(directorySize(dir), 150);
    assert.equal(directorySize(path.join(dir, "missing")), 0);
  }));

test("Electron dev switches are inert in packaged builds and validated in dev", () => {
  const switches = [];
  const commandLine = { appendSwitch: (name, value) => switches.push([name, value]) };
  assert.equal(
    applyDevSwitches({
      commandLine,
      isPackaged: true,
      env: { OLANTIS_REMOTE_DEBUGGING_PORT: "9222", OLANTIS_DEV_LOW_MEMORY: "1" },
    }),
    null,
  );
  assert.deepEqual(switches, []);
  assert.equal(
    applyDevSwitches({
      commandLine,
      isPackaged: false,
      env: { OLANTIS_REMOTE_DEBUGGING_PORT: "70000" },
    }),
    null,
  );
  assert.deepEqual(
    applyDevSwitches({
      commandLine,
      isPackaged: false,
      env: { OLANTIS_REMOTE_DEBUGGING_PORT: "9222" },
    }),
    { port: 9222, lowMemory: false },
  );
  assert.deepEqual(switches, [
    ["remote-debugging-port", "9222"],
    ["remote-allow-origins", "*"],
  ]);
  switches.length = 0;
  assert.deepEqual(
    applyDevSwitches({ commandLine, isPackaged: false, env: { OLANTIS_DEV_LOW_MEMORY: "1" } }),
    { port: null, lowMemory: true },
  );
  assert.deepEqual(switches, [["disable-gpu", undefined]]);
});

test("Electron dev demo cookies are injected only for unpackaged --demo runs", async () => {
  assert.equal(
    devDemoCookie({ isPackaged: true, env: { OLANTIS_DEV_DEMO: "1", OLANTIS_DEMO_COOKIE: "tok" } }),
    null,
  );
  assert.equal(
    devDemoCookie({
      isPackaged: false,
      env: { OLANTIS_DEV_DEMO: "0", OLANTIS_DEMO_COOKIE: "tok" },
    }),
    null,
  );
  assert.equal(
    devDemoCookie({
      isPackaged: false,
      env: { OLANTIS_DEV_DEMO: "1", OLANTIS_DEMO_COOKIE: "tok" },
    }),
    "tok",
  );

  let saved = null;
  const session = {
    defaultSession: {
      cookies: {
        set: async (details) => {
          saved = details;
        },
      },
    },
  };
  const installed = await installDevDemoCookie({
    session,
    appUrl: "http://localhost:3000",
    isPackaged: false,
    env: { OLANTIS_DEV_DEMO: "1", OLANTIS_DEMO_COOKIE: "s_token.sig" },
  });
  assert.equal(installed, true);
  assert.deepEqual(saved, {
    url: "http://localhost:3000",
    name: "olantis_demo",
    value: "s_token.sig",
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: false,
  });
  assert.equal(
    await installDevDemoCookie({
      session,
      appUrl: "https://olantis.vercel.app",
      isPackaged: false,
      env: { OLANTIS_DEV_DEMO: "1", OLANTIS_DEMO_COOKIE: "s_token.sig" },
    }),
    true,
  );
  assert.equal(saved.secure, true);
  assert.equal(
    await installDevDemoCookie({
      session,
      appUrl: "http://localhost:3000",
      isPackaged: true,
      env: { OLANTIS_DEV_DEMO: "1", OLANTIS_DEMO_COOKIE: "s_token.sig" },
    }),
    false,
  );
});

test("the dev harness is wired into the desktop shell and scripts", () => {
  const main = read("electron/main.cjs");
  const electronDev = read("scripts/electron-dev.mjs");
  const browser = read("scripts/dev-browser.mjs");

  assert.match(main, /require\("\.\/dev-support\.cjs"\)/);
  assert.match(main, /applyDevSwitches\(\{[\s\S]*?app\.commandLine[\s\S]*?app\.whenReady/);
  assert.match(
    main,
    /app\.whenReady\(\)\.then\(async \(\) => \{[\s\S]*installDevDemoCookie[\s\S]*const entryUrl = homeUrlWithTimeout\(\)/,
  );

  // electron-dev: reuse/probe the lightweight route, isolate the profile, and
  // clean up the whole Next process tree when Electron closes.
  assert.match(electronDev, /\/api\/version/);
  assert.doesNotMatch(electronDev, /fetch\(appUrl\)/);
  assert.match(electronDev, /killProcessTree\(nextServer\)/);
  assert.match(electronDev, /ensureDemoSession\(appUrl/);
  assert.match(electronDev, /OLANTIS_ELECTRON_PROFILE: profileDir/);
  assert.match(electronDev, /delete childEnv\.ELECTRON_RUN_AS_NODE/);
  assert.match(electronDev, /path\.join\(devDir, "electron-profile"\)/);

  // dev-browser drives the real page over CDP and signs in through the cookie,
  // rather than downloading a second browser or leaving profiles in temp.
  assert.match(browser, /Network\.setCookie/);
  assert.match(browser, /Page\.captureScreenshot/);
  assert.match(browser, /Runtime\.evaluate/);
  assert.match(browser, /findBrowserExecutable/);
  assert.match(browser, /killProcessTree\(browserChild\)/);
  assert.match(browser, /path\.join\(repoRoot, "\.dev", "browser-profile"\)/);
});
