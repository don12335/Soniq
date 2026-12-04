import { InnertubeError, postInnertube, type InnertubeProfile } from "./innertubeClient";
import { PLAYBACK_PROFILES } from "./playbackProfiles";
import { resetClientVisitorData } from "@/shared/api/visitorSession";
import { log } from "@/shared/utils/logger";
import { getCapabilities } from "@/shared/platform";
import { resetWebRemixSession, resolveWebRemixAudioStream } from "./webRemixAudio";
import {
  extractAudioFormats,
  extractMuxedAudioFormats,
  playabilityError,
  requiresBotCheck,
  selectBestAudioFormat,
  toResolvedStream,
  type AudioFormat,
  type ResolvedAudioStream,
} from "./innertubeAudioFormats";
import { rememberVideoFormats } from "./innertubeVideo";

export type { ResolvedAudioStream } from "./innertubeAudioFormats";

export { ANDROID_VR_PROFILE, PLAYBACK_PROFILES, VISIONOS_PROFILE } from "./playbackProfiles";

let lastWorkingProfile: InnertubeProfile | null = null;

export function resetPlaybackProfilePreference(): void {
  lastWorkingProfile = null;
  webRemixRetryAt = 0;
  webRemixFailures = 0;
}

function orderedProfiles(profiles: readonly InnertubeProfile[]): readonly InnertubeProfile[] {
  if (!lastWorkingProfile || !profiles.includes(lastWorkingProfile)) return profiles;
  return [lastWorkingProfile, ...profiles.filter((profile) => profile !== lastWorkingProfile)];
}

const PROBE_OFFSET = 1_048_576 + 4096;
const WEB_REMIX_COOLDOWN_MS = 5 * 60 * 1000;

const WEB_REMIX_ATTEMPTS = 2;
const WEB_REMIX_FAILURES_BEFORE_COOLDOWN = 3;

let webRemixRetryAt = 0;
let webRemixFailures = 0;
let lastWebRemixError = "";

async function assertStreamReachable(url: string, contentLength: number | undefined, signal?: AbortSignal): Promise<void> {
  const probe = new URL(url);
  const offset = contentLength && contentLength > PROBE_OFFSET ? PROBE_OFFSET : 0;
  probe.searchParams.set("range", `${offset}-${offset}`);
  const response = await fetch(probe.toString(), { signal });
  await response.body?.cancel().catch(() => undefined);
  if (!response.ok) throw new InnertubeError(`stream url rejected with ${response.status}`, response.status);
}

async function resolveViaWebRemix(
  videoId: string,
  options: ResolveAudioOptions,
  failures: string[],
): Promise<ResolvedAudioStream | null> {
  for (let attempt = 0; attempt < WEB_REMIX_ATTEMPTS; attempt += 1) {
    try {
      const stream = await resolveWebRemixAudioStream(videoId, options);
      await assertStreamReachable(stream.url, stream.contentLength, options.signal);
      webRemixFailures = 0;
      return stream;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      resetWebRemixSession();
      const message = error instanceof Error ? error.message : String(error);
      lastWebRemixError = message;
      failures.push(`WEB_REMIX: ${message}`);
      log("yellow", "playback", `WEB_REMIX attempt ${attempt + 1} failed: ${message}`);
    }
  }
  webRemixFailures += 1;
  if (webRemixFailures >= WEB_REMIX_FAILURES_BEFORE_COOLDOWN) {
    webRemixRetryAt = Date.now() + WEB_REMIX_COOLDOWN_MS;
    webRemixFailures = 0;
    log("yellow", "playback", "WEB_REMIX keeps failing, using app profiles for 5 min");
  }
  return null;
}

export interface ResolveAudioOptions {
  signal?: AbortSignal;
  preferredCodec?: "opus" | "aac";
  profiles?: readonly InnertubeProfile[];
}

export function toVideoId(trackId: string): string | null {
  const videoId = trackId.replace(/^yt:/, "");
  return /^[a-zA-Z0-9_-]{11}$/.test(videoId) ? videoId : null;
}

// Every muxed rendition carries the same song, so the cheapest one to download
// wins: the picture is thrown away either way.
function smallestMuxed(formats: AudioFormat[]): AudioFormat | null {
  return [...formats].sort((a, b) => a.bitrate - b.bitrate)[0] ?? null;
}

async function resolveWithProfile(
  videoId: string,
  profile: InnertubeProfile,
  options: ResolveAudioOptions,
): Promise<ResolvedAudioStream> {
  const request = () =>
    postInnertube("player", { videoId, contentCheckOk: true, racyCheckOk: true }, { profile, signal: options.signal });
  let response = await request();
  if (requiresBotCheck(response)) {
    resetClientVisitorData();
    response = await request();
  }
  const unplayable = playabilityError(response);
  if (unplayable) throw new InnertubeError(unplayable, 403);
  rememberVideoFormats(videoId, response);
  const best =
    selectBestAudioFormat(extractAudioFormats(response), options.preferredCodec) ??
    smallestMuxed(extractMuxedAudioFormats(response));
  if (!best) throw new InnertubeError(`${profile.clientName} returned no direct audio formats.`, 502);
  const stream = toResolvedStream(best);
  await assertStreamReachable(stream.url, stream.contentLength, options.signal);
  return stream;
}

export async function resolveDirectAudioStream(
  trackId: string,
  options: ResolveAudioOptions = {},
): Promise<ResolvedAudioStream> {
  const videoId = toVideoId(trackId);
  if (!videoId) throw new InnertubeError(`Track ${trackId} is not a YouTube video.`, 400);
  const failures: string[] = [];
  // WEB_REMIX needs a PoToken, which native shells can't mint, so they go straight to the fallbacks
  if (!getCapabilities().poToken) {
    failures.push("WEB_REMIX unavailable: no PoToken on this platform");
  } else if (!options.profiles && Date.now() >= webRemixRetryAt) {
    const stream = await resolveViaWebRemix(videoId, options, failures);
    if (stream) return stream;
  } else if (!options.profiles) {
    failures.push(`WEB_REMIX paused: ${lastWebRemixError}`);
  }
  for (const profile of orderedProfiles(options.profiles ?? PLAYBACK_PROFILES)) {
    try {
      const stream = await resolveWithProfile(videoId, profile, options);
      lastWorkingProfile = profile;
      return stream;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      failures.push(`${profile.clientName}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new InnertubeError(`Direct audio resolution failed (${failures.join("; ")}).`, 502);
}
