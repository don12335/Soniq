import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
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

export function windowsApplyScript(options: {
  pid: number;
  zipPath: string;
  resourcesDir: string;
  exePath: string;
}): string {
  if (!Number.isInteger(options.pid) || options.pid <= 0) throw new Error("bad pid");
  for (const filePath of [options.zipPath, options.resourcesDir, options.exePath]) {
    if (filePath.includes('"') || filePath.includes("\r") || filePath.includes("\n")) throw new Error("bad path");
  }
  const asar = path.win32.join(options.resourcesDir, "app.asar");
  const unpacked = path.win32.join(options.resourcesDir, "app.asar.unpacked");
  const stage = path.win32.join(path.win32.dirname(options.zipPath), "apply");
  return [
    "@echo off",
    "setlocal",
    ":wait",
    `tasklist /FI "PID eq ${options.pid}" 2>nul | find "${options.pid}" >nul`,
    "if %errorlevel%==0 (",
    "  timeout /t 1 /nobreak >nul",
    "  goto wait",
    ")",
    `if exist "${stage}" rmdir /s /q "${stage}"`,
    `mkdir "${stage}"`,
    `tar -xf "${options.zipPath}" -C "${stage}"`,
    `if not exist "${stage}\\app.asar" exit /b 1`,
    `if exist "${asar}" move /y "${asar}" "${asar}.bak" >nul`,
    `move /y "${stage}\\app.asar" "${asar}" >nul`,
    "if errorlevel 1 (",
    `  if exist "${asar}.bak" move /y "${asar}.bak" "${asar}" >nul`,
    "  exit /b 1",
    ")",
    `if exist "${stage}\\app.asar.unpacked" (`,
    `  if exist "${unpacked}" rmdir /s /q "${unpacked}"`,
    `  move "${stage}\\app.asar.unpacked" "${unpacked}" >nul`,
    ")",
    `start "" "${options.exePath}"`,
    "endlocal",
    "",
  ].join("\r\n");
}

export function launchWindowsAppUpdate(options: {
  zipPath: string;
  resourcesDir: string;
  exePath: string;
}): void {
  const scriptPath = path.join(path.dirname(options.zipPath), "apply-update.cmd");
  fs.writeFileSync(
    scriptPath,
    windowsApplyScript({ pid: process.pid, ...options }),
    "utf8",
  );
  const child = spawn("cmd.exe", ["/d", "/c", scriptPath], {
    detached: true,
    windowsHide: true,
    stdio: "ignore",
  });
  child.unref();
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
  onProgress?: (transferred: number, total: number) => void;
}): Promise<string> {
  if (process.platform !== "win32") throw new AppUpdateUnavailable("app package updates are windows-only");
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
  return destination;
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
