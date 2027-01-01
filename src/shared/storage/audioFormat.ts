// true when the bytes start a complete audio file the <audio> element can open on its own.
// rejects fragmented-mp4 media segments ("styp"), error pages and other junk before caching.
export function isStandaloneAudioFile(head: Uint8Array): boolean {
  const ascii = (from: number, to: number) => String.fromCharCode(...head.subarray(from, to));
  if (head.length < 12) return false;
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true; // webm / matroska
  if (ascii(4, 8) === "ftyp") return true; // mp4 / m4a with its init header
  const magic = ascii(0, 4);
  if (magic === "OggS" || magic === "fLaC" || magic === "RIFF") return true;
  if (ascii(0, 3) === "ID3" || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return true; // mp3
  return false;
}

const MP4_HEADER_BYTES = 4096;

// Song length from the mp4 header (moov > mvhd), or null when the file isn't mp4 or its header isn't at the start.
export async function readMp4DurationMs(blob: Blob): Promise<number | null> {
  try {
    const view = new DataView(await blob.slice(0, MP4_HEADER_BYTES).arrayBuffer());
    const findBox = (type: string, from: number): number | null => {
      let offset = from;
      while (offset + 8 <= view.byteLength) {
        const size = view.getUint32(offset);
        const name = String.fromCharCode(...[4, 5, 6, 7].map((i) => view.getUint8(offset + i)));
        if (name === type) return offset + 8;
        if (size < 8) return null;
        offset += size;
      }
      return null;
    };
    const moov = findBox("moov", 0);
    const mvhd = moov === null ? null : findBox("mvhd", moov);
    if (mvhd === null) return null;
    const isV1 = view.getUint8(mvhd) === 1;
    const timescale = view.getUint32(mvhd + (isV1 ? 20 : 12));
    const duration = isV1 ? Number(view.getBigUint64(mvhd + 24)) : view.getUint32(mvhd + 16);
    return timescale > 0 && duration > 0 ? Math.round((duration / timescale) * 1000) : null;
  } catch {
    return null;
  }
}
