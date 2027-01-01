import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
const electron = JSON.parse(fs.readFileSync(path.join(root, "node_modules", "electron", "package.json"), "utf8")).version;
const resources = path.join(root, "release", "win-unpacked", "resources");
const asar = path.join(resources, "app.asar");
if (!fs.existsSync(asar)) throw new Error(`Missing ${asar}`);

const file = `Soniq-App-${version}.zip`;
const destination = path.join(root, "release", file);
fs.rmSync(destination, { force: true });
// the in-app updater replaces app.asar only
if (fs.existsSync(path.join(resources, "app.asar.unpacked"))) throw new Error("app.asar.unpacked cannot be shipped in an app update");
const packed = spawnSync("tar", ["-a", "-c", "-f", destination, "app.asar"], { cwd: resources, stdio: "inherit" });
if (packed.status !== 0) throw new Error("Could not pack the app update");

const hash = createHash("sha512");
const stream = fs.createReadStream(destination);
for await (const chunk of stream) hash.update(chunk);
const manifest = {
  version,
  electron,
  file,
  sha512: hash.digest("base64"),
  size: fs.statSync(destination).size,
};
fs.writeFileSync(path.join(root, "release", `Soniq-App-${version}.json`), JSON.stringify(manifest));
console.log(`Packed ${file} (${manifest.size} bytes) for Electron ${electron}`);
