import assert from "node:assert/strict";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
const loadModule = createRequire(import.meta.url);
const { buildConfig, createTelemetry, sanitizeAttributes, sanitizeSpanName, sanitizeUrlValue } =
  loadModule("../electron/telemetry.cjs") as {
    buildConfig: (env: Record<string, string | undefined>) => {
      resourceAttributes: Record<string, string>;
      serviceVersion: string | null;
      headers: Record<string, string>;
      compression: string;
    } | null;
    createTelemetry: (options?: {
      env?: Record<string, string | undefined>;
      fetchImpl?: (
        url: string,
        init: { headers: Record<string, string>; body: Buffer | string },
      ) => Promise<{ ok: boolean; status: number }>;
      appVersion?: string | null;
    }) => {
      enabled: boolean;
      withSpan: <T>(
        name: string,
        attrs: Record<string, string>,
        fn: (span: unknown) => T | Promise<T>,
      ) => Promise<T>;
      flush: () => Promise<void>;
      shutdown: () => Promise<void>;
    };
    sanitizeAttributes: (attrs: Record<string, unknown>) => Record<string, unknown>;
    sanitizeSpanName: (name: string) => string;
    sanitizeUrlValue: (value: string) => string;
  };

test("desktop telemetry is a no-op without an OTLP traces endpoint", async () => {
  let fetched = false;
  const telemetry = createTelemetry({
    env: {},
    fetchImpl: () => {
      fetched = true;
      return Promise.resolve({ ok: true, status: 200 });
    },
  });
  assert.equal(telemetry.enabled, false);
  assert.equal(await telemetry.withSpan("startup", { authorization: "secret" }, () => 7), 7);
  await telemetry.flush();
  await telemetry.shutdown();
  assert.equal(fetched, false);
});

test("desktop config defaults to olantis-desktop and drops unsafe resource attributes", () => {
  const config = buildConfig({
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://pulse.example.test/v1/traces",
    OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Bearer test-key",
    OTEL_RESOURCE_ATTRIBUTES: "service.version=0.1.0,user.email=leak%40example.test,host.name=box",
    OTEL_EXPORTER_OTLP_COMPRESSION: "gzip",
  });
  assert.ok(config);
  assert.deepEqual(config.resourceAttributes, {
    "service.version": "0.1.0",
    "service.name": "olantis-desktop",
    "deployment.environment": "desktop",
  });
  assert.equal(config.serviceVersion, "0.1.0");
  assert.deepEqual(config.headers, { Authorization: "Bearer test-key" });
  assert.equal(config.compression, "gzip");
  assert.equal(
    buildConfig({
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://pulse.example.test/v1/traces",
      OTEL_SDK_DISABLED: "true",
    }),
    null,
  );
  assert.equal(
    buildConfig({
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://pulse.example.test/v1/traces",
      OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
    }),
    null,
  );
});

test("desktop redaction keeps allowlisted attributes and strips secrets/URL queries", () => {
  assert.deepEqual(
    sanitizeAttributes({
      "ipc.channel": "olantis:changes:check",
      "olantis.provider": "github",
      "http.request.method": "GET",
      "http.url": "https://user:pass@api.github.com/repos/mtlh/olantis/releases?token=secret#x",
      "http.target": "/releases?page=2",
      authorization: "Bearer secret",
      "http.request.header.cookie": "session=secret",
      "user.email": "alice@example.test",
      "db.statement": "select * from secrets",
      "request.body": "{password: hunter2}",
      "not.allowlisted": "value",
    }),
    {
      "ipc.channel": "olantis:changes:check",
      "olantis.provider": "github",
      "http.request.method": "GET",
      "http.url": "https://api.github.com/repos/mtlh/olantis/releases",
      "http.target": "/releases",
    },
  );
  assert.equal(
    sanitizeUrlValue("https://user:pass@example.test/path?q=1#frag"),
    "https://example.test/path",
  );
  assert.equal(
    sanitizeSpanName("fetch https://example.test/search?q=personal"),
    "fetch https://example.test/search",
  );
  assert.equal(sanitizeSpanName(""), "(unnamed)");
});

