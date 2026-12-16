import { asArray, asRecord } from "@/shared/utils/json";

export interface VideoFormat {
  itag: number;
  url: string;
  mimeType: string;
  bitrate: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}

export interface ResolvedVideoStream {
  url: string;
  mimeType: string;
  itag: number;
  width: number;
  height: number;
  hasAudio: boolean;
  expiresAt: string | null;
}

// An art track is a still cover YouTube Music wraps in a video container. There
// is nothing to watch, so the preview stays closed for it.
export const ART_TRACK_VIDEO_TYPE = "MUSIC_VIDEO_TYPE_ATV";

const WATCHABLE_VIDEO_TYPES = new Set([
  "MUSIC_VIDEO_TYPE_OMV",
  "MUSIC_VIDEO_TYPE_UGC",
]);

/** Official and user videos only. Art tracks and still covers stay closed. */
export function isWatchableMusicVideo(videoType: string | null, formats: VideoFormat[]): boolean {
  if (videoType === ART_TRACK_VIDEO_TYPE) return false;
  if (videoType) return WATCHABLE_VIDEO_TYPES.has(videoType);
  return formats.some((format) => format.fps >= 12);
}

function toVideoFormat(raw: unknown, hasAudio: boolean): VideoFormat | null {
  const format = asRecord(raw);
  if (!format) return null;
  const { itag, url, mimeType } = format;
  if (typeof itag !== "number" || typeof url !== "string" || typeof mimeType !== "string") return null;
  if (!mimeType.startsWith("video/")) return null;
  const width = Number(format.width);
  const height = Number(format.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || height <= 0) return null;
  const rawFps = Number(format.fps);
  return {
    itag,
    url,
    mimeType,
    bitrate: typeof format.bitrate === "number" ? format.bitrate : Number(format.averageBitrate) || 0,
    width,
    height,
    // A missing fps is a still cover, not a 30fps video. Inventing 30 made
    // ordinary songs open the corner preview.
    fps: Number.isFinite(rawFps) && rawFps > 0 ? rawFps : 0,
    hasAudio,
  };
}

export function extractVideoFormats(playerResponse: unknown): VideoFormat[] {
  const streamingData = asRecord(asRecord(playerResponse)?.streamingData);
  // `formats` is the muxed progressive ladder and carries audio; `adaptiveFormats`
  // holds the video-only renditions, which go much higher in resolution.
  const muxed = asArray(streamingData?.formats).map((raw) => toVideoFormat(raw, true));
  const adaptive = asArray(streamingData?.adaptiveFormats).map((raw) => toVideoFormat(raw, false));
  return [...muxed, ...adaptive].filter((format): format is VideoFormat => Boolean(format));
}

export function musicVideoType(playerResponse: unknown): string | null {
  const details = asRecord(asRecord(playerResponse)?.videoDetails);
  return typeof details?.musicVideoType === "string" ? details.musicVideoType : null;
}

// H.264 in MP4 decodes everywhere, including the iOS WebView. VP9 and AV1 are
// smaller but a phone may refuse them outright, so they are the fallback.
function codecRank(mimeType: string): number {
  if (mimeType.includes("avc1")) return 0;
  if (mimeType.includes("vp9") || mimeType.includes("vp09")) return 1;
  return 2;
}

export function selectVideoFormat(formats: VideoFormat[], maxHeight = 720): VideoFormat | null {
  const withinBudget = formats.filter((format) => format.height <= maxHeight);
  const candidates = withinBudget.length > 0 ? withinBudget : formats;
  if (candidates.length === 0) return null;
  return [...candidates].sort(
    (a, b) =>
      codecRank(a.mimeType) - codecRank(b.mimeType) ||
      b.height - a.height ||
      b.bitrate - a.bitrate,
  )[0];
}

function expiryFromUrl(url: string): string | null {
  try {
    const expire = Number(new URL(url).searchParams.get("expire"));
    return Number.isFinite(expire) && expire > 0 ? new Date(expire * 1000).toISOString() : null;
  } catch {
    return null;
  }
}

export function toResolvedVideoStream(format: VideoFormat): ResolvedVideoStream {
  return {
    url: format.url,
    mimeType: format.mimeType.split(";")[0]?.trim() || "video/mp4",
    itag: format.itag,
    width: format.width,
    height: format.height,
    hasAudio: format.hasAudio,
    expiresAt: expiryFromUrl(format.url),
  };
}
