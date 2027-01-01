import { describe, expect, it } from "vitest";
import { isStandaloneAudioFile, readMp4DurationMs } from "./audioFormat";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)).concat(Array(16).fill(0)));

describe("isStandaloneAudioFile", () => {
  it("accepts complete webm, mp4, ogg and mp3 files", () => {
    expect(isStandaloneAudioFile(bytes([0x1a, 0x45, 0xdf, 0xa3]))).toBe(true);
    expect(isStandaloneAudioFile(bytes([0, 0, 0, 0x1c], "ftypiso5"))).toBe(true);
    expect(isStandaloneAudioFile(bytes("OggS"))).toBe(true);
    expect(isStandaloneAudioFile(bytes("ID3"))).toBe(true);
  });

  it("rejects fragmented mp4 segments, html and short buffers", () => {
    expect(isStandaloneAudioFile(bytes([0, 0, 0, 0x18], "stypmsdh"))).toBe(false);
    expect(isStandaloneAudioFile(bytes("<!DOCTYPE html>"))).toBe(false);
    expect(isStandaloneAudioFile(new Uint8Array([0x1a, 0x45]))).toBe(false);
  });
});

function box(type: string, body: number[]): number[] {
  const size = body.length + 8;
  return [size >>> 24, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, ...[...type].map((c) => c.charCodeAt(0)), ...body];
}

const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

// jsdom's Blob lacks arrayBuffer(), so hand over just the part the reader uses
function asBlob(bytes: number[]): Blob {
  return { slice: (from: number, to: number) => ({ arrayBuffer: async () => new Uint8Array(bytes.slice(from, to)).buffer }) } as unknown as Blob;
}

describe("readMp4DurationMs", () => {
  it("reads the length from a YouTube style header", async () => {
    const mvhd = box("mvhd", [...u32(0), ...u32(0), ...u32(0), ...u32(44100), ...u32(9397248)]);
    expect(await readMp4DurationMs(asBlob([...box("ftyp", u32(0)), ...box("moov", mvhd)]))).toBe(213_090);
  });

  it("returns null for other files", async () => {
    expect(await readMp4DurationMs(asBlob([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
    expect(await readMp4DurationMs(asBlob([]))).toBeNull();
  });
});
