import { readFileSync, writeFileSync } from "node:fs";

// Build the web-only CI config from the canonical .pulse.json: the Electron
// probe cannot run on the headless ubuntu runner (see docs/pulse.md). Only the
// probe action is removed; every URL and budget stays exactly as committed.
const source = process.argv[2] ?? ".pulse.json";
const out = process.argv[3] ?? ".pulse-web.json";
const config = JSON.parse(readFileSync(source, "utf8"));
if (Array.isArray(config.actions)) {
  config.actions = config.actions.filter((action) => action?.kind !== "probe");
}
writeFileSync(out, `${JSON.stringify(config, null, 2)}\n`);
console.warn(`wrote ${out} (canonical config retained; probe actions removed)`);
