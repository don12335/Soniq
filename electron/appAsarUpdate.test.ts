import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  APPLY_SCRIPT,
  AppUpdateUnavailable,
  appUpdateArchiveUrl,
  appUpdateManifestUrl,
  clearAppUpdateLeftovers,
  clearCachedInstallers,
  parseAppUpdateManifest,
  sha512File,
  stageAppUpdate,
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

  describe("applying", () => {
    let dir: string;
    let asar: string;
    const exitedPid = () => spawnSync(process.execPath, ["-e", ""]).pid;
    const apply = () => {
      const script = path.join(dir, "apply-update.cjs");
      fs.writeFileSync(script, APPLY_SCRIPT);
      return spawnSync(process.execPath, [script, String(exitedPid()), asar, process.execPath]);
    };

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "soniq apply "));
      asar = path.join(dir, "app.asar");
      fs.writeFileSync(asar, "old");
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    it("swaps in the staged app.asar and keeps the previous one", () => {
      fs.writeFileSync(`${asar}.next`, "new");
      fs.writeFileSync(`${asar}.bak`, "older");
      expect(apply().status).toBe(0);
      expect(fs.readFileSync(asar, "utf8")).toBe("new");
      expect(fs.readFileSync(`${asar}.bak`, "utf8")).toBe("old");
      expect(fs.existsSync(`${asar}.next`)).toBe(false);
    });

    it("leaves the app alone when nothing is staged", () => {
      apply();
      expect(fs.readFileSync(asar, "utf8")).toBe("old");
    });

    it("removes leftovers but not the running app", async () => {
      const downloads = path.join(dir, "updates");
      fs.mkdirSync(downloads);
      fs.writeFileSync(path.join(downloads, "Soniq-App-0.1.80.zip"), "zip");
      fs.writeFileSync(`${asar}.bak`, "older");
      await clearAppUpdateLeftovers(downloads, dir);
      expect(fs.readdirSync(dir)).toEqual(["app.asar"]);
    });

    it.runIf(process.platform === "win32")("unpacks app.asar byte for byte", async () => {
      const payload = randomBytes(300_000);
      const source = path.join(dir, "source");
      fs.mkdirSync(source);
      fs.writeFileSync(path.join(source, "app.asar"), payload);
      const zip = path.join(dir, "update.zip");
      const tar = path.join(process.env.SystemRoot!, "System32", "tar.exe");
      expect(spawnSync(tar, ["-a", "-c", "-f", zip, "app.asar"], { cwd: source }).status).toBe(0);
      await stageAppUpdate(zip, dir);
      expect(fs.readFileSync(`${asar}.next`).equals(payload)).toBe(true);
      expect(fs.existsSync(zip)).toBe(false);
    });

    it.runIf(process.platform === "win32")("rejects a damaged archive", async () => {
      const zip = path.join(dir, "update.zip");
      fs.writeFileSync(zip, "not a zip");
      await expect(stageAppUpdate(zip, dir)).rejects.toThrow("could not unpack");
      expect(fs.existsSync(`${asar}.next`)).toBe(false);
    });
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
