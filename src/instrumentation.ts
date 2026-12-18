/**
 * Next.js server instrumentation hook.
 *
 * Tracing is strictly opt-in: without OTEL_EXPORTER_OTLP_TRACES_ENDPOINT the
 * register hook returns immediately and no OpenTelemetry package is imported.
 * Edge bundles are skipped because the Node trace SDK cannot run there, and the
 * ingest key is only ever read server-side from the environment.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) return;
  if (process.env.OTEL_SDK_DISABLED?.trim().toLowerCase() === "true") return;

  const { startTelemetry } = await import("@/lib/telemetry");
  await startTelemetry();
}
