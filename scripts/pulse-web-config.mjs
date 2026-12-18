import { readFileSync, writeFileSync } from "node:fs";

// Build the web-only CI config from the canonical .pulse.json: drop the
// Electron probe (which cannot run on headless ubuntu) and point every web
// target at the local production preview origin. That makes the baseline and PR
// audits run entirely on the local stack and report local URLs instead of the
// canonical production ones. The committed .pulse.json stays untouched.
const source = process.argv[2] ?? ".pulse.json";
const out = process.argv[3] ?? ".pulse-web.json";
const base = parseBaseUrl(process.env.PULSE_BASE_URL ?? "http://127.0.0.1:4173");

function parseBaseUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`PULSE_BASE_URL "${value}" is not a valid URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("PULSE_BASE_URL must use http:// or https://");
  }
  if (parsed.pathname !== "/" || parsed.search.length > 0 || parsed.hash.length > 0) {
    throw new Error(
      `PULSE_BASE_URL must be a bare origin such as http://127.0.0.1:4173 (got "${value}")`,
    );
  }
  return parsed;
}

function localizeUrl(value) {
  if (typeof value !== "string") return value;
  let target;
  try {
    target = new URL(value);
  } catch {
    return value;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return value;
  target.protocol = base.protocol;
  target.host = base.host;
  return target.toString();
}

function localizeSameOriginUrl(value, sourceOrigin) {
  if (typeof value !== "string") return value;
  let target;
  try {
    target = new URL(value);
  } catch {
    return value;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return value;
  if (target.origin !== sourceOrigin) return value;
  return localizeUrl(value);
}

function localizeAction(action) {
  if (!action || typeof action !== "object" || typeof action.url !== "string") return action;
  const sourceOrigin = new URL(action.url).origin;
  const next = { ...action, url: localizeUrl(action.url) };
  if (
    action.expect &&
    typeof action.expect === "object" &&
    typeof action.expect.finalUrl === "string"
  ) {
    next.expect = {
      ...action.expect,
      finalUrl: localizeSameOriginUrl(action.expect.finalUrl, sourceOrigin),
    };
  }
  if (action.kind === "ui" && Array.isArray(action.steps)) {
    next.steps = action.steps.map((step) =>
      step && typeof step === "object" && step.action === "navigate" && typeof step.url === "string"
        ? { ...step, url: localizeSameOriginUrl(step.url, sourceOrigin) }
        : step,
    );
  }
  return next;
}

const config = JSON.parse(readFileSync(source, "utf8"));
if (Array.isArray(config.urls)) {
  config.urls = config.urls.map(localizeUrl);
}
if (Array.isArray(config.actions)) {
  config.actions = config.actions.filter((action) => action?.kind !== "probe").map(localizeAction);
}
writeFileSync(out, `${JSON.stringify(config, null, 2)}\n`);
console.warn(`wrote ${out} (web targets localized to ${base.origin}; probe actions removed)`);
