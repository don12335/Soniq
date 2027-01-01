import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import type { IncomingMessage } from "node:http";

const RELEASE_HOST = "github.com";
const REDIRECT_HOSTS = new Set([
  "github.com",
  "release-assets.githubusercontent.com",
  "objects.githubusercontent.com",
  "github-releases.githubusercontent.com",
]);
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export class AppUpdateUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppUpdateUnavailable";
  }
}

export interface AppUpdateManifest {
  version: string;
  electron: string;
  file: string;
  sha512: string;
  size: number;
}

export function appUpdateManifestUrl(version: string): string {
  assertVersion(version);
  return `https://github.com/don12335/Soniq/releases/download/v${version}/Soniq-App-${version}.json`;
}

export function appUpdateArchiveUrl(version: string, file: string): string {
  assertVersion(version);
  if (file !== `Soniq-App-${version}.zip`) throw new AppUpdateUnavailable("unexpected update file");
  return `https://github.com/don12335/Soniq/releases/download/v${version}/${file}`;
}

export function parseAppUpdateManifest(raw: string, expectedVersion: string, runningElectron: string): AppUpdateManifest {
  assertVersion(expectedVersion);
  const data = JSON.parse(raw) as Partial<AppUpdateManifest>;
  if (data.version !== expectedVersion) throw new AppUpdateUnavailable("update manifest is for a different version");
  if (data.electron !== runningElectron) throw new AppUpdateUnavailable("update needs a newer Electron runtime");
  if (typeof data.file !== "string" || typeof data.sha512 !== "string" || typeof data.size !== "number") {
    throw new AppUpdateUnavailable("update manifest is incomplete");
  }
  appUpdateArchiveUrl(expectedVersion, data.file);
  return {
    version: data.version,
    electron: data.electron,
    file: data.file,
    sha512: data.sha512,
    size: data.size,
  };
}

export function sha512File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha512");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("base64")));
  });
}

const stagedPath = (resourcesDir: string) => path.join(resourcesDir, "app.asar.next");
const backupPath = (resourcesDir: string) => path.join(resourcesDir, "app.asar.bak");

// Runs after Soniq exits, because Windows keeps app.asar locked until then.
// Soniq's own exe runs it in Node mode: it is a GUI program, so unlike cmd.exe
// and the tools a batch file calls, it never opens a console window.
export const APPLY_SCRIPT = `"use strict";
const fs = require("node:fs");
const { spawn } = require("node:child_process");
process.noAsar = true;
const [pid, asar, exe] = process.argv.slice(2);
const next = asar + ".next";
const backup = asar + ".bak";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isRunning = () => {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
};
// helper processes and virus scanners can hold the file a little longer
const rename = async (from, to) => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return fs.renameSync(from, to);
    } catch (err) {
      if (err.code === "ENOENT" || attempt >= 40) throw err;
      await sleep(250);
    }
  }
};
(async () => {
  for (let i = 0; i < 120 && isRunning(); i += 1) await sleep(250);
  try {
    fs.accessSync(next);
    fs.rmSync(backup, { force: true });
    await rename(asar, backup);
    try {
      await rename(next, asar);
    } catch (err) {
      await rename(backup, asar);
      throw err;
    }
  } finally {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    spawn(exe, [], { detached: true, stdio: "ignore", env }).unref();
  }
})();
`;

