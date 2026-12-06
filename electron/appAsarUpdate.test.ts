import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AppUpdateUnavailable,
  appUpdateArchiveUrl,
  appUpdateManifestUrl,
  clearCachedInstallers,
  parseAppUpdateManifest,
  sha512File,
  windowsApplyScript,
} from "./appAsarUpdate";

const manifest = {
  version: "0.1.71",
  electron: "44.0.0",
  file: "Soniq-App-0.1.71.zip",
  sha512: "abc",
  size: 12,
};

describe("app package updates", () => {
  it("builds a GitHub release url for the small package", () => {
    expect(appUpdateManifestUrl("0.1.71")).toBe(
      "https://github.com/don12335/Soniq/releases/download/v0.1.71/Soniq-App-0.1.71.json",
    );
    expect(appUpdateArchiveUrl("0.1.71", "Soniq-App-0.1.71.zip")).toBe(
      "https://github.com/don12335/Soniq/releases/download/v0.1.71/Soniq-App-0.1.71.zip",
    );
  });

  it("rejects a package that needs a different Electron", () => {
    expect(() => parseAppUpdateManifest(JSON.stringify(manifest), "0.1.71", "45.0.0")).toThrow(AppUpdateUnavailable);
  });

  it("rejects a package whose name is not the expected archive", () => {
    expect(() =>
      parseAppUpdateManifest(JSON.stringify({ ...manifest, file: "Soniq-Setup-0.1.71.exe" }), "0.1.71", "44.0.0"),
    ).toThrow(AppUpdateUnavailable);
  });

  it("waits for this process, swaps app.asar, and starts Soniq again", () => {
    const script = windowsApplyScript({
      pid: 42,
      zipPath: "C:\\Users\\me\\AppData\\Roaming\\Soniq\\updates\\Soniq-App-0.1.71.zip",
      resourcesDir: "C:\\Users\\me\\AppData\\Local\\Programs\\Soniq\\resources",
      exePath: "C:\\Users\\me\\AppData\\Local\\Programs\\Soniq\\Soniq.exe",
    });
    expect(script).toContain('tasklist /FI "PID eq 42"');
    expect(script).toContain("app.asar");
    expect(script).toContain('start "" "C:\\Users\\me\\AppData\\Local\\Programs\\Soniq\\Soniq.exe"');
    expect(script).not.toContain("Soniq-Setup");
  });

  it("checks a file checksum", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soniq-update-"));
    const file = path.join(dir, "payload.bin");
    fs.writeFileSync(file, "soniq");
    const expected = createHash("sha512").update("soniq").digest("base64");
    await expect(sha512File(file)).resolves.toBe(expected);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("removes cached setup installers", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "soniq-cache-"));
    const local = path.join(root, "Local");
    const cache = path.join(local, "soniq-updater", "pending");
    fs.mkdirSync(cache, { recursive: true });
    fs.writeFileSync(path.join(local, "soniq-updater", "installer.exe"), "old");
    fs.writeFileSync(path.join(cache, "Soniq-Setup-0.1.70.exe"), "setup");
    fs.writeFileSync(path.join(cache, "keep.txt"), "notes");
    clearCachedInstallers(local);
    expect(fs.existsSync(path.join(local, "soniq-updater", "installer.exe"))).toBe(false);
    expect(fs.existsSync(path.join(cache, "Soniq-Setup-0.1.70.exe"))).toBe(false);
    expect(fs.readFileSync(path.join(cache, "keep.txt"), "utf8")).toBe("notes");
    fs.rmSync(root, { recursive: true, force: true });
  });
});
