import { existsSync, readFileSync, writeFileSync } from "node:fs";

// Rewrite a downloaded CI baseline recorded with canonical production URLs so
// its page/API/action target origins match the local preview origin used by
// the derived .pulse-web.json. Both CI workflows call this after downloading
// the previous master artifact; once master records a baseline with local URLs
// this is a harmless no-op.
const file = process.argv[2] ?? ".pulse/baseline.json";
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

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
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
  if (target.origin === base.origin) return value;
  target.protocol = base.protocol;
  target.host = base.host;
  return target.toString();
}

function keyTarget(key, prefix) {
  if (!key.startsWith(prefix)) return undefined;
  return key.slice(prefix.length);
}

function localizePageResults(results) {
  const next = {};
  for (const [key, entry] of Object.entries(results)) {
    if (!isRecord(entry)) {
      next[key] = entry;
      continue;
    }
    const separator = key.indexOf("::");
    const keyPreset = separator >= 0 ? key.slice(0, separator) : undefined;
    const keyUrl = separator >= 0 ? key.slice(separator + 2) : undefined;
    const preset = typeof entry.preset === "string" ? entry.preset : keyPreset;
    const rawUrl = typeof entry.url === "string" ? entry.url : keyUrl;
    const url = localizeUrl(rawUrl);
    const localized = { ...entry };
    if (typeof url === "string") localized.url = url;
    if (typeof entry.finalUrl === "string") localized.finalUrl = localizeUrl(entry.finalUrl);
    const nextKey =
      typeof preset === "string" && typeof url === "string" ? `${preset}::${url}` : key;
    next[nextKey] = localized;
  }
  return next;
}

function localizeActionResults(results) {
  const next = {};
  for (const [key, entry] of Object.entries(results)) {
    if (!isRecord(entry) || typeof entry.url !== "string") {
      next[key] = entry;
      continue;
    }
    next[key] = { ...entry, url: localizeUrl(entry.url) };
  }
  return next;
}

function localizeApiResults(results) {
  const next = {};
  for (const [key, entry] of Object.entries(results)) {
    if (!isRecord(entry)) {
      next[key] = entry;
      continue;
    }
    const remainder = keyTarget(key, "api::");
    const separator = remainder?.indexOf("::") ?? -1;
    const keyUrl = remainder && separator >= 0 ? remainder.slice(separator + 2) : undefined;
    const rawUrl = typeof entry.url === "string" ? entry.url : keyUrl;
    const url = localizeUrl(rawUrl);
    const method = typeof entry.method === "string" ? entry.method : remainder?.slice(0, separator);
    const localized = { ...entry };
    if (typeof url === "string") localized.url = url;
    const nextKey =
      typeof method === "string" && typeof url === "string" ? `api::${method}::${url}` : key;
    next[nextKey] = localized;
  }
  return next;
}

function main() {
  if (!existsSync(file)) {
    console.warn(`no baseline at ${file}; nothing to localize`);
    return;
  }
  const baseline = JSON.parse(readFileSync(file, "utf8"));
  if (!isRecord(baseline)) throw new Error(`Unsupported baseline format in ${file}`);
  const before = JSON.stringify(baseline);
  if (isRecord(baseline.results)) baseline.results = localizePageResults(baseline.results);
  if (isRecord(baseline.actionResults))
    baseline.actionResults = localizeActionResults(baseline.actionResults);
  if (isRecord(baseline.apiResults)) baseline.apiResults = localizeApiResults(baseline.apiResults);
  if (JSON.stringify(baseline) === before) {
    console.warn(`baseline ${file} already targets ${base.origin}`);
    return;
  }
  writeFileSync(file, `${JSON.stringify(baseline, null, 2)}\n`);
  console.warn(`localized baseline ${file} to ${base.origin}`);
}

main();
