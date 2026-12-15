import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Source-level guards for the Pulse performance work. These components render
// through Next's server/client split, so there is no DOM harness in this
// suite; the electron tests use the same read-and-assert style. The guards
// pin the *mechanism* (deferred chunk, gated chart, heading level) rather
// than any byte count — budgets in .pulse.json pin the numbers.

const read = (relative: string) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

test("landing principle titles are h2, keeping heading order sequential", () => {
  const page = read("src/app/page.tsx");
  assert.match(page, /<h2 className="text-lg font-medium/);
  assert.doesNotMatch(page, /<h3 className="text-lg font-medium/);
});

test("the deployment banner chunk stays out of the critical bundle", () => {
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /DeferredDeploymentBanner/);
  assert.doesNotMatch(layout, /from "@\/components\/DeploymentUpdateBanner"/);

  const deferred = read("src/components/DeferredDeploymentBanner.tsx");
  assert.match(deferred, /useAfterFirstPaint\(\)/, "mount waits for first paint");
  assert.match(deferred, /ssr: false/, "the banner is a split chunk, not SSR'd");
  assert.match(deferred, /import\("@\/components\/DeploymentUpdateBanner"\)/);
});

test("the overview chart waits for first paint instead of loading Recharts eagerly", () => {
  const dashboard = read("src/components/Dashboard.tsx");
  const gate = dashboard.indexOf("showBelowFold ? (");
  assert.ok(gate > 0, "the overview section is gated on the after-first-paint flag");
  const gated = dashboard.slice(gate, gate + 2_000);
  assert.match(gated, /<ValueTimeChart/, "the chart renders once the flag flips");
  assert.match(gated, /<ChartFallback \/>/, "its frame shows while the chunk is deferred");
});
