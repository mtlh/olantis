import assert from "node:assert/strict";
import { createServer } from "node:http";
import test, { mock } from "node:test";
import { gunzipSync } from "node:zlib";
import { context, SpanKind, SpanStatusCode, trace, type Attributes } from "@opentelemetry/api";
import {
  buildTelemetryConfig,
  filterTraceSpans,
  isLowValueSpan,
  isTelemetryActive,
  isTelemetryConfigured,
  parseOtlpHeaders,
  parseResourceAttributes,
  sanitizeSpanAttributes,
  sanitizeSpanName,
  sanitizeSpanStatus,
  sanitizeUrlValue,
  startTelemetry,
  withSpan,
  type SpanQualityInput,
} from "../src/lib/telemetry.ts";

test("is disabled and zero-overhead without an OTLP traces endpoint", async () => {
  assert.equal(buildTelemetryConfig({}), null);
  assert.equal(isTelemetryConfigured({}), false);
  assert.equal(isTelemetryActive(), false);

  const handle = await startTelemetry({});
  assert.equal(handle.enabled, false);
  assert.equal(await withSpan("noop", {}, () => Promise.resolve(42)), 42);
  await handle.flush();
  await handle.shutdown();
});

test("honours OTEL_SDK_DISABLED and rejects non-JSON protocols", () => {
  const warn = mock.method(console, "warn", () => {});
  try {
    const endpoint = "https://pulse-trace.example.test/v1/traces";
    assert.equal(
      buildTelemetryConfig({
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: endpoint,
        OTEL_SDK_DISABLED: "true",
      }),
      null,
    );
    assert.equal(
      buildTelemetryConfig({
        OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: endpoint,
        OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
      }),
      null,
    );
    assert.equal(warn.mock.callCount(), 1);
  } finally {
    mock.restoreAll();
  }
});

test("builds service resource, headers, compression, sampler and batch config", () => {
  const config = buildTelemetryConfig({
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://pulse.example.test/v1/traces",
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Bearer test-key,X-Env=base",
    OTEL_EXPORTER_OTLP_TRACES_HEADERS: "X-Env=traces",
    OTEL_EXPORTER_OTLP_COMPRESSION: "gzip",
    OTEL_SERVICE_NAME: "olantis-api",
    OTEL_RESOURCE_ATTRIBUTES:
      "deployment.environment=staging,service.version=1.2.3,user.email=leak%40example.test,host.name=secret-host",
    OTEL_TRACES_SAMPLER: "parentbased_traceidratio",
    OTEL_TRACES_SAMPLER_ARG: "0.25",
    OTEL_BSP_MAX_QUEUE_SIZE: "100",
    OTEL_BSP_MAX_EXPORT_BATCH_SIZE: "500",
    OTEL_BSP_SCHEDULE_DELAY: "2500",
    OTEL_BSP_EXPORT_TIMEOUT: "9000",
  });
  assert.ok(config);
  assert.equal(config.serviceName, "olantis-api");
  assert.equal(config.serviceVersion, "1.2.3");
  assert.deepEqual(config.resourceAttributes, {
    "deployment.environment": "staging",
    "service.version": "1.2.3",
    "service.name": "olantis-api",
  });
  assert.equal(config.endpoint, "https://pulse.example.test/v1/traces");
  assert.deepEqual(config.headers, { Authorization: "Bearer test-key", "X-Env": "traces" });
  assert.equal(config.compression, "gzip");
  assert.deepEqual(config.sampler, { type: "parentbased_traceidratio", ratio: 0.25 });
  assert.equal(config.batch.maxQueueSize, 100);
  assert.equal(config.batch.maxExportBatchSize, 100);
  assert.equal(config.batch.scheduledDelayMillis, 2500);
  assert.equal(config.batch.exportTimeoutMillis, 9000);
});