/** Starts the swap helper. Quit the app once this resolves. */
export function launchAppUpdate(options: {
  directory: string;
  resourcesDir: string;
  exePath: string;
}): Promise<void> {
  const scriptPath = path.join(options.directory, "apply-update.cjs");
  fs.mkdirSync(options.directory, { recursive: true });
  fs.writeFileSync(scriptPath, APPLY_SCRIPT, "utf8");
  return new Promise((resolve, reject) => {
    const child = spawn(
      options.exePath,
      [scriptPath, String(process.pid), path.join(options.resourcesDir, "app.asar"), options.exePath],
      { detached: true, stdio: "ignore", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } },
    );
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

/** Unpacks the new app.asar next to the current one, so applying it is only a rename. */
export async function stageAppUpdate(zipPath: string, resourcesDir: string): Promise<void> {
  const staged = stagedPath(resourcesDir);
  const tar = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
  const child = spawn(tar, ["-xOf", zipPath, "app.asar"], {
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  try {
    const [code] = await Promise.all([exited, pipeline(child.stdout, fs.createWriteStream(staged))]);
    if (code !== 0 || fs.statSync(staged).size === 0) throw new Error("could not unpack the update");
  } catch (err) {
    fs.rmSync(staged, { force: true });
    throw err;
  }
  fs.rmSync(zipPath, { force: true });
}

/** Removes downloads and the previous app.asar once the app has started again. */
export async function clearAppUpdateLeftovers(directory: string, resourcesDir: string): Promise<void> {
  const results = await Promise.allSettled(
    [directory, stagedPath(resourcesDir), backupPath(resourcesDir)].map((target) =>
      fs.promises.rm(target, { recursive: true, force: true }),
    ),
  );
  for (const result of results) {
    if (result.status === "rejected") console.warn("[updater] could not remove update files:", result.reason);
  }
}

/** An install under Program Files needs the setup program, which can ask for admin rights. */
function assertWritable(resourcesDir: string): void {
  const probe = stagedPath(resourcesDir);
  try {
    fs.writeFileSync(probe, "");
    fs.rmSync(probe);
  } catch {
    throw new AppUpdateUnavailable("install folder is not writable");
  }
}

/** Old in-app updates left a full Soniq-Setup.exe in LocalAppData. Drop those copies. */
export function clearCachedInstallers(localAppData: string): void {
  const root = path.join(localAppData, "soniq-updater");
  if (!fs.existsSync(root)) return;
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (entry.name === "installer.exe" || /^Soniq-Setup-.*\.exe$/i.test(entry.name)) {
        fs.rmSync(full, { force: true });
      }
    }
  };
  walk(root);
}

export async function downloadAppUpdate(options: {
  version: string;
  electronVersion: string;
  directory: string;
  resourcesDir: string;
  onProgress?: (transferred: number, total: number) => void;
}): Promise<void> {
  if (process.platform !== "win32") throw new AppUpdateUnavailable("app package updates are windows-only");
  assertWritable(options.resourcesDir);
  const manifestResponse = await request(appUpdateManifestUrl(options.version));
  if (manifestResponse.status === 404) throw new AppUpdateUnavailable("app package is not published");
  if (manifestResponse.status !== 200) throw new Error(`update manifest failed with ${manifestResponse.status}`);
  const manifest = parseAppUpdateManifest(
    await readBody(manifestResponse.stream, 64 * 1024),
    options.version,
    options.electronVersion,
  );

  fs.mkdirSync(options.directory, { recursive: true });
  const destination = path.join(options.directory, manifest.file);
  const partial = `${destination}.partial`;
  const archive = await request(appUpdateArchiveUrl(options.version, manifest.file));
  if (archive.status !== 200) throw new Error(`update download failed with ${archive.status}`);
  const total = Number(archive.headers["content-length"]) || manifest.size || 0;
  await writeBody(archive.stream, partial, total, options.onProgress);
  const actual = await sha512File(partial);
  if (actual !== manifest.sha512) {
    fs.rmSync(partial, { force: true });
    throw new Error("update checksum does not match");
  }
  fs.rmSync(destination, { force: true });
  fs.renameSync(partial, destination);
  await stageAppUpdate(destination, options.resourcesDir);
}

function assertVersion(version: string): void {
  if (!VERSION_PATTERN.test(version)) throw new AppUpdateUnavailable("unexpected version");
}

function request(url: string, redirects = 0): Promise<{ status: number; headers: IncomingMessage["headers"]; stream: IncomingMessage }> {
  const current = new URL(url);
  if (current.protocol !== "https:" || (redirects === 0 && current.hostname !== RELEASE_HOST) || !REDIRECT_HOSTS.has(current.hostname)) {
    return Promise.reject(new AppUpdateUnavailable("update host is not allowed"));
  }
  return new Promise((resolve, reject) => {
    const req = https.get(current, { headers: { "user-agent": "Soniq", accept: "*/*" } }, (res) => {
      const status = res.statusCode ?? 0;
      const location = res.headers.location;
      if (status >= 300 && status < 400 && location) {
        res.resume();
        if (redirects >= 5) {
          reject(new Error("too many update redirects"));
          return;
        }
        request(new URL(location, current).href, redirects + 1).then(resolve, reject);
        return;
      }
      resolve({ status, headers: res.headers, stream: res });
    });
    req.on("error", reject);
  });
}

function readBody(stream: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        stream.destroy();
        reject(new Error("update manifest is too large"));
        return;
      }
      chunks.push(chunk);
    });
    stream.on("error", reject);
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function writeBody(
  stream: IncomingMessage,
  filePath: string,
  total: number,
  onProgress?: (transferred: number, total: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(filePath);
    let transferred = 0;
    stream.on("data", (chunk: Buffer) => {
      transferred += chunk.length;
      onProgress?.(transferred, total);
    });
    stream.on("error", reject);
    file.on("error", reject);
    file.on("finish", () => resolve());
    stream.pipe(file);
  });
}
