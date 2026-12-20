import type { Attributes, Span } from "@opentelemetry/api";
import type { ReadableSpan, SpanExporter, SpanProcessor } from "@opentelemetry/sdk-trace";
import type { ExportResult } from "@opentelemetry/core";
import { readCommitSha } from "./deployment.ts";

/**
 * Opt-in OpenTelemetry tracing for the Node.js server runtime.
 *
 * Everything here is a no-op until OTEL_EXPORTER_OTLP_TRACES_ENDPOINT is set
 * (and OTEL_SDK_DISABLED is not "true"). The SDK packages are only imported
 * inside startTelemetry(), so a deployment without the endpoint pays nothing
 * beyond a missing-env check and never loads any OpenTelemetry code.
 *
 * Privacy: this module uses an attribute allowlist plus URL/query stripping and
 * drops all span events, status messages and unknown attributes. Auth headers,
 * cookies, bodies, SQL statements/parameters, user identifiers and search
 * terms are never exported, even if a library adds them to a span.
 */

export type TelemetryEnv = Record<string, string | undefined>;

export type TelemetrySamplerType =
  | "always_on"
  | "always_off"
  | "traceidratio"
  | "parentbased_always_on"
  | "parentbased_always_off"
  | "parentbased_traceidratio";

export interface TelemetryConfig {
  serviceName: string;
  serviceVersion: string | null;
  resourceAttributes: Record<string, string>;
  endpoint: string;
  headers: Record<string, string>;
  compression: "gzip" | "none";
  sampler: { type: TelemetrySamplerType; ratio: number };
  batch: {
    maxQueueSize: number;
    maxExportBatchSize: number;
    scheduledDelayMillis: number;
    exportTimeoutMillis: number;
  };
}

export interface FlushOptions {
  /** Wait briefly for late-ending request root spans instead of skipping them. */
  waitForRootsMs?: number;
}

export interface TelemetryHandle {
  enabled: boolean;
  flush: (options?: FlushOptions) => Promise<void>;
  shutdown: () => Promise<void>;
}

type SpanRunner = <T>(name: string, attributes: Attributes, fn: () => T | Promise<T>) => Promise<T>;

const DEFAULT_SERVICE_NAME = "olantis";
// Keep in sync with package.json "version"; used only as the base when
// OTEL_RESOURCE_ATTRIBUTES does not configure service.version.
const DEFAULT_SERVICE_VERSION = "0.1.0";
const VERCEL_DEPLOYMENT_ID_PATTERN = /^dpl_([A-Za-z0-9]{4,40})$/;
const MAX_ATTRIBUTE_LENGTH = 512;
const MAX_ATTRIBUTES = 32;
const MAX_SPAN_NAME_LENGTH = 256;
const TRACER_NAME = "olantis";

// Resource attributes are limited to the small set pulse-trace reads. Anything
// else in OTEL_RESOURCE_ATTRIBUTES is dropped so operators cannot accidentally
// publish PII or host/user-specific values.
const SAFE_RESOURCE_KEYS = new Set([
  "service.name",
  "service.version",
  "deployment.environment",
  "deployment.environment.name",
]);

// Server spans only keep attributes that are useful for hotspots/waterfall and
// cannot carry credentials, request bodies, SQL text or user identifiers.
const SAFE_ATTRIBUTE_KEYS = new Set([
  "http.request.method",
  "http.method",
  "http.route",
  "http.response.status_code",
  "http.status_code",
  "http.target",
  "http.url",
  "http.host",
  "http.scheme",
  "url.full",
  "url.path",
  "url.scheme",
  "url.origin",
  "server.address",
  "server.port",
  "net.peer.name",
  "net.peer.port",
  "net.host.name",
  "net.host.port",
  "next.span_name",
  "next.span_type",
  "next.route",
  "next.rsc",
  "next.page",
  "next.segment",
  "db.system",
  "db.system.name",
  "db.operation",
  "db.operation.name",
  "rpc.system",
  "rpc.service",
  "rpc.method",
  "messaging.system",
  "messaging.operation",
  "error.type",
  "exception.type",
  "olantis.provider",
  "olantis.operation",
  "olantis.component",
  "olantis.outcome",
]);

