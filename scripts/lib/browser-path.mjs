import { existsSync } from "node:fs";

/**
 * Locate an installed Chrome/Edge for CDP automation. Uses the system browser
 * instead of downloading a bundled Chromium, so the repo adds no dependency
 * and no second copy of a browser to the disk.
 */
export function findBrowserExecutable({
  platform = process.platform,
  env = process.env,
  exists = existsSync,
} = {}) {
  const candidates = [];
  if (env.OLANTIS_BROWSER_PATH) candidates.push(env.OLANTIS_BROWSER_PATH);
  if (env.CHROME_PATH) candidates.push(env.CHROME_PATH);
  if (platform === "win32") {
    const programFiles = env.ProgramFiles || "C:\\Program Files";
    const programFilesX86 = env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const localAppData = env.LOCALAPPDATA || "";
    candidates.push(
      `${programFiles}\\Google\\Chrome\\Application\\chrome.exe`,
      `${programFilesX86}\\Google\\Chrome\\Application\\chrome.exe`,
      `${localAppData}\\Google\\Chrome\\Application\\chrome.exe`,
      `${programFilesX86}\\Microsoft\\Edge\\Application\\msedge.exe`,
      `${programFiles}\\Microsoft\\Edge\\Application\\msedge.exe`,
      `${localAppData}\\Microsoft\\Edge\\Application\\msedge.exe`,
    );
  } else if (platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge",
      "/snap/bin/chromium",
    );
  }
  const found = candidates.find((candidate) => candidate && exists(candidate));
  if (!found) {
    throw new Error(
      `No Chrome or Edge executable found. Set OLANTIS_BROWSER_PATH to a Chromium-based browser.${
        candidates.length ? ` Checked: ${candidates.join(", ")}` : ""
      }`,
    );
  }
  return found;
}
