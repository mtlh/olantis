import { spawnSync } from "node:child_process";

/** Arguments `taskkill` needs to terminate a process and its descendants. */
export function taskkillArgs(pid) {
  return ["/pid", String(pid), "/T", "/F"];
}

/**
 * Kill a spawned child and everything below it. On Windows terminating the
 * parent alone leaves its children (for example `next dev`'s server and
 * PostCSS worker) running, which silently keeps hundreds of MB of RAM alive
 * after the Electron window closes. POSIX children should be spawned detached
 * so the whole process group can be signalled.
 */
export function killProcessTree(
  child,
  {
    platform = process.platform,
    spawn = spawnSync,
    kill = process.kill,
  } = {},
) {
  if (!child || typeof child.pid !== "number" || child.exitCode !== null) return false;
  if (platform === "win32") {
    spawn("taskkill", taskkillArgs(child.pid), { stdio: "ignore" });
    return true;
  }
  try {
    kill(-child.pid, "SIGKILL");
  } catch {
    // The child may not be a process-group leader; fall back to its own pid.
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // Already gone.
  }
  return true;
}