const URL_ATTRIBUTE_KEYS = new Set([
  "http.url",
  "url.full",
  "url.path",
  "http.target",
  "url.origin",
  "http.route",
]);
const PATH_ONLY_ATTRIBUTE_KEYS = new Set(["http.target", "http.route", "url.path"]);
const URL_IN_TEXT = /https?:\/\/[^\s"'<>]+/gi;

export interface SpanQualityInput {
  name: string;
  attributes: Attributes;
  status: { code: number };
}

// Low-value Next.js lifecycle spans that only describe cold-start/module
// loading and framework plumbing. They add noise to hotspot rankings without
// saying anything about route execution or upstream latency.
// NextNodeServer.clientComponentLoading measures client chunk loading on the
// same timeline as the route render, so keeping it double-counts the whole
// render as self time and hides the real children in hotspot rankings.
const DROPPED_NEXT_SPAN_TYPES = new Set([
  "Instrumentation.register",
  "Instrumentation.loadModule",
  "LoadComponents.loadRouteModule",
  "RouteModule.prepare",
  "AppRouteRouteModule.loadUserland",
  "NextNodeServer.findPageComponents",
  "NextNodeServer.getLayoutOrPageModule",
  "NextNodeServer.createComponentTree",
  "NextNodeServer.startResponse",
  "NextNodeServer.clientComponentLoading",
]);

const DROPPED_NEXT_SPAN_NAMES = new Set([
  "register instrumentation",
  "load instrumentation module",
  "load route module",
  "prepare route module",
  "load app route module",
  "resolve page components",
  "resolve segment modules",
  "build component tree",
  "start response",
  "nextnodeserver.clientcomponentloading",
]);

const SPAN_STATUS_ERROR = 2;

function attributeString(attributes: Attributes, key: string): string | undefined {
  const value = attributes[key];
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function attributeStatus(attributes: Attributes): number | undefined {
  for (const key of ["http.response.status_code", "http.status_code"]) {
    const value = attributes[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

function hasRoute(attributes: Attributes): boolean {
  return (
    attributeString(attributes, "http.route") !== undefined ||
    attributeString(attributes, "next.route") !== undefined
  );
}

// /api/brand-icon deliberately answers 404 when no logo resolves (invalid or
// cash symbols, upstream images normalizeLogo rejects); the UI falls back to a
// monogram. That route+status is an expected outcome, not a route failure, so
// it must neither be promoted to an error span nor dropped as noise. 5xx on
// the route and 4xx on every other route still record failures.
const EXPECTED_NOT_FOUND_ROUTES = new Set(["/api/brand-icon"]);

function normalizedRoute(attributes: Attributes): string | undefined {
  const route =
    attributeString(attributes, "http.route") ?? attributeString(attributes, "next.route");
  if (!route) return undefined;
  const path = stripQueryAndFragment(route.trim());
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

export function isExpectedNotFoundResponse(attributes: Attributes): boolean {
  if (attributeStatus(attributes) !== 404) return false;
  const route = normalizedRoute(attributes);
  return route !== undefined && EXPECTED_NOT_FOUND_ROUTES.has(route);
}

function isFailureSpan(span: SpanQualityInput): boolean {
  if (span.status.code === SPAN_STATUS_ERROR) return true;
  if (span.attributes["error.type"] !== undefined) return true;
  if (isExpectedNotFoundResponse(span.attributes)) return false;
  const status = attributeStatus(span.attributes);
  return status !== undefined && status >= 400;
}

// Optional logo candidates and sector profiles are best-effort probes: a
// 403/404 from one source simply falls through to the next source or to the
// UI's monogram/static sector. Next's fetch instrumentation still marks those
// probe fetches as ERROR spans, which used to make every missing logo and
// every unresolved fund profile show up as a route error in pulse-trace.
const OPTIONAL_PROBE_HOSTS = new Set([
  "financialmodelingprep.com",
  "companiesmarketcap.com",
  "assets.parqet.com",
  "www.google.com",
  "www.vanguard.com",
  "www.statestreet.com",
  "www.ssga.com",
  "www.invesco.com",
  "www.trading212.com",
  "a.storyblok.com",
  "companieslogo.com",
]);
const OPTIONAL_YAHOO_PROFILE_PREFIX = "/v10/finance/quoteSummary/";
const OPTIONAL_PROBE_CLIENT_ERRORS = new Set(["AbortError", "TimeoutError"]);

function isOptionalProbeFailure(span: SpanQualityInput): boolean {
  if (!isFailureSpan(span)) return false;
  const attributes = span.attributes;
  if (attributeString(attributes, "next.span_type") !== "AppRender.fetch") return false;
  const status = attributeStatus(attributes);
  // 5xx responses still indicate an unhealthy upstream and stay visible.
  if (status !== undefined && status !== 403 && status !== 404) return false;
  const rawUrl = attributeString(attributes, "http.url") ?? attributeString(attributes, "url.full");
  if (!rawUrl) return false;
  let optionalProbe = false;
  try {
    const url = new URL(rawUrl);
    if (url.hostname === "query2.finance.yahoo.com") {
      optionalProbe = url.pathname.startsWith(OPTIONAL_YAHOO_PROFILE_PREFIX);
    } else {
      optionalProbe = OPTIONAL_PROBE_HOSTS.has(url.hostname);
    }
  } catch {
    return false;
  }
  if (!optionalProbe) return false;
  if (status === 403 || status === 404) return true;
  // Logo probes run in parallel and the route aborts the slower losers once a
  // winner resolves; source timeouts are equally non-fatal.
  const errorType = attributeString(attributes, "error.type");
  return errorType !== undefined && OPTIONAL_PROBE_CLIENT_ERRORS.has(errorType);
}

/**
 * True for Next.js bootstrap/proxy wrapper spans that are safe to omit:
 * instrumentation/module loading, route preparation, segment resolution,
 * middleware execution, and the route-less outer request wrapper spans.
 * Failures are never dropped except expected optional logo/profile probe
 * misses, so real errors stay visible in trace error rates.
 */
export function isLowValueSpan(span: SpanQualityInput): boolean {
  if (isOptionalProbeFailure(span)) return true;
  // Keep the brand-icon 404 root span (route/status evidence) even though its
  // HTTP status is no longer classified as a failure.
  if (isExpectedNotFoundResponse(span.attributes)) return false;
  if (isFailureSpan(span)) return false;
  const attributes = span.attributes;
  const spanType = attributeString(attributes, "next.span_type");
  if (spanType) {
    if (DROPPED_NEXT_SPAN_TYPES.has(spanType)) return true;
    if (spanType === "Middleware.execute") return true;
    if (spanType === "Next.request" || spanType === "BaseServer.handleRequest") {
      return !hasRoute(attributes);
    }
    return false;
  }
  const normalizedName = span.name.trim().toLowerCase();
  if (DROPPED_NEXT_SPAN_NAMES.has(normalizedName)) return true;
  return normalizedName.startsWith("middleware ");
}

const SERVER_WRAPPER_SPAN_TYPES = new Set(["BaseServer.handleRequest", "Next.request"]);

function isServerWrapperSpan(span: SpanQualityInput): boolean {
  const spanType = attributeString(span.attributes, "next.span_type");
  return spanType !== undefined && SERVER_WRAPPER_SPAN_TYPES.has(spanType);
}

function isRouteLessBaseServerSpan(span: SpanQualityInput): boolean {
  return (
    attributeString(span.attributes, "next.span_type") === "BaseServer.handleRequest" &&
    !hasRoute(span.attributes)
  );
}

/**
 * Filter one complete trace's spans. A trace whose spans are all low-value
 * proxy/bootstrap noise becomes empty and is not exported; useful spans keep
 * their original order and parent ids (pulse-trace promotes orphans to roots).
 *
 * A route-less BaseServer.handleRequest is normally a noisy outer wrapper, but
 * Next occasionally loses the active root context before it can tag that span
 * with `next.route`/`http.route`. When that route-less wrapper is the only
 * server wrapper around otherwise useful app work (e.g. an
 * AppRouteRouteHandlers.runHandler child), keep it so the trace still has a
 * root with HTTP method/status. It is still dropped when another server wrapper
 * carries the route, and ordinary noise-only traces remain empty.
 */
export function filterTraceSpans<T extends SpanQualityInput>(spans: T[]): T[] {
  const kept = spans.filter((span) => !isLowValueSpan(span));
  if (kept.length === 0) return kept;
  const hasRouteCarryingServer = spans.some(
    (span) => isServerWrapperSpan(span) && hasRoute(span.attributes),
  );
  return spans.filter((span) => {
    if (!isLowValueSpan(span)) return true;
    if (!isRouteLessBaseServerSpan(span)) return false;
    return !hasRouteCarryingServer;
  });
}

/**
 * Drop parent links to spans that were filtered out of the trace. Pulse-trace
 * promotes orphaned spans to roots, but keeping dangling parent ids makes the
 * stored JSON and waterfall views claim a parent that no longer exists.
 */
function spanKey(traceId: string, spanId: string): string {
  return `${traceId}:${spanId}`;
}

function keptSpanIds(spans: ReadableSpan[]): Set<string> {
  const ids = new Set<string>();
  for (const span of spans) {
    const { traceId, spanId } = span.spanContext();
    ids.add(spanKey(traceId, spanId));
  }
  return ids;
}

// Next.js can load instrumentation and route modules in separate bundles, so
// the active tracer state lives on globalThis where every copy sees it.
const TELEMETRY_STATE_KEY = Symbol.for("olantis.telemetry.state.v1");

interface TelemetryState {
  runner: SpanRunner | null;
  flush: ((options?: FlushOptions) => Promise<void>) | null;
  shutdown: (() => Promise<void>) | null;
  serviceName: string;
}

function isTelemetryState(value: unknown): value is TelemetryState {
  return (
    typeof value === "object" &&
    value !== null &&
    "runner" in value &&
    "flush" in value &&
    "shutdown" in value &&
    "serviceName" in value
  );
}

function getTelemetryState(): TelemetryState {
  const existing: unknown = Reflect.get(globalThis, TELEMETRY_STATE_KEY);
  if (isTelemetryState(existing)) return existing;
  const state: TelemetryState = {
    runner: null,
    flush: null,
    shutdown: null,
    serviceName: DEFAULT_SERVICE_NAME,
  };
  Reflect.set(globalThis, TELEMETRY_STATE_KEY, state);
  return state;
}

function positiveInt(raw: string | undefined, fallback: number, minimum = 1): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(value) && value >= minimum ? value : fallback;
}

function parseKeyValueList(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(",")) {
    const entry = part.trim();
    if (!entry) continue;
    const eq = entry.indexOf("=");
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).trim();
    const value = entry.slice(eq + 1).trim();
    if (!key || !value) continue;
    out[key] = value;
  }
  return out;
}

function decodeValue(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseOtlpHeaders(env: TelemetryEnv): Record<string, string> {
  const merged: Record<string, { key: string; value: string }> = {};
  for (const raw of [env.OTEL_EXPORTER_OTLP_HEADERS, env.OTEL_EXPORTER_OTLP_TRACES_HEADERS]) {
    if (!raw) continue;
    for (const [key, value] of Object.entries(parseKeyValueList(raw))) {
      merged[key.toLowerCase()] = { key, value };
    }
  }
  const headers: Record<string, string> = {};
  for (const { key, value } of Object.values(merged)) {
    headers[key] = value;
  }
  return headers;
}

function deploymentVersionSuffix(env: TelemetryEnv): string | null {
  // Vercel exposes the deployed commit SHA (7-40 hex chars); the short SHA
  // makes every git-backed deployment distinguishable in pulse-trace.
  const sha = readCommitSha(env.VERCEL_GIT_COMMIT_SHA);
  if (sha) return sha.slice(0, 7).toLowerCase();
  // CLI/non-git deployments have no commit SHA; fall back to a validated
  // deployment id instead of trusting arbitrary env text.
  const deploymentId = env.VERCEL_DEPLOYMENT_ID?.trim();
  if (!deploymentId) return null;
  const match = VERCEL_DEPLOYMENT_ID_PATTERN.exec(deploymentId);
  return match?.[1] ? `dpl-${match[1]}` : null;
}

function withDeploymentVersion(baseVersion: string, env: TelemetryEnv): string {
  const suffix = deploymentVersionSuffix(env);
  if (!suffix) return baseVersion;
  const plus = baseVersion.indexOf("+");
  if (plus === -1) return `${baseVersion}+${suffix}`;
  const core = baseVersion.slice(0, plus);
  const metadata = baseVersion.slice(plus + 1);
  return metadata.length > 0 ? `${core}+${metadata}.${suffix}` : `${core}+${suffix}`;
}

export function parseResourceAttributes(env: TelemetryEnv): Record<string, string> {
  const parsed = parseKeyValueList(env.OTEL_RESOURCE_ATTRIBUTES);
  const attributes: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (SAFE_RESOURCE_KEYS.has(key)) attributes[key] = decodeValue(value);
  }
  const configuredName = env.OTEL_SERVICE_NAME?.trim();
  const resourceName = attributes["service.name"];
  const serviceName =
    configuredName && configuredName.length > 0
      ? configuredName
      : resourceName && resourceName.length > 0
        ? resourceName
        : DEFAULT_SERVICE_NAME;
  attributes["service.name"] = serviceName;
  const configuredVersion = attributes["service.version"];
  const trimmedVersion = configuredVersion ? configuredVersion.trim() : "";
  const baseVersion = trimmedVersion.length > 0 ? trimmedVersion : DEFAULT_SERVICE_VERSION;
  attributes["service.version"] = withDeploymentVersion(baseVersion, env);
  return attributes;
}

function parseSampler(env: TelemetryEnv): { type: TelemetrySamplerType; ratio: number } {
  const raw = (env.OTEL_TRACES_SAMPLER ?? "parentbased_always_on").trim().toLowerCase();
  const parsedRatio = Number.parseFloat(env.OTEL_TRACES_SAMPLER_ARG ?? "1");
  const ratio = Number.isFinite(parsedRatio) ? Math.min(1, Math.max(0, parsedRatio)) : 1;
  const supported: TelemetrySamplerType[] = [
    "always_on",
    "always_off",
    "traceidratio",
    "parentbased_always_on",
    "parentbased_always_off",
    "parentbased_traceidratio",
  ];
  const type = supported.find((item) => item === raw) ?? "parentbased_always_on";
  return { type, ratio };
}

export function buildTelemetryConfig(env: TelemetryEnv): TelemetryConfig | null {
  const endpoint = env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim();
  if (!endpoint) return null;
  if (env.OTEL_SDK_DISABLED?.trim().toLowerCase() === "true") return null;

  const protocol = (env.OTEL_EXPORTER_OTLP_PROTOCOL ?? "http/json").trim().toLowerCase();
  if (protocol !== "http/json") {
    console.warn(
      `[telemetry] unsupported OTLP protocol "${protocol}"; pulse-trace requires http/json. Tracing disabled.`,
    );
    return null;
  }

  try {
    const parsedEndpoint = new URL(endpoint);
    if (parsedEndpoint.protocol !== "https:" && parsedEndpoint.protocol !== "http:") {
      console.warn("[telemetry] OTLP endpoint must be http(s); tracing disabled.");
      return null;
    }
  } catch {
    console.warn("[telemetry] invalid OTLP endpoint; tracing disabled.");
    return null;
  }

  const resourceAttributes = parseResourceAttributes(env);
  const compressionRaw = (
    env.OTEL_EXPORTER_OTLP_TRACES_COMPRESSION ??
    env.OTEL_EXPORTER_OTLP_COMPRESSION ??
    "none"
  )
    .trim()
    .toLowerCase();
  const maxQueueSize = positiveInt(env.OTEL_BSP_MAX_QUEUE_SIZE, 2048);
  const requestedBatchSize = positiveInt(env.OTEL_BSP_MAX_EXPORT_BATCH_SIZE, 512);
  const maxExportBatchSize = Math.min(requestedBatchSize, maxQueueSize);

  return {
    serviceName: resourceAttributes["service.name"] ?? DEFAULT_SERVICE_NAME,
    serviceVersion: resourceAttributes["service.version"] ?? null,
    resourceAttributes,
    endpoint,
    headers: parseOtlpHeaders(env),
    compression: compressionRaw === "gzip" ? "gzip" : "none",
    sampler: parseSampler(env),
    batch: {
      maxQueueSize,
      maxExportBatchSize,
      scheduledDelayMillis: positiveInt(env.OTEL_BSP_SCHEDULE_DELAY, 5000, 0),
      exportTimeoutMillis: positiveInt(env.OTEL_BSP_EXPORT_TIMEOUT, 30000, 100),
    },
  };
}

function stripQueryAndFragment(value: string): string {
  let end = value.length;
  const query = value.indexOf("?");
  const hash = value.indexOf("#");
  if (query >= 0 && query < end) end = query;
  if (hash >= 0 && hash < end) end = hash;
  return value.slice(0, end);
}

export function sanitizeUrlValue(value: string): string {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    if (url.host) {
      // Rebuilding from protocol/host/pathname drops userinfo, query and fragment.
      return `${url.protocol}//${url.host}${url.pathname}`;
    }
  } catch {
    /* not an absolute URL */
  }
  return stripQueryAndFragment(trimmed);
}

function sanitizeText(value: string): string {
  const withSafeUrls = value.replace(URL_IN_TEXT, (match) => sanitizeUrlValue(match));
  return stripQueryAndFragment(withSafeUrls);
}

function truncate(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

type SafeAttributeValue = string | number | boolean | string[] | number[] | boolean[];

function sanitizeAttributeValue(key: string, value: unknown): SafeAttributeValue | undefined {
  if (typeof value === "string") {
    let text = URL_ATTRIBUTE_KEYS.has(key) ? sanitizeUrlValue(value) : sanitizeText(value);
    if (PATH_ONLY_ATTRIBUTE_KEYS.has(key)) text = stripQueryAndFragment(text);
    return truncate(text, MAX_ATTRIBUTE_LENGTH);
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    const items = value.slice(0, 16);
    if (items.every((item): item is string => typeof item === "string")) {
      return items.map((item) => truncate(sanitizeText(item), MAX_ATTRIBUTE_LENGTH));
    }
    if (items.every((item): item is number => typeof item === "number" && Number.isFinite(item)))
      return items;
    if (items.every((item): item is boolean => typeof item === "boolean")) return items;
  }
  return undefined;
}

export function sanitizeSpanAttributes(attributes: Attributes | undefined): Attributes {
  const safe: Attributes = {};
  if (!attributes) return safe;
  let count = 0;
  for (const [key, value] of Object.entries(attributes)) {
    if (count >= MAX_ATTRIBUTES) break;
    if (!SAFE_ATTRIBUTE_KEYS.has(key)) continue;
    const sanitized = sanitizeAttributeValue(key, value);
    if (sanitized === undefined) continue;
    safe[key] = sanitized;
    count += 1;
  }
  return safe;
}

export function sanitizeSpanName(name: string): string {
  const safe = truncate(sanitizeText(name), MAX_SPAN_NAME_LENGTH).trim();
  return safe || "(unnamed)";
}

export function sanitizeSpanStatus(status: { code?: number; message?: string } | undefined): {
  code: number;
} {
  return { code: status?.code ?? 0 };
}

const ROUTE_HANDLER_SPAN_TYPES = new Set([
  "BaseServer.handleRequest",
  "Next.request",
  "Node.runHandler",
  "AppRouteRouteHandlers.runHandler",
]);

function sanitizeRouteValue(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const sanitized = sanitizeAttributeValue("http.route", value);
  return typeof sanitized === "string" && sanitized.trim().length > 0 ? sanitized : undefined;
}

/**
 * Pick the route for a trace from its spans. A route-carrying
 * BaseServer.handleRequest is authoritative; otherwise fall back to the route
 * handler span (the usual survivor when Next failed to tag the root).
 */
function traceRouteFor(spans: ReadableSpan[]): string | undefined {
  let routeHandlerRoute: string | undefined;
  let fallback: string | undefined;
  for (const span of spans) {
    const rawRoute =
      attributeString(span.attributes, "http.route") ??
      attributeString(span.attributes, "next.route");
    const route = sanitizeRouteValue(rawRoute);
    if (route === undefined) continue;
    const spanType = attributeString(span.attributes, "next.span_type");
    if (spanType === "BaseServer.handleRequest") return route;
    if (routeHandlerRoute === undefined && spanType === "AppRouteRouteHandlers.runHandler") {
      routeHandlerRoute = route;
    }
    fallback ??= route;
  }
  return routeHandlerRoute ?? fallback;
}

function propagateRouteAttributes(attributes: Attributes, routeFallback?: string): void {
  const nextRoute = attributeString(attributes, "next.route");
  const httpRoute = attributeString(attributes, "http.route");
  if (httpRoute === undefined && nextRoute !== undefined) {
    attributes["http.route"] = nextRoute;
    return;
  }
  if (httpRoute !== undefined || nextRoute !== undefined || routeFallback === undefined) return;
  // Keep a route-less server/root wrapper useful to pulse-trace by copying the
  // child route onto it, while preserving its name, method and status.
  const spanType = attributeString(attributes, "next.span_type");
  if (spanType !== undefined && ROUTE_HANDLER_SPAN_TYPES.has(spanType)) {
    attributes["next.route"] = routeFallback;
    attributes["http.route"] = routeFallback;
  }
}

export function sanitizeReadableSpan(
  span: ReadableSpan,
  knownSpanIds?: ReadonlySet<string>,
  routeFallback?: string,
): ReadableSpan {
  const spanContext = span.spanContext();
  const parentSpanContext = span.parentSpanContext;
  const keepParent =
    parentSpanContext === undefined ||
    knownSpanIds === undefined ||
    knownSpanIds.has(spanKey(spanContext.traceId, parentSpanContext.spanId));
  const attributes = sanitizeSpanAttributes(span.attributes);
  propagateRouteAttributes(attributes, routeFallback);
  const httpStatus = attributeStatus(attributes);
  // Next leaves server span status unset even for 4xx/5xx responses. Promote
  // those so error totals and `errors=1` queries include failed routes, except
  // the brand-icon route's designed 404 fallback (an explicit ERROR status or
  // error.type on the span is still preserved).
  const statusCode =
    span.status.code === SPAN_STATUS_ERROR ||
    (httpStatus !== undefined && httpStatus >= 400 && !isExpectedNotFoundResponse(attributes))
      ? SPAN_STATUS_ERROR
      : span.status.code;
  return {
    name: sanitizeSpanName(span.name),
    kind: span.kind,
    spanContext: () => spanContext,
    parentSpanContext: keepParent ? parentSpanContext : undefined,
    startTime: span.startTime,
    endTime: span.endTime,
    status: { code: statusCode },
    attributes,
    // Events can carry exception messages/stack traces; links can carry
    // arbitrary attributes. Neither is needed for hotspot analysis.
    links: [],
    events: [],
    duration: span.duration,
    ended: span.ended,
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    droppedAttributesCount: 0,
    droppedEventsCount: 0,
    droppedLinksCount: 0,
  };
}

export class PrivacySpanExporter implements SpanExporter {
  private readonly inner: SpanExporter;

  constructor(inner: SpanExporter) {
    this.inner = inner;
  }

  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    const known = keptSpanIds(spans);
    const spansByTrace = new Map<string, ReadableSpan[]>();
    for (const span of spans) {
      const traceId = span.spanContext().traceId;
      const traceSpans = spansByTrace.get(traceId);
      if (traceSpans) traceSpans.push(span);
      else spansByTrace.set(traceId, [span]);
    }
    const routesByTrace = new Map<string, string>();
    for (const [traceId, traceSpans] of spansByTrace) {
      const route = traceRouteFor(traceSpans);
      if (route !== undefined) routesByTrace.set(traceId, route);
    }
    this.inner.export(
      spans.map((span) =>
        sanitizeReadableSpan(span, known, routesByTrace.get(span.spanContext().traceId)),
      ),
      resultCallback,
    );
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown();
  }

  forceFlush(): Promise<void> {
    return this.inner.forceFlush?.() ?? Promise.resolve();
  }
}

interface TraceGroup {
  spans: ReadableSpan[];
  rootEnded: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * Trace-aware span processor.
 *
 * OTLP ingest is idempotent per trace id (a later export of the same trace
 * replaces the earlier one), so a trace must always be exported in a single
 * request. A plain BatchSpanProcessor can split one request's spans across
 * flushes (e.g. a forced flush mid-request), which would leave only the last
 * batch in pulse-trace. This processor groups spans by trace id, waits for the
 * root span to settle, then batches complete traces together.
 */
class TraceGroupSpanProcessor implements SpanProcessor {
  private readonly exporter: SpanExporter;
  private readonly maxExportBatchSize: number;
  private readonly scheduledDelayMillis: number;
  private readonly orphanFallbackMillis: number;
  private readonly rootSettleMillis = 25;
  private readonly batchDelayMillis = 25;
  private readonly recentSpans = new Map<string, ReadableSpan[]>();
  private readonly groups = new Map<string, TraceGroup>();
  private readonly pendingGroups: ReadableSpan[][] = [];
  private readonly exportQueue: ReadableSpan[][] = [];
  private pendingCount = 0;
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private draining: Promise<void> | null = null;
  private shutdownPromise: Promise<void> | null = null;
  private stopped = false;

  constructor(exporter: SpanExporter, maxExportBatchSize: number, scheduledDelayMillis: number) {
    this.exporter = exporter;
    this.maxExportBatchSize = Math.max(1, maxExportBatchSize);
    this.scheduledDelayMillis = Math.max(0, scheduledDelayMillis);
    this.orphanFallbackMillis = Math.max(60_000, this.scheduledDelayMillis);
  }

  onStart(): void {
    /* no-op */
  }

  onEnd(span: ReadableSpan): void {
    if (this.stopped) return;
    const spanContext = span.spanContext();
    if ((spanContext.traceFlags & 1) === 0) return;

    const traceId = spanContext.traceId;
    const previous = this.recentSpans.get(traceId);
    let group = this.groups.get(traceId);
    if (!group) {
      group = { spans: previous ? [...previous] : [], rootEnded: false, timer: null };
      this.groups.set(traceId, group);
      this.armGroupTimer(traceId, group, this.scheduledDelayMillis);
    }
    group.spans.push(span);

    const parentSpanId = span.parentSpanContext?.spanId;
    const isRoot =
      !parentSpanId || /^0+$/.test(parentSpanId) || parentSpanId === spanContext.spanId;
    if (isRoot && !group.rootEnded) {
      group.rootEnded = true;
      this.armGroupTimer(traceId, group, this.rootSettleMillis);
    }
  }

  forceFlush(): Promise<void> {
    return this.flushReady();
  }

  shutdown(): Promise<void> {
    if (this.shutdownPromise) return this.shutdownPromise;
    this.shutdownPromise = (async () => {
      this.stopped = true;
      for (const traceId of [...this.groups.keys()]) this.enqueueGroup(traceId);
      this.drainPendingNow();
      while (this.exportQueue.length > 0 || this.draining !== null) {
        await this.draining;
      }
    })();
    return this.shutdownPromise;
  }

  async flushReady(waitForRootsMs = 0): Promise<void> {
    const deadline = Date.now() + Math.max(0, waitForRootsMs);
    while (Date.now() < deadline) {
      const hasUnsettledRoot = [...this.groups.values()].some((group) => !group.rootEnded);
      if (!hasUnsettledRoot) break;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    for (const [traceId, group] of [...this.groups]) {
      if (group.rootEnded) this.enqueueGroup(traceId);
    }
    this.drainPendingNow();
    while (this.exportQueue.length > 0 || this.draining !== null) {
      await this.draining;
    }
  }

  private armGroupTimer(traceId: string, group: TraceGroup, delay: number): void {
    if (group.timer) clearTimeout(group.timer);
    const timer = setTimeout(() => this.handleGroupTimer(traceId), delay);
    timer.unref();
    group.timer = timer;
  }

  private handleGroupTimer(traceId: string): void {
    const group = this.groups.get(traceId);
    if (!group) return;
    if (group.rootEnded) {
      this.enqueueGroup(traceId);
      return;
    }
    // Exporting a group whose root is still running writes a partial trace;
    // pulse-trace ingest replaces it only if the full export also arrives.
    // Keep only a generous fallback for genuinely rootless/remote-parent spans.
    this.armGroupTimer(traceId, group, this.orphanFallbackMillis);
  }

  private remember(traceId: string, spans: ReadableSpan[]): void {
    this.recentSpans.delete(traceId);
    this.recentSpans.set(traceId, [...spans]);
    while (this.recentSpans.size > 200) {
      const oldest = this.recentSpans.keys().next().value;
      if (oldest === undefined) break;
      this.recentSpans.delete(oldest);
    }
  }

  private enqueueGroup(traceId: string): void {
    const group = this.groups.get(traceId);
    if (!group) return;
    if (group.timer) clearTimeout(group.timer);
    this.groups.delete(traceId);
    if (!group.spans.length) return;
    const exportable = filterTraceSpans(group.spans);
    if (!exportable.length) return;
    this.remember(traceId, exportable);
    this.addPendingGroup(exportable);
  }

  private addPendingGroup(spans: ReadableSpan[]): void {
    if (spans.length >= this.maxExportBatchSize) {
      this.drainPendingNow();
      this.exportQueue.push(spans);
      this.ensureDraining();
      return;
    }
    if (this.pendingCount > 0 && this.pendingCount + spans.length > this.maxExportBatchSize) {
      this.drainPendingNow();
    }
    this.pendingGroups.push(spans);
    this.pendingCount += spans.length;
    if (this.pendingCount >= this.maxExportBatchSize) {
      this.drainPendingNow();
      return;
    }
    if (this.batchTimer) return;
    this.batchTimer = setTimeout(() => this.drainPendingNow(), this.batchDelayMillis);
    this.batchTimer.unref();
  }

  private drainPendingNow(): void {
    if (this.batchTimer) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    if (!this.pendingGroups.length) return;
    const combined = this.pendingGroups.flat();
    this.pendingGroups.length = 0;
    this.pendingCount = 0;
    this.exportQueue.push(combined);
    this.ensureDraining();
  }

  private ensureDraining(): void {
    if (this.draining) return;
    const run = (async () => {
      while (this.exportQueue.length > 0) {
        const batch = this.exportQueue.shift();
        if (!batch) continue;
        try {
          await new Promise<void>((resolve, reject) => {
            this.exporter.export(batch, (result) => {
              if (result.code === 0) resolve();
              else reject(result.error ?? new Error("OTLP export failed"));
            });
          });
        } catch (error) {
          console.warn(
            "[telemetry] export failed:",
            error instanceof Error ? error.message.slice(0, 200) : "unknown error",
          );
        }
      }
    })();
    this.draining = run;
    void run.finally(() => {
      if (this.draining === run) this.draining = null;
      if (this.exportQueue.length > 0) this.ensureDraining();
    });
  }
}

export function isTelemetryConfigured(env: TelemetryEnv = process.env): boolean {
  return buildTelemetryConfig(env) !== null;
}

export function isTelemetryActive(): boolean {
  return getTelemetryState().runner !== null;
}

export function getTelemetryServiceName(): string {
  return getTelemetryState().serviceName;
}

export async function withSpan<T>(
  name: string,
  attributes: Attributes,
  fn: () => T | Promise<T>,
): Promise<T> {
  const runner = getTelemetryState().runner;
  if (!runner) return fn();
  return runner(name, attributes, fn);
}

async function startWithConfig(config: TelemetryConfig): Promise<TelemetryHandle> {
  const [api, sdkTrace, otlpHttp, otlpBase, resources, asyncHooks, core] = await Promise.all([
    import("@opentelemetry/api"),
    import("@opentelemetry/sdk-trace"),
    import("@opentelemetry/exporter-trace-otlp-http"),
    import("@opentelemetry/otlp-exporter-base"),
    import("@opentelemetry/resources"),
    import("@opentelemetry/context-async-hooks"),
    import("@opentelemetry/core"),
  ]);

  const { trace, context, propagation } = api;
  const {
    TracerProvider,
    AlwaysOnSampler,
    AlwaysOffSampler,
    TraceIdRatioBasedSampler,
    ParentBasedSampler,
  } = sdkTrace;
  const { OTLPTraceExporter } = otlpHttp;
  const { CompressionAlgorithm } = otlpBase;
  const { resourceFromAttributes } = resources;
  const { AsyncLocalStorageContextManager } = asyncHooks;
  const { CompositePropagator, W3CTraceContextPropagator, W3CBaggagePropagator } = core;

  const exporter = new OTLPTraceExporter({
    url: config.endpoint,
    headers: config.headers,
    compression:
      config.compression === "gzip" ? CompressionAlgorithm.GZIP : CompressionAlgorithm.NONE,
    timeoutMillis: config.batch.exportTimeoutMillis,
  });

  const processor = new TraceGroupSpanProcessor(
    new PrivacySpanExporter(exporter),
    config.batch.maxExportBatchSize,
    config.batch.scheduledDelayMillis,
  );

  const rootSampler = (() => {
    switch (config.sampler.type) {
      case "always_on":
        return new AlwaysOnSampler();
      case "always_off":
        return new AlwaysOffSampler();
      case "traceidratio":
        return new TraceIdRatioBasedSampler(config.sampler.ratio);
      case "parentbased_always_on":
        return new ParentBasedSampler({ root: new AlwaysOnSampler() });
      case "parentbased_always_off":
        return new ParentBasedSampler({ root: new AlwaysOffSampler() });
      case "parentbased_traceidratio":
        return new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(config.sampler.ratio) });
      default:
        return new ParentBasedSampler({ root: new AlwaysOnSampler() });
    }
  })();

  const provider = new TracerProvider({
    resource: resourceFromAttributes(config.resourceAttributes),
    spanProcessors: [processor],
    sampler: rootSampler,
  });

  const contextManager = new AsyncLocalStorageContextManager().enable();
  context.setGlobalContextManager(contextManager);
  propagation.setGlobalPropagator(
    new CompositePropagator({
      propagators: [new W3CTraceContextPropagator(), new W3CBaggagePropagator()],
    }),
  );
  trace.setGlobalTracerProvider(provider);

  const tracer = trace.getTracer(TRACER_NAME, config.serviceVersion ?? undefined);
  const { SpanStatusCode } = api;
  const runner: SpanRunner = (name, attributes, fn) =>
    tracer.startActiveSpan(name, { attributes }, async (span: Span) => {
      try {
        const result = await fn();
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        span.setAttribute("error.type", error instanceof Error ? error.name : "Error");
        throw error;
      } finally {
        span.end();
      }
    });

  const state = getTelemetryState();
  state.runner = runner;
  state.serviceName = config.serviceName;

  let stopped = false;
  const flush = async (options?: FlushOptions) => {
    if (stopped) return;
    await processor.flushReady(options?.waitForRootsMs ?? 0);
  };
  const shutdown = async () => {
    if (stopped) return;
    stopped = true;
    try {
      await processor.shutdown();
      await provider.shutdown();
    } finally {
      if (state.runner === runner) {
        state.runner = null;
        state.flush = null;
        state.shutdown = null;
        context.disable();
        propagation.disable();
        trace.disable();
      }
    }
  };

  state.flush = flush;
  state.shutdown = shutdown;

  return { enabled: true, flush, shutdown };
}

const DISABLED_HANDLE: TelemetryHandle = {
  enabled: false,
  flush: () => Promise.resolve(),
  shutdown: () => Promise.resolve(),
};

/**
 * Start the trace SDK once per server process. Returns a disabled no-op handle
 * when the exporter env vars are absent, so callers can await it unconditionally.
 */
export async function startTelemetry(env: TelemetryEnv = process.env): Promise<TelemetryHandle> {
  const state = getTelemetryState();
  if (state.runner !== null && state.flush !== null && state.shutdown !== null) {
    return { enabled: true, flush: state.flush, shutdown: state.shutdown };
  }
  const config = buildTelemetryConfig(env);
  if (!config) return DISABLED_HANDLE;
  return startWithConfig(config);
}

export async function flushTelemetry(options?: FlushOptions): Promise<void> {
  const flush = getTelemetryState().flush;
  if (!flush) return;
  try {
    await flush(options);
  } catch (error) {
    console.warn(
      "[telemetry] flush failed:",
      error instanceof Error ? error.message.slice(0, 200) : "unknown error",
    );
  }
}

export async function shutdownTelemetry(): Promise<void> {
  const shutdown = getTelemetryState().shutdown;
  if (!shutdown) return;
  try {
    await shutdown();
  } catch (error) {
    console.warn(
      "[telemetry] shutdown failed:",
      error instanceof Error ? error.message.slice(0, 200) : "unknown error",
    );
  }
}
