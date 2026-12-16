import { InnertubeError, postInnertube, type InnertubeProfile } from "./innertubeClient";
import { PLAYBACK_PROFILES } from "./playbackProfiles";
import { playabilityError } from "./innertubeAudioFormats";
import {
  ART_TRACK_VIDEO_TYPE,
  extractVideoFormats,
  isWatchableMusicVideo,
  musicVideoType,
  selectVideoFormat,
  toResolvedVideoStream,
  type ResolvedVideoStream,
} from "./innertubeVideoFormats";

export type { ResolvedVideoStream } from "./innertubeVideoFormats";

interface CachedVideo {
  stream: ResolvedVideoStream | null;
  videoType: string | null;
  watchable: boolean;
  expiresAtMs: number;
}

const MAX_CACHE_AGE_MS = 30 * 60 * 1000;
const URL_EXPIRY_MARGIN_MS = 60 * 1000;
const MAX_CACHE_ENTRIES = 64;

const cache = new Map<string, CachedVideo>();

function cacheExpiry(stream: ResolvedVideoStream | null): number {
  const soft = Date.now() + MAX_CACHE_AGE_MS;
  if (!stream?.expiresAt) return soft;
  const hard = new Date(stream.expiresAt).getTime() - URL_EXPIRY_MARGIN_MS;
  return Number.isFinite(hard) ? Math.min(soft, hard) : soft;
}

function remember(videoId: string, entry: CachedVideo): void {
  cache.delete(videoId);
  cache.set(videoId, entry);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function read(videoId: string): CachedVideo | null {
  const entry = cache.get(videoId);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAtMs) {
    cache.delete(videoId);
    return null;
  }
  return entry;
}

function fromPlayerResponse(response: unknown, maxHeight: number): CachedVideo {
  const formats = extractVideoFormats(response);
  const videoType = musicVideoType(response);
  const watchable = isWatchableMusicVideo(videoType, formats);
  const format = watchable ? selectVideoFormat(formats, maxHeight) : null;
  const stream = format ? toResolvedVideoStream(format) : null;
  return { stream, videoType, watchable: Boolean(stream), expiresAtMs: cacheExpiry(stream) };
}

/**
 * Audio resolution already holds a player response, so the video renditions in
 * it are free. Priming the cache from there keeps opening the preview from
 * costing a second player request.
 */
export function rememberVideoFormats(videoId: string, response: unknown, maxHeight = 720): void {
  const entry = fromPlayerResponse(response, maxHeight);
  if (!entry.watchable) {
    remember(videoId, { ...entry, stream: null, watchable: false });
    return;
  }
  if (!entry.stream) return;
  remember(videoId, entry);
}

export function resetVideoFormatCache(): void {
  cache.clear();
}

/** Whether the track is worth watching, as far as the cache knows yet. */
export function peekHasWatchableVideo(videoId: string): boolean | null {
  const entry = read(videoId);
  if (!entry) return null;
  return entry.watchable;
}

export interface ResolveVideoOptions {
  signal?: AbortSignal;
  maxHeight?: number;
  profiles?: readonly InnertubeProfile[];
}

async function resolveWithProfile(
  videoId: string,
  profile: InnertubeProfile,
  options: ResolveVideoOptions,
): Promise<CachedVideo> {
  const response = await postInnertube(
    "player",
    { videoId, contentCheckOk: true, racyCheckOk: true },
    { profile, signal: options.signal },
  );
  const unplayable = playabilityError(response);
  if (unplayable) throw new InnertubeError(unplayable, 403);
  const entry = fromPlayerResponse(response, options.maxHeight ?? 720);
  if (!entry.watchable || !entry.stream) {
    remember(videoId, { ...entry, stream: null, watchable: false });
    throw new InnertubeError(
      entry.videoType === ART_TRACK_VIDEO_TYPE
        ? `${videoId} is an art track, not a video.`
        : `${videoId} has no watchable video.`,
      404,
    );
  }
  return entry;
}

export async function resolveDirectVideoStream(
  videoId: string,
  options: ResolveVideoOptions = {},
): Promise<ResolvedVideoStream> {
  const cached = read(videoId);
  if (cached) {
    if (cached.watchable && cached.stream) return cached.stream;
    throw new InnertubeError(`${videoId} has no watchable video.`, 404);
  }

  const failures: string[] = [];
  for (const profile of options.profiles ?? PLAYBACK_PROFILES) {
    try {
      const entry = await resolveWithProfile(videoId, profile, options);
      remember(videoId, entry);
      return entry.stream!;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      failures.push(`${profile.clientName}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new InnertubeError(`Video resolution failed (${failures.join("; ")}).`, 502);
}
