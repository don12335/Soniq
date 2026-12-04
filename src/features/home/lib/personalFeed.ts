import { toClientTrack } from "@/shared/api";
import { postInnertube, toVideoId } from "@/shared/media/innertube";
import { mapInnertubeBrowseTracks } from "@/shared/media/innertube/innertubeCollectionMapper";
import { isSignedInToYoutube } from "@/shared/media/innertube/youtubeAuth";
import type { Track } from "@/shared/types";

/**
 * YouTube Music's own home feed. Only reachable with an account, and worth
 * asking for when there is one: it is built from the full listening profile
 * rather than from the handful of radios Soniq can stitch together locally.
 */
const HOME_BROWSE_ID = "FEmusic_home";

export async function fetchPersonalMix(limit = 20, signal?: AbortSignal): Promise<Track[]> {
  if (!isSignedInToYoutube()) return [];
  const body = await postInnertube("browse", { browseId: HOME_BROWSE_ID }, { signal });
  const tracks: Track[] = [];
  const seen = new Set<string>();
  for (const track of mapInnertubeBrowseTracks(body)) {
    if (!toVideoId(track.id) || seen.has(track.id)) continue;
    seen.add(track.id);
    tracks.push(toClientTrack(track));
    if (tracks.length >= limit) break;
  }
  return tracks;
}