test("defaults service name to olantis and parses helpers safely", () => {
  const config = buildTelemetryConfig({
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://pulse.example.test/v1/traces",
  });
  assert.ok(config);
  assert.equal(config.serviceName, "olantis");
  assert.equal(config.compression, "none");
  assert.equal(config.sampler.type, "parentbased_always_on");
  assert.deepEqual(parseOtlpHeaders({ OTEL_EXPORTER_OTLP_HEADERS: "not-a-pair,=empty,A=1" }), {
    A: "1",
  });
  assert.deepEqual(
    parseResourceAttributes({
      OTEL_RESOURCE_ATTRIBUTES: "service.name=from-attrs,secret.value=%ZZ",
    }),
    {
      "service.name": "from-attrs",
    },
  );
});

test("redacts sensitive attributes, URLs, span names and status messages", () => {
  const attrs = sanitizeSpanAttributes({
    "http.request.method": "GET",
    "http.route": "/api/search",
    "http.target": "/api/search?q=personal%20name&token=abc",
    "http.url": "https://alice:password@example.test:8443/v1/finance/search?q=personal#frag",
    "url.full": "https://example.test/chart/AAPL?period1=1",
    authorization: "Bearer secret",
    "http.request.header.authorization": "Bearer secret",
    "http.request.header.cookie": "olantis_demo=secret",
    cookie: "secret",
    "http.request.body": '{"password":"hunter2"}',
    "db.statement": "select * from holdings where user_id = 'u1'",
    "db.query.parameter.0": "u1",
    "user.email": "alice@example.test",
    "user.id": "user_123",
    "next.route": "/api/search",
    "olantis.provider": "yahoo",
    "error.type": "TypeError",
    "array.safe": ["a"],
    "http.response.status_code": 200,
  });
  assert.deepEqual(attrs, {
    "http.request.method": "GET",
    "http.route": "/api/search",
    "http.target": "/api/search",
    "http.url": "https://example.test:8443/v1/finance/search",
    "url.full": "https://example.test/chart/AAPL",
    "next.route": "/api/search",
    "olantis.provider": "yahoo",
    "error.type": "TypeError",
    "http.response.status_code": 200,
  });
  assert.equal(
    sanitizeUrlValue("postgres://user:pass@db.example.test:5432/app?sslmode=require"),
    "postgres://db.example.test:5432/app",
  );
  assert.equal(
    sanitizeSpanName("fetch GET https://query.example.test/v8/chart/AAPL?period1=1&crumb=secret"),
    "fetch GET https://query.example.test/v8/chart/AAPL",
  );
  assert.equal(sanitizeSpanName("GET /api/search?q=personal"), "GET /api/search");
  assert.equal(sanitizeSpanName("   "), "(unnamed)");
  assert.deepEqual(sanitizeSpanStatus({ code: 2, message: "SQL error near 'holdings'" }), {
    code: 2,
  });
});

