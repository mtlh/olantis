"use strict";

const { randomBytes } = process.getBuiltinModule("node:crypto");
const { gzipSync } = process.getBuiltinModule("node:zlib");

/**
 * Opt-in OTLP/HTTP JSON tracing for the Electron main process.
 *
 * The desktop shell has no OpenTelemetry dependency of its own: this is a tiny
 * self-contained span emitter that stays completely dormant unless
 * OTEL_EXPORTER_OTLP_TRACES_ENDPOINT is set in the process environment. It
 * follows the same privacy rules as the Next.js server instrumentation:
 * attribute allowlist, URL/query stripping, no events or status messages.
 */

const DEFAULT_SERVICE_NAME = "olantis-desktop";
const MAX_ATTRIBUTE_LENGTH = 512;
const MAX_SPAN_NAME_LENGTH = 256;
const SAFE_RESOURCE_KEYS = new Set([
  "service.name",
  "service.version",
  "deployment.environment",
  "deployment.environment.name",
]);
const SAFE_ATTRIBUTE_KEYS = new Set([
  "olantis.provider",
  "olantis.operation",
  "olantis.component",
  "olantis.outcome",
  "electron.version",
  "electron.packaged",
  "electron.platform",
  "ipc.channel",
  "http.request.method",
  "http.response.status_code",
  "http.status_code",
  "http.route",
  "http.target",
  "http.url",
  "server.address",
  "error.type",
]);
const URL_ATTRIBUTE_KEYS = new Set(["http.url", "http.target", "http.route"]);
const URL_IN_TEXT = /https?:\/\/[^\s"'<>]+/gi;

function stripQueryAndFragment(value) {
  let end = value.length;
  const query = value.indexOf("?");
  const hash = value.indexOf("#");
  if (query >= 0 && query < end) end = query;
  if (hash >= 0 && hash < end) end = hash;
  return value.slice(0, end);
}

function sanitizeUrlValue(value) {
  const trimmed = String(value).trim();
  try {
    const url = new URL(trimmed);
    if (url.host) return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    /* not an absolute URL */
  }
  return stripQueryAndFragment(trimmed);
}

function sanitizeText(value) {
  const withSafeUrls = String(value).replace(URL_IN_TEXT, (match) => sanitizeUrlValue(match));
  return stripQueryAndFragment(withSafeUrls);
}

function truncate(value, max) {
  return value.length > max ? value.slice(0, max) : value;
}

function sanitizeSpanName(name) {
  const safe = truncate(sanitizeText(name), MAX_SPAN_NAME_LENGTH).trim();
  return safe || "(unnamed)";
}

function sanitizeAttributes(attributes) {
  const safe = {};
  if (!attributes || typeof attributes !== "object") return safe;
  let count = 0;
  for (const [key, value] of Object.entries(attributes)) {
    if (count >= 32) break;
    if (!SAFE_ATTRIBUTE_KEYS.has(key)) continue;
    if (typeof value === "string") {
      let text = URL_ATTRIBUTE_KEYS.has(key) ? sanitizeUrlValue(value) : sanitizeText(value);
      if (key === "http.target" || key === "http.route") text = stripQueryAndFragment(text);
      safe[key] = truncate(text, MAX_ATTRIBUTE_LENGTH);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      safe[key] = value;
    } else if (typeof value === "boolean") {
      safe[key] = value;
    }
    if (Object.prototype.hasOwnProperty.call(safe, key)) count += 1;
  }
  return safe;
}

function parseKeyValueList(raw) {
  const out = {};
  if (!raw) return out;
  for (const part of String(raw).split(",")) {
    const entry = part.trim();
    if (!entry) continue;
    const eq = entry.indexOf("=");
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).trim();
    const value = entry.slice(eq + 1).trim();
    if (key && value) out[key] = value;
  }
  return out;
}

function parseHeaders(env) {
  const merged = {};
  for (const raw of [env.OTEL_EXPORTER_OTLP_HEADERS, env.OTEL_EXPORTER_OTLP_TRACES_HEADERS]) {
    for (const [key, value] of Object.entries(parseKeyValueList(raw))) {
      merged[key.toLowerCase()] = { key, value };
    }
  }
  const headers = {};
  for (const { key, value } of Object.values(merged)) headers[key] = value;
  return headers;
}

function buildConfig(env = process.env) {
  const endpoint = (env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || "").trim();
  if (!endpoint) return null;
  if ((env.OTEL_SDK_DISABLED || "").trim().toLowerCase() === "true") return null;
  const protocol = (env.OTEL_EXPORTER_OTLP_PROTOCOL || "http/json").trim().toLowerCase();
  if (protocol !== "http/json") return null;
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;

  const parsedAttrs = parseKeyValueList(env.OTEL_RESOURCE_ATTRIBUTES);
  const resourceAttributes = {};
  for (const [key, value] of Object.entries(parsedAttrs)) {
    if (SAFE_RESOURCE_KEYS.has(key)) resourceAttributes[key] = value;
  }
  if (!resourceAttributes["service.name"]) {
    resourceAttributes["service.name"] =
      (env.OTEL_SERVICE_NAME || "").trim() || DEFAULT_SERVICE_NAME;
  }
  if (!resourceAttributes["deployment.environment"])
    resourceAttributes["deployment.environment"] = "desktop";
  const compression = (
    env.OTEL_EXPORTER_OTLP_TRACES_COMPRESSION ||
    env.OTEL_EXPORTER_OTLP_COMPRESSION ||
    "none"
  )
    .trim()
    .toLowerCase();
  return {
    endpoint,
    headers: parseHeaders(env),
    compression: compression === "gzip" ? "gzip" : "none",
    resourceAttributes,
    serviceVersion: resourceAttributes["service.version"] || null,
  };
}

