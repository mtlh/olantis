// Prepare a fresh worktree for development without a full reinstall:
// - hardlink node_modules and electron/node_modules from a sibling worktree
//   whose lockfile matches (real paths inside this worktree, so Turbopack is
//   happy, and almost zero extra disk space), falling back to `npm ci`;
// - copy .env.local from the primary checkout if this worktree has none.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";
import { isMainModule } from "./lib/cli.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");

export function parseWorktreeList(text) {
  return String(text)
    .split(/\r?\n/)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length).trim())
    .filter(Boolean);
}

export function hashFile(file) {
  try {
    return createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

export function findMatchingDependencySource({
  repoRoot: root,
  dependencyRel,
  lockRel,
  candidates,
}) {
  const targetLock = hashFile(path.join(root, lockRel));
  if (!targetLock) return null;
  for (const candidate of candidates) {
    if (path.resolve(candidate) === path.resolve(root)) continue;
    const sourceDir = path.join(candidate, dependencyRel);
    if (!existsSync(sourceDir)) continue;
    if (hashFile(path.join(candidate, lockRel)) === targetLock) return sourceDir;
  }
  return null;
}

export function copyTreeWithHardlinks(
  source,
  target,
  { link = linkSync, copy = copyFileSync, symlink = symlinkSync } = {},
) {
  const stats = { files: 0, linked: 0, copied: 0, skipped: 0 };

  function visit(relative) {
    const sourceDir = path.join(source, relative);
    const targetDir = path.join(target, relative);
    mkdirSync(targetDir, { recursive: true });
    for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
      const childRelative = path.join(relative, entry.name);
      const sourcePath = path.join(source, childRelative);
      const targetPath = path.join(target, childRelative);
      const info = lstatSync(sourcePath);
      if (info.isSymbolicLink()) {
        try {
          symlink(readlinkSync(sourcePath), targetPath);
          stats.linked += 1;
        } catch {
          stats.skipped += 1;
        }
        continue;
      }
      if (info.isDirectory()) {
        visit(childRelative);
        continue;
      }
      if (!info.isFile()) {
        stats.skipped += 1;
        continue;
      }
      try {
        link(sourcePath, targetPath);
        stats.linked += 1;
      } catch {
        copy(sourcePath, targetPath);
        stats.copied += 1;
      }
      stats.files += 1;
    }
  }

  visit("");
  return stats;
}

export function listWorktrees(root) {
  try {
    return parseWorktreeList(
      execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: root, encoding: "utf8" }),
    );
  } catch {
    return [];
  }
}

function candidateWorktrees(root, explicitSource) {
  const candidates = [];
  for (const candidate of [
    explicitSource,
    process.env.OLANTIS_DEPS_SOURCE,
    ...listWorktrees(root),
  ]) {
    if (typeof candidate === "string" && candidate.trim() !== "")
      candidates.push(path.resolve(candidate));
  }
  return [...new Set(candidates)];
}

function pathKind(target) {
  try {
    const info = lstatSync(target);
    if (info.isSymbolicLink()) return "symlink";
    return info.isDirectory() ? "directory" : "file";
  } catch {
    return null;
  }
}

function optionValue(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1) {
    const prefix = `${name}=`;
    const inline = argv.find((arg) => arg.startsWith(prefix));
    return inline ? inline.slice(prefix.length) : undefined;
  }
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} needs a value.`);
  return value;
}

function installDependencies(args, cwd) {
  const npmCli = process.env.npm_execpath;
  const useNpmCli = typeof npmCli === "string" && npmCli !== "" && existsSync(npmCli);
  const command = useNpmCli ? process.execPath : process.platform === "win32" ? "npm.cmd" : "npm";
  const commandArgs = useNpmCli ? [npmCli, ...args] : args;
  const result = spawnSync(command, commandArgs, {
    cwd,
    stdio: "inherit",
    shell: !useNpmCli && process.platform === "win32",
  });
  return result.status === 0;
}

const DEPENDENCIES = [
  {
    label: "node_modules",
    targetRel: "node_modules",
    lockRel: "package-lock.json",
    installArgs: ["ci", "--no-audit", "--no-fund"],
    installCwd: (root) => root,
  },
  {
    label: "electron/node_modules",
    targetRel: path.join("electron", "node_modules"),
    lockRel: path.join("electron", "package-lock.json"),
    installArgs: ["--prefix", "electron", "ci", "--no-audit", "--no-fund"],
    installCwd: (root) => root,
  },
];

function copyEnvFile(root, candidates, dryRun) {
  const target = path.join(root, ".env.local");
  if (existsSync(target)) {
    console.log(".env.local: already present.");
    return true;
  }
  const source = candidates.find((candidate) => existsSync(path.join(candidate, ".env.local")));
  if (!source) {
    console.warn(
      ".env.local: not found in any checkout; copy it from the primary checkout or run `vercel env pull .env.local`.",
    );
    return false;
  }
  if (dryRun) {
    console.log(`.env.local: would copy from ${source}`);
    return true;
  }
  copyFileSync(path.join(source, ".env.local"), target);
  if (process.platform !== "win32") chmodSync(target, 0o600);
  console.log(`.env.local: copied from ${source}`);
  return true;
}

function main() {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes("--dry-run");
  const noEnv = argv.includes("--no-env");
  const noInstall = argv.includes("--no-install");
  const force = argv.includes("--force");
  const explicitSource = optionValue(argv, "--source");
  const candidates = candidateWorktrees(repoRoot, explicitSource);
  let failed = false;

  if (!noEnv) copyEnvFile(repoRoot, candidates, dryRun);

  for (const dependency of DEPENDENCIES) {
    const target = path.join(repoRoot, dependency.targetRel);
    let kind = pathKind(target);
    if (kind === "symlink" && force && !dryRun) {
      // A directory junction points outside this worktree and Turbopack rejects
      // the resolved `next` package. Replace it with a local hardlinked tree.
      rmSync(target, { recursive: true, force: true });
      kind = null;
    }
    if (kind === "symlink") {
      console.warn(
        `${dependency.label}: is a symlink/junction; run with --force to replace it with a local hardlinked copy (Turbopack needs real paths inside the worktree).`,
      );
      continue;
    }
    if (kind === "directory") {
      console.log(`${dependency.label}: already present.`);
      continue;
    }
    if (kind === "file") {
      console.error(`${dependency.label}: exists as a file, not a directory; remove it and rerun.`);
      failed = true;
      continue;
    }
    const source = findMatchingDependencySource({
      repoRoot,
      dependencyRel: dependency.targetRel,
      lockRel: dependency.lockRel,
      candidates,
    });
    if (dryRun) {
      console.log(
        `${dependency.label}: ${source ? `would hardlink from ${source}` : "would run npm ci (no matching sibling checkout)"}`,
      );
      continue;
    }
    if (source) {
      const started = Date.now();
      const stats = copyTreeWithHardlinks(source, target);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(
        `${dependency.label}: linked ${stats.files} files from ${source} (${stats.linked} hardlinks, ${stats.copied} copied, ${stats.skipped} skipped) in ${seconds}s.`,
      );
      continue;
    }
    if (noInstall) {
      console.error(
        `${dependency.label}: missing and no matching source; run \`npm ci\` or allow the installer.`,
      );
      failed = true;
      continue;
    }
    console.log(
      `${dependency.label}: no matching sibling checkout; running npm ${dependency.installArgs.join(" ")}...`,
    );
    if (!installDependencies(dependency.installArgs, dependency.installCwd(repoRoot))) {
      console.error(`${dependency.label}: install failed.`);
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
}

if (isMainModule(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
