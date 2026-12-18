// Remove the repo-local development scratch directory (.dev): the Electron
// dev profile, the headless browser profile and the cached demo session.
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { isMainModule } from "./lib/cli.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");
const devDir = path.join(repoRoot, ".dev");

export function directorySize(target) {
  if (!existsSync(target)) return 0;
  const info = statSync(target);
  if (!info.isDirectory()) return info.size;
  let total = 0;
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const child = path.join(target, entry.name);
    if (entry.isDirectory()) total += directorySize(child);
    else if (entry.isFile()) {
      try {
        total += statSync(child).size;
      } catch {
        // A profile lock or cache file may disappear while we walk it.
      }
    }
  }
  return total;
}

function main() {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes("--dry-run");
  if (!existsSync(devDir)) {
    console.log(".dev/: nothing to clean.");
    return;
  }
  const bytes = directorySize(devDir);
  const mb = (bytes / (1024 * 1024)).toFixed(1);
  if (dryRun) {
    console.log(`.dev/: would remove ${mb} MB.`);
    return;
  }
  rmSync(devDir, { recursive: true, force: true });
  console.log(`.dev/: removed ${mb} MB.`);
}

if (isMainModule(import.meta.url)) main();