function toOtlpAttributes(attributes) {
  return Object.entries(attributes).map(([key, value]) => {
    if (typeof value === "boolean") return { key, value: { boolValue: value } };
    if (typeof value === "number") {
      return Number.isInteger(value)
        ? { key, value: { intValue: String(value) } }
        : { key, value: { doubleValue: value } };
    }
    return { key, value: { stringValue: String(value) } };
  });
}

function buildOtlpPayload(spans, config, scopeVersion) {
  const spansJson = spans.map((span) => {
    const json = {
      traceId: span.traceId,
      spanId: span.spanId,
      name: span.name,
      kind: span.kind,
      startTimeUnixNano: String(span.startTime),
      endTimeUnixNano: String(span.endTime),
      attributes: toOtlpAttributes(span.attributes),
      status: { code: span.statusCode },
    };
    if (span.parentSpanId) json.parentSpanId = span.parentSpanId;
    return json;
  });
  return {
    resourceSpans: [
      {
        resource: { attributes: toOtlpAttributes(config.resourceAttributes) },
        scopeSpans: [
          {
            scope: {
              name: "olantis-electron",
              ...(scopeVersion ? { version: scopeVersion } : {}),
            },
            spans: spansJson,
          },
        ],
      },
    ],
  };
}

function randomHex(bytes) {
  return randomBytes(bytes).toString("hex");
}

function createTelemetry(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const appVersion = options.appVersion || null;
  const config = buildConfig(env);
  if (!config) {
    const noopSpan = { traceId: "", spanId: "", parentSpanId: "", end: () => {} };
    return {
      enabled: false,
      startSpan: () => noopSpan,
      endSpan: () => {},
      withSpan: async (_name, _attrs, fn) => fn(),
      flush: async () => {},
      shutdown: async () => {},
    };
  }

  const epochOffsetNs = BigInt(Date.now()) * 1_000_000n - process.hrtime.bigint();
  const nowNs = () => epochOffsetNs + process.hrtime.bigint();
  const queue = [];
  const pending = [];
  let timer = null;

  async function sendBatch(batch) {
    if (!batch.length) return;
    if (typeof fetchImpl !== "function") return;
    try {
      const json = JSON.stringify(buildOtlpPayload(batch, config, appVersion));
      const body = config.compression === "gzip" ? gzipSync(Buffer.from(json, "utf8")) : json;
      const headers = {
        ...config.headers,
        "Content-Type": "application/json",
        ...(config.compression === "gzip" ? { "Content-Encoding": "gzip" } : {}),
      };
      const response = await fetchImpl(config.endpoint, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) console.warn(`[telemetry] pulse-trace ingest returned ${response.status}`);
    } catch (error) {
      console.warn(
        "[telemetry] export failed:",
        error instanceof Error ? error.message.slice(0, 200) : "unknown error",
      );
    }
  }

  function scheduleFlush() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      const batch = queue.splice(0, queue.length);
      if (batch.length) {
        const job = sendBatch(batch).finally(() => {
          const index = pending.indexOf(job);
          if (index >= 0) pending.splice(index, 1);
        });
        pending.push(job);
      }
    }, 50);
    timer.unref?.();
  }

  function makeSpan(name, attributes, parent) {
    const traceId = parent && parent.traceId ? parent.traceId : randomHex(16);
    const spanId = randomHex(8);
    const startTime = nowNs();
    const safeAttrs = sanitizeAttributes(attributes);
    const span = {
      traceId,
      spanId,
      parentSpanId: parent && parent.spanId ? parent.spanId : "",
      name: sanitizeSpanName(name),
      kind: 1,
      startTime,
      endTime: startTime,
      attributes: safeAttrs,
      statusCode: 0,
      ended: false,
    };
    return span;
  }

  function endSpan(span, extraAttributes, statusCode = 0) {
    if (!span || span.ended) return;
    span.ended = true;
    span.endTime = nowNs();
    if (extraAttributes) Object.assign(span.attributes, sanitizeAttributes(extraAttributes));
    span.statusCode = statusCode === 2 ? 2 : statusCode === 1 ? 1 : 0;
    queue.push(span);
    scheduleFlush();
  }

  async function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const batch = queue.splice(0, queue.length);
    if (batch.length) await sendBatch(batch);
    if (pending.length) await Promise.all(pending.slice());
  }

  async function shutdown() {
    await flush();
  }

  async function withSpan(name, attributes, fn, parent) {
    const span = makeSpan(name, attributes, parent);
    try {
      const result = await fn(span);
      endSpan(span, { "olantis.outcome": "ok" });
      return result;
    } catch (error) {
      endSpan(
        span,
        { "olantis.outcome": "error", "error.type": error instanceof Error ? error.name : "Error" },
        2,
      );
      throw error;
    }
  }

  return { enabled: true, startSpan: makeSpan, endSpan, withSpan, flush, shutdown };
}

let defaultTelemetry = null;
function getDefault() {
  if (!defaultTelemetry) defaultTelemetry = createTelemetry();
  return defaultTelemetry;
}

module.exports = {
  buildConfig,
  buildOtlpPayload,
  createTelemetry,
  sanitizeAttributes,
  sanitizeSpanName,
  sanitizeUrlValue,
  isEnabled: () => getDefault().enabled,
  startSpan: (name, attributes, parent) => getDefault().startSpan(name, attributes, parent),
  endSpan: (span, extraAttributes, statusCode) =>
    getDefault().endSpan(span, extraAttributes, statusCode),
  withSpan: (name, attributes, fn, parent) => getDefault().withSpan(name, attributes, fn, parent),
  flush: () => getDefault().flush(),
  shutdown: () => getDefault().shutdown(),
};
