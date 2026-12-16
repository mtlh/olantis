import path from "node:path";
import { fileURLToPath } from "node:url";

/** True when a script was executed directly rather than imported by a test. */
export function isMainModule(moduleUrl, argvEntry = process.argv[1]) {
  if (!argvEntry) return false;
  const entry = path.resolve(argvEntry);
  const self = fileURLToPath(moduleUrl);
  return process.platform === "win32" ? entry.toLowerCase() === self.toLowerCase() : entry === self;
}
