import { readFileSync, writeFileSync } from "node:fs";

// Build the probe-only Windows config from the canonical .pulse.json. The
// manual Electron workflow builds the branch and measures the probe against
// the local preview; the web pages/UI actions are gated by the ubuntu
// baseline/PR workflows, not on the Windows runner. Only other actions are
// removed; URLs, probe env placeholders and budgets stay exactly as committed.
const source = process.argv[2] ?? ".pulse.json";
const out = process.argv[3] ?? ".pulse-electron.json";
const config = JSON.parse(readFileSync(source, "utf8"));
if (Array.isArray(config.actions)) {
  config.actions = config.actions.filter((action) => action?.kind === "probe");
}
if (!Array.isArray(config.actions) || config.actions.length === 0) {
  throw new Error(`${source} has no probe action to build ${out} from`);
}
writeFileSync(out, `${JSON.stringify(config, null, 2)}\n`);
console.warn(`wrote ${out} (canonical config retained; probe actions only)`);