interface CapturedRequest {
  url: string;
  init: { headers: Record<string, string>; body: Buffer | string };
}

interface OtlpAttribute {
  key: string;
  value: { stringValue?: string; intValue?: string; boolValue?: boolean };
}

interface OtlpPayload {
  resourceSpans: Array<{
    resource: { attributes: OtlpAttribute[] };
    scopeSpans: Array<{
      spans: Array<{ name: string; status: { code: number }; attributes: OtlpAttribute[] }>;
    }>;
  }>;
}

test("desktop exporter posts gzipped OTLP JSON with redacted spans", async () => {
  const requests: CapturedRequest[] = [];
  const telemetry = createTelemetry({
    env: {
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "https://pulse.example.test/v1/traces",
      OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Bearer test-key",
      OTEL_EXPORTER_OTLP_COMPRESSION: "gzip",
      OTEL_SERVICE_NAME: "olantis-desktop",
      OTEL_RESOURCE_ATTRIBUTES:
        "deployment.environment=desktop,service.version=0.1.0,user.email=x%40y.test",
    },
    appVersion: "0.1.0",
    fetchImpl: (url, init) => {
      requests.push({ url, init });
      return Promise.resolve({ ok: true, status: 200 });
    },
  });

  const value = await telemetry.withSpan(
    "github.fetch https://api.github.com/repos/mtlh/olantis/releases?page=2",
    {
      "olantis.provider": "github",
      "ipc.channel": "olantis:changes:check",
      "http.url": "https://user:pass@api.github.com/repos/mtlh/olantis/releases?token=secret",
      authorization: "Bearer secret",
      "user.email": "alice@example.test",
    },
    () => "done",
  );
  assert.equal(value, "done");
  await assert.rejects(
    telemetry.withSpan("ipc failure", { "ipc.channel": "olantis:fail" }, () =>
      Promise.reject(new TypeError("boom")),
    ),
    /boom/,
  );
  await telemetry.flush();

  assert.equal(requests.length, 1);
  const request = requests[0];
  assert.equal(request.url, "https://pulse.example.test/v1/traces");
  assert.equal(request.init.headers.Authorization, "Bearer test-key");
  assert.equal(request.init.headers["Content-Encoding"], "gzip");
  assert.match(request.init.headers["Content-Type"], /^application\/json/);

  const raw = gunzipSync(Buffer.from(request.init.body)).toString("utf8");
  assert.doesNotMatch(
    raw,
    /Alice|alice@example\.test|Bearer secret|password|token=secret|user:pass|x@y\.test/,
  );

  const payload = JSON.parse(raw) as OtlpPayload;
  const resource = new Map(
    payload.resourceSpans[0].resource.attributes.map((entry) => [
      entry.key,
      entry.value.stringValue,
    ]),
  );
  assert.equal(resource.get("service.name"), "olantis-desktop");
  assert.equal(resource.get("service.version"), "0.1.0");
  assert.equal(resource.get("deployment.environment"), "desktop");
  assert.equal(resource.has("user.email"), false);

  const spans = payload.resourceSpans[0].scopeSpans[0].spans;
  assert.equal(spans.length, 2);
  const success = spans[0];
  assert.equal(success.name, "github.fetch https://api.github.com/repos/mtlh/olantis/releases");
  const attrs = new Map(
    success.attributes.map((entry) => [entry.key, entry.value.stringValue ?? entry.value]),
  );
  assert.equal(attrs.has("authorization"), false);
  assert.equal(attrs.has("user.email"), false);
  assert.equal(attrs.get("http.url"), "https://api.github.com/repos/mtlh/olantis/releases");
  assert.equal(attrs.get("olantis.outcome"), "ok");
  assert.equal(success.status.code, 0);

  const failure = spans[1];
  assert.equal(failure.name, "ipc failure");
  assert.equal(failure.status.code, 2);
  const failureAttrs = new Map(
    failure.attributes.map((entry) => [entry.key, entry.value.stringValue ?? entry.value]),
  );
  assert.equal(failureAttrs.get("error.type"), "TypeError");
});