test("filters low-value Next bootstrap/proxy spans and keeps failures and app work", () => {
  const span = (name: string, attributes: Attributes, statusCode = 0): SpanQualityInput => ({
    name,
    attributes,
    status: { code: statusCode },
  });

  const bootstrapTypes: Array<[string, string]> = [
    ["register instrumentation", "Instrumentation.register"],
    ["load instrumentation module", "Instrumentation.loadModule"],
    ["load route module", "LoadComponents.loadRouteModule"],
    ["prepare route module", "RouteModule.prepare"],
    ["load app route module", "AppRouteRouteModule.loadUserland"],
    ["resolve page components", "NextNodeServer.findPageComponents"],
    ["resolve segment modules", "NextNodeServer.getLayoutOrPageModule"],
    ["build component tree", "NextNodeServer.createComponentTree"],
    ["start response", "NextNodeServer.startResponse"],
    ["NextNodeServer.clientComponentLoading", "NextNodeServer.clientComponentLoading"],
  ];
  for (const [name, type] of bootstrapTypes) {
    const candidate = span(name, { "next.span_type": type });
    assert.equal(isLowValueSpan(candidate), true, `${type} should be dropped`);
  }

  const noisyTrace = [
    span("GET", { "http.method": "GET", "next.span_type": "Next.request" }),
    span("middleware GET", { "http.method": "GET", "next.span_type": "Middleware.execute" }),
    span("GET", {
      "http.method": "GET",
      "http.status_code": 200,
      "next.span_type": "BaseServer.handleRequest",
    }),
    span("prepare route module", { "next.span_type": "RouteModule.prepare" }),
  ];
  assert.deepEqual(filterTraceSpans(noisyTrace), []);

  const routeSpan = span("GET /api/search", {
    "http.method": "GET",
    "http.route": "/api/search",
    "http.status_code": 200,
    "next.route": "/api/search",
    "next.span_type": "BaseServer.handleRequest",
  });
  const execution = span("executing api route (app) /api/search", {
    "next.route": "/api/search",
    "next.span_type": "AppRouteRouteHandlers.runHandler",
  });
  const fetchSpan = span("fetch GET https://query2.finance.yahoo.com/v1/finance/search", {
    "http.method": "GET",
    "http.status_code": 301,
    "next.span_type": "AppRender.fetch",
  });
  const customSpan = span("yahoo.search", {
    "olantis.provider": "yahoo",
    "olantis.operation": "search",
  });
  const renderSpan = span("render route (app) /dashboard", {
    "next.route": "/dashboard",
    "next.span_type": "AppRender.getBodyResult",
  });
  const errorFetch = span(
    "fetch POST https://db.example.test/sql",
    {
      "http.method": "POST",
      "http.status_code": 500,
      "next.span_type": "AppRender.fetch",
    },
    SpanStatusCode.ERROR,
  );
  const routeLessFailure = span("GET", {
    "http.status_code": 500,
    "next.span_type": "BaseServer.handleRequest",
  });

  const usefulTrace = [
    span("GET", { "http.method": "GET", "next.span_type": "Next.request" }),
    span("middleware GET", { "next.span_type": "Middleware.execute" }),
    routeSpan,
    span("resolve page components", { "next.span_type": "NextNodeServer.findPageComponents" }),
    execution,
    renderSpan,
    fetchSpan,
    customSpan,
    errorFetch,
    routeLessFailure,
  ];
  assert.deepEqual(filterTraceSpans(usefulTrace), [
    routeSpan,
    execution,
    renderSpan,
    fetchSpan,
    customSpan,
    errorFetch,
    routeLessFailure,
  ]);

  // A route-less BaseServer.handleRequest is kept when it is the only server
  // wrapper around real work (Next lost the root context before tagging the
  // route), so route-handler spans do not export as route-less orphans.
  const routeLessRoot = span("GET", {
    "http.method": "GET",
    "http.status_code": 200,
    "next.span_type": "BaseServer.handleRequest",
  });
  const orphanExecution = span("executing api route (app) /api/charts", {
    "next.route": "/api/charts",
    "next.span_type": "AppRouteRouteHandlers.runHandler",
  });
  assert.deepEqual(filterTraceSpans([routeLessRoot, orphanExecution]), [
    routeLessRoot,
    orphanExecution,
  ]);
  assert.deepEqual(filterTraceSpans([routeLessRoot]), []);
  assert.deepEqual(filterTraceSpans([routeLessRoot, routeSpan, execution]), [routeSpan, execution]);

  // Even a low-value span is kept when it records a failure.
  const failedBootstrap = span(
    "prepare route module",
    {
      "error.type": "TypeError",
      "next.span_type": "RouteModule.prepare",
    },
    SpanStatusCode.ERROR,
  );
  assert.deepEqual(filterTraceSpans([failedBootstrap]), [failedBootstrap]);

  // Optional logo and sector-profile probes are expected to miss sometimes;
  // their 403/404s must not make a successful fallback trace look failed.
  const optionalMisses = [
    span(
      "fetch GET https://financialmodelingprep.com/image-stock/VWRP.png",
      {
        "error.type": "404",
        "http.method": "GET",
        "http.response.status_code": 404,
        "http.url": "https://financialmodelingprep.com/image-stock/VWRP.png",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    span(
      "fetch GET https://query2.finance.yahoo.com/v10/finance/quoteSummary/FCIT.L",
      {
        "error.type": "404",
        "http.method": "GET",
        "http.response.status_code": 404,
        "http.url": "https://query2.finance.yahoo.com/v10/finance/quoteSummary/FCIT.L",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    span(
      "fetch GET https://www.vanguard.com/apple-touch-icon.png",
      {
        "error.type": "403",
        "http.method": "GET",
        "http.response.status_code": 403,
        "http.url": "https://www.vanguard.com/apple-touch-icon.png",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    // Brand-icon resolves candidates in parallel and aborts the losers once a
    // winner is normalised; that cancellation is expected, not a real error.
    span(
      "fetch GET https://financialmodelingprep.com/image-stock/AAPL.png",
      {
        "error.type": "AbortError",
        "http.method": "GET",
        "http.url": "https://financialmodelingprep.com/image-stock/AAPL.png",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    span(
      "fetch GET https://assets.parqet.com/logos/symbol/AAPL",
      {
        "error.type": "AbortError",
        "http.method": "GET",
        "http.url": "https://assets.parqet.com/logos/symbol/AAPL",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
  ];
  assert.deepEqual(filterTraceSpans(optionalMisses), []);

  // Logo sources are fetched in parallel and slower losers are aborted once a
  // winner resolves; source timeouts are expected too and must stay quiet.
  const optionalAborts = [
    span(
      "fetch GET https://financialmodelingprep.com/image-stock/AAPL.png",
      {
        "error.type": "AbortError",
        "http.method": "GET",
        "http.url": "https://financialmodelingprep.com/image-stock/AAPL.png",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    span(
      "fetch GET https://assets.parqet.com/logos/symbol/AAPL",
      {
        "error.type": "AbortError",
        "http.method": "GET",
        "http.url": "https://assets.parqet.com/logos/symbol/AAPL",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    span(
      "fetch GET https://query2.finance.yahoo.com/v10/finance/quoteSummary/VGVA.L",
      {
        "error.type": "TimeoutError",
        "http.method": "GET",
        "http.url": "https://query2.finance.yahoo.com/v10/finance/quoteSummary/VGVA.L",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
  ];
  assert.deepEqual(filterTraceSpans(optionalAborts), []);

  // Real failures (5xx, other hosts, or non-fetch spans) still stay visible.
  const realFailures = [
    span(
      "fetch GET https://financialmodelingprep.com/image-stock/VWRP.png",
      {
        "error.type": "500",
        "http.method": "GET",
        "http.response.status_code": 500,
        "http.url": "https://financialmodelingprep.com/image-stock/VWRP.png",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    span(
      "fetch GET https://query2.finance.yahoo.com/v10/finance/quoteSummary/FCIT.L",
      {
        "error.type": "500",
        "http.method": "GET",
        "http.response.status_code": 500,
        "http.url": "https://query2.finance.yahoo.com/v10/finance/quoteSummary/FCIT.L",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    span(
      "fetch GET https://api.example.test/logo.png",
      {
        "error.type": "404",
        "http.method": "GET",
        "http.response.status_code": 404,
        "http.url": "https://api.example.test/logo.png",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    span(
      "yahoo.quoteSummary",
      {
        "error.type": "404",
        "olantis.operation": "quoteSummary",
        "olantis.provider": "yahoo",
      },
      SpanStatusCode.ERROR,
    ),
  ];
  const unexpectedProbeErrors = [
    span(
      "fetch GET https://financialmodelingprep.com/image-stock/VWRP.png",
      {
        "error.type": "TypeError",
        "http.method": "GET",
        "http.url": "https://financialmodelingprep.com/image-stock/VWRP.png",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
    span(
      "fetch GET https://api.example.test/logo.png",
      {
        "error.type": "AbortError",
        "http.method": "GET",
        "http.url": "https://api.example.test/logo.png",
        "next.span_type": "AppRender.fetch",
      },
      SpanStatusCode.ERROR,
    ),
  ];
  assert.deepEqual(filterTraceSpans([...realFailures, ...unexpectedProbeErrors]), [
    ...realFailures,
    ...unexpectedProbeErrors,
  ]);
});

test("drops noise-only traces and filters bootstrap/proxy spans before export", async () => {
  const requests: Buffer[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push(Buffer.concat(chunks));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const handle = await startTelemetry({
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${address.port}/v1/traces`,
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_SERVICE_NAME: "olantis-test",
    OTEL_TRACES_SAMPLER: "always_on",
    OTEL_BSP_SCHEDULE_DELAY: "60000",
    OTEL_BSP_MAX_EXPORT_BATCH_SIZE: "64",
  });

  try {
    const tracer = trace.getTracer("telemetry-quality-test");

    // A route-less proxy/middleware trace must not be exported at all.
    await tracer.startActiveSpan(
      "GET",
      {
        kind: SpanKind.SERVER,
        attributes: { "http.method": "GET", "next.span_type": "Next.request" },
      },
      async (root) => {
        await tracer.startActiveSpan(
          "middleware GET",
          { kind: SpanKind.INTERNAL, attributes: { "next.span_type": "Middleware.execute" } },
          (middleware) => {
            middleware.end();
          },
        );
        root.end();
      },
    );
    await handle.flush();
    assert.equal(requests.length, 0, "noise-only trace should be dropped");

    await tracer.startActiveSpan(
      "GET",
      {
        kind: SpanKind.SERVER,
        attributes: { "http.method": "GET", "next.span_type": "Next.request" },
      },
      async (root) => {
        await tracer.startActiveSpan(
          "middleware GET",
          { kind: SpanKind.INTERNAL, attributes: { "next.span_type": "Middleware.execute" } },
          (middleware) => {
            middleware.end();
          },
        );
        await tracer.startActiveSpan(
          "GET /api/search",
          {
            kind: SpanKind.SERVER,
            attributes: {
              "http.method": "GET",
              "http.route": "/api/search",
              "http.status_code": 200,
              "next.route": "/api/search",
              "next.span_type": "BaseServer.handleRequest",
            },
          },
          async (route) => {
            await tracer.startActiveSpan(
              "prepare route module",
              { kind: SpanKind.INTERNAL, attributes: { "next.span_type": "RouteModule.prepare" } },
              (prepare) => {
                prepare.end();
              },
            );
            await tracer.startActiveSpan(
              "fetch GET https://query2.finance.yahoo.com/v1/finance/search",
              {
                kind: SpanKind.CLIENT,
                attributes: {
                  "http.method": "GET",
                  "http.status_code": 200,
                  "http.url": "https://query2.finance.yahoo.com/v1/finance/search",
                  "next.span_type": "AppRender.fetch",
                },
              },
              (fetchSpan) => {
                fetchSpan.end();
              },
            );
            await tracer.startActiveSpan(
              "fetch POST https://api.c-2.eu-west-2.aws.neon.tech/sql",
              {
                kind: SpanKind.CLIENT,
                attributes: {
                  "http.method": "POST",
                  "http.status_code": 500,
                  "http.url": "https://api.c-2.eu-west-2.aws.neon.tech/sql",
                  "next.span_type": "AppRender.fetch",
                },
              },
              (failedFetch) => {
                failedFetch.setStatus({ code: SpanStatusCode.ERROR });
                failedFetch.setAttribute("error.type", "500");
                failedFetch.end();
              },
            );
            await withSpan(
              "yahoo.search",
              { "olantis.provider": "yahoo", "olantis.operation": "search" },
              () => "ok",
            );
            await tracer.startActiveSpan(
              "GET /api/fx",
              {
                kind: SpanKind.SERVER,
                attributes: {
                  "http.method": "GET",
                  "http.route": "/api/fx",
                  "http.status_code": 401,
                  "next.route": "/api/fx",
                  "next.span_type": "BaseServer.handleRequest",
                },
              },
              (unauthorized) => {
                unauthorized.end();
              },
            );
            route.end();
          },
        );
        root.end();
      },
    );
    await handle.flush();
    assert.equal(requests.length, 1, "meaningful trace should be exported once");

    const first = requests[0];
    assert.ok(first);
    const payload = JSON.parse(first.toString("utf8")) as {
      resourceSpans: Array<{
        scopeSpans: Array<{
          spans: Array<{
            name: string;
            parentSpanId?: string;
            status: { code: number };
            attributes: Array<{ key: string; value: Record<string, unknown> }>;
          }>;
        }>;
      }>;
    };
    const spans = payload.resourceSpans[0].scopeSpans.flatMap((scope) => scope.spans);
    assert.deepEqual(spans.map((span) => span.name).sort(), [
      "GET /api/fx",
      "GET /api/search",
      "fetch GET https://query2.finance.yahoo.com/v1/finance/search",
      "fetch POST https://api.c-2.eu-west-2.aws.neon.tech/sql",
      "yahoo.search",
    ]);
    const unauthorized = spans.find((span) => span.name === "GET /api/fx");
    assert.ok(unauthorized);
    assert.equal(unauthorized.status.code, 2, "HTTP 401 route spans are exported as errors");
    const failed = spans.find((span) => span.name.includes("api.c-2.eu-west-2"));
    assert.ok(failed);
    const routeSpan = spans.find((span) => span.name === "GET /api/search");
    assert.ok(routeSpan);
    assert.equal(
      routeSpan.parentSpanId,
      undefined,
      "filtered-out parent spans must not leave dangling parent ids",
    );
    assert.equal(failed.status.code, 2);
    const failedAttrs = new Map(failed.attributes.map((entry) => [entry.key, entry.value]));
    assert.deepEqual(failedAttrs.get("error.type"), { stringValue: "500" });
    assert.deepEqual(failedAttrs.get("http.status_code"), { intValue: 500 });
  } finally {
    await handle.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("keeps a route-less root for orphan route-handler traces and propagates the route", async () => {
  const requests: Buffer[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push(Buffer.concat(chunks));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const handle = await startTelemetry({
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${address.port}/v1/traces`,
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_SERVICE_NAME: "olantis-test",
    OTEL_TRACES_SAMPLER: "always_on",
    OTEL_BSP_SCHEDULE_DELAY: "60000",
    OTEL_BSP_MAX_EXPORT_BATCH_SIZE: "16",
  });

  try {
    const tracer = trace.getTracer("orphan-route-handler-test");

    // Reproduce Next losing the root context before tagging the route: the
    // BaseServer.handleRequest root has no route, and only its runHandler child
    // carries next.route.
    await tracer.startActiveSpan(
      "GET",
      {
        kind: SpanKind.SERVER,
        attributes: {
          "http.method": "GET",
          "http.target": "/api/charts",
          "next.span_type": "BaseServer.handleRequest",
        },
      },
      async (root) => {
        await tracer.startActiveSpan(
          "executing api route (app) /api/charts",
          {
            kind: SpanKind.INTERNAL,
            attributes: {
              "next.route": "/api/charts",
              "next.span_type": "AppRouteRouteHandlers.runHandler",
            },
          },
          (runHandler) => {
            runHandler.end();
          },
        );
        root.setAttribute("http.status_code", 200);
        root.end();
      },
    );
    await handle.flush();

    assert.equal(requests.length, 1, "orphan route-handler trace should export once");
    const payload = JSON.parse(requests[0]?.toString("utf8") ?? "{}") as {
      resourceSpans: Array<{
        scopeSpans: Array<{
          spans: Array<{
            name: string;
            spanId: string;
            parentSpanId?: string;
            attributes: Array<{ key: string; value: Record<string, unknown> }>;
          }>;
        }>;
      }>;
    };
    const resourceSpans = payload.resourceSpans[0];
    assert.ok(resourceSpans);
    const spans = resourceSpans.scopeSpans.flatMap((scope) => scope.spans);
    assert.deepEqual(spans.map((span) => span.name).sort(), [
      "GET",
      "executing api route (app) /api/charts",
    ]);

    const root = spans.find((span) => span.name === "GET");
    assert.ok(root);
    assert.equal(root.parentSpanId, undefined, "route-less root stays the trace root");
    const rootAttrs = new Map(root.attributes.map((entry) => [entry.key, entry.value]));
    assert.deepEqual(rootAttrs.get("http.method"), { stringValue: "GET" });
    assert.deepEqual(rootAttrs.get("http.status_code"), { intValue: 200 });
    assert.deepEqual(rootAttrs.get("next.route"), { stringValue: "/api/charts" });
    assert.deepEqual(rootAttrs.get("http.route"), { stringValue: "/api/charts" });

    const runHandler = spans.find((span) => span.name.includes("/api/charts"));
    assert.ok(runHandler);
    assert.equal(runHandler.parentSpanId, root.spanId);
    const runHandlerAttrs = new Map(runHandler.attributes.map((entry) => [entry.key, entry.value]));
    assert.deepEqual(runHandlerAttrs.get("next.route"), { stringValue: "/api/charts" });
    assert.deepEqual(runHandlerAttrs.get("http.route"), { stringValue: "/api/charts" });
  } finally {
    await handle.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("flush waits briefly for a late-ending root span instead of deferring the trace", async () => {
  const requests: Buffer[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push(Buffer.concat(chunks));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const handle = await startTelemetry({
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${address.port}/v1/traces`,
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_SERVICE_NAME: "olantis-test",
    OTEL_TRACES_SAMPLER: "always_on",
    OTEL_BSP_SCHEDULE_DELAY: "60000",
    OTEL_BSP_MAX_EXPORT_BATCH_SIZE: "16",
  });

  try {
    const tracer = trace.getTracer("late-root-test");
    const root = tracer.startSpan("GET /api/late", {
      kind: SpanKind.SERVER,
      attributes: {
        "http.method": "GET",
        "http.route": "/api/late",
        "http.status_code": 200,
        "next.route": "/api/late",
        "next.span_type": "BaseServer.handleRequest",
      },
    });
    context.with(trace.setSpan(context.active(), root), () => {
      const child = tracer.startSpan("yahoo.search", {
        attributes: { "olantis.provider": "yahoo", "olantis.operation": "search" },
      });
      child.end();
    });

    const flush = handle.flush({ waitForRootsMs: 500 });
    setTimeout(() => root.end(), 80);
    await flush;

    assert.equal(requests.length, 1, "late root should still export in the same flush");
    const first = requests[0];
    assert.ok(first);
    const payload = JSON.parse(first.toString("utf8")) as {
      resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ name: string }> }> }>;
    };
    const resourceSpan = payload.resourceSpans[0];
    assert.ok(resourceSpan);
    const spans = resourceSpan.scopeSpans.flatMap((scope) => scope.spans);
    assert.deepEqual(spans.map((span) => span.name).sort(), ["GET /api/late", "yahoo.search"]);
  } finally {
    await handle.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("does not export a partial trace before its root span settles", async () => {
  const requests: Buffer[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push(Buffer.concat(chunks));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const handle = await startTelemetry({
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${address.port}/v1/traces`,
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_SERVICE_NAME: "olantis-test",
    OTEL_TRACES_SAMPLER: "always_on",
    OTEL_BSP_SCHEDULE_DELAY: "20",
    OTEL_BSP_MAX_EXPORT_BATCH_SIZE: "64",
  });

  try {
    const tracer = trace.getTracer("telemetry-partial-test");
    const root = tracer.startSpan("GET /api/slow", {
      kind: SpanKind.SERVER,
      attributes: {
        "http.method": "GET",
        "http.route": "/api/slow",
        "http.status_code": 200,
        "next.route": "/api/slow",
        "next.span_type": "BaseServer.handleRequest",
      },
    });
    const child = tracer.startSpan(
      "fetch GET https://query2.finance.yahoo.com/v1/finance/search",
      {
        kind: SpanKind.CLIENT,
        attributes: {
          "http.method": "GET",
          "http.status_code": 200,
          "http.url": "https://query2.finance.yahoo.com/v1/finance/search",
          "next.span_type": "AppRender.fetch",
        },
      },
      trace.setSpan(context.active(), root),
    );
    child.end();

    // The scheduled delay expires while the root is still running. That must
    // not write a partial trace that later gets lost or replaced.
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(requests.length, 0, "partial trace exported before root ended");

    root.end();
    await handle.flush();
    assert.equal(requests.length, 1, "complete trace exported after root ended");
    const payload = JSON.parse(requests[0]?.toString("utf8") ?? "{}") as {
      resourceSpans: Array<{ scopeSpans: Array<{ spans: Array<{ name: string }> }> }>;
    };
    const resource = payload.resourceSpans[0];
    assert.ok(resource);
    const names = resource.scopeSpans.flatMap((scope) => scope.spans.map((span) => span.name));
    assert.deepEqual(names.sort(), [
      "GET /api/slow",
      "fetch GET https://query2.finance.yahoo.com/v1/finance/search",
    ]);
  } finally {
    await handle.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("exports OTLP/HTTP JSON to a local endpoint with resource attributes and redaction", async () => {
  const requests: Array<{ headers: Record<string, string | string[] | undefined>; body: Buffer }> =
    [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push({ headers: req.headers, body: Buffer.concat(chunks) });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const handle = await startTelemetry({
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${address.port}/v1/traces`,
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Bearer test-ingest-key",
    OTEL_EXPORTER_OTLP_COMPRESSION: "gzip",
    OTEL_SERVICE_NAME: "olantis-test",
    OTEL_RESOURCE_ATTRIBUTES:
      "deployment.environment=test,service.version=9.9.9,user.email=drop%40example.test",
    OTEL_TRACES_SAMPLER: "always_on",
    OTEL_BSP_SCHEDULE_DELAY: "60000",
    OTEL_BSP_MAX_EXPORT_BATCH_SIZE: "16",
  });

  try {
    assert.equal(handle.enabled, true);
    assert.equal(isTelemetryActive(), true);

    const result = await withSpan(
      "GET /api/search?q=personal-name",
      {
        "http.request.method": "GET",
        "http.route": "/api/search",
        "http.target": "/api/search?q=personal-name&token=secret-token",
        "http.url": "https://user:pass@example.test/api/search?q=personal-name#frag",
        "olantis.provider": "yahoo",
        authorization: "Bearer should-not-leave",
        "http.request.header.cookie": "olantis_demo=should-not-leave",
        "user.email": "alice@example.test",
        "db.statement": "select * from holdings where user_id = 'u1'",
      },
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return "ok";
      },
    );
    assert.equal(result, "ok");
    await handle.flush();

    const request = requests[0];
    assert.ok(request, "expected one OTLP export request");
    assert.equal(request.headers.authorization, "Bearer test-ingest-key");
    assert.equal(request.headers["content-encoding"], "gzip");
    assert.match(String(request.headers["content-type"]), /^application\/json/);

    const rawBody = gunzipSync(request.body).toString("utf8");
    assert.doesNotMatch(
      rawBody,
      /should-not-leave|alice@example\.test|personal-name|secret-token|user:pass|select \*/,
    );
    assert.doesNotMatch(rawBody, /drop@example\.test/);

    const payload = JSON.parse(rawBody) as {
      resourceSpans: Array<{
        resource: { attributes: Array<{ key: string; value: { stringValue?: string } }> };
        scopeSpans: Array<{
          spans: Array<{
            name: string;
            attributes: Array<{ key: string; value: Record<string, unknown> }>;
          }>;
        }>;
      }>;
    };
    const resourceSpans = payload.resourceSpans[0];
    assert.ok(resourceSpans);
    const resourceMap = new Map(
      resourceSpans.resource.attributes.map((entry) => [entry.key, entry.value.stringValue]),
    );
    assert.equal(resourceMap.get("service.name"), "olantis-test");
    assert.equal(resourceMap.get("service.version"), "9.9.9");
    assert.equal(resourceMap.get("deployment.environment"), "test");
    assert.equal(resourceMap.has("user.email"), false);

    const spans = resourceSpans.scopeSpans.flatMap((scope) => scope.spans);
    assert.ok(spans.length >= 1);
    const span = spans[0];
    assert.ok(span);
    assert.equal(span.name, "GET /api/search");
    const attrs = new Map(span.attributes.map((entry) => [entry.key, entry.value]));
    assert.deepEqual(attrs.get("http.request.method"), { stringValue: "GET" });
    assert.deepEqual(attrs.get("http.route"), { stringValue: "/api/search" });
    assert.deepEqual(attrs.get("http.target"), { stringValue: "/api/search" });
    assert.deepEqual(attrs.get("http.url"), { stringValue: "https://example.test/api/search" });
    assert.deepEqual(attrs.get("olantis.provider"), { stringValue: "yahoo" });
    for (const forbidden of [
      "authorization",
      "http.request.header.cookie",
      "user.email",
      "db.statement",
    ]) {
      assert.equal(attrs.has(forbidden), false, `${forbidden} must not be exported`);
    }
  } finally {
    await handle.shutdown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
