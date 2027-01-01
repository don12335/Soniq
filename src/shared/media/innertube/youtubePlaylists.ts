import type { CatalogPlaylistDetails, Cover, Track } from "@/shared/contracts";
import { asArray, asRecord, collectByKey, findFirst, recordAt, stringValue } from "@/shared/utils/json";
import { postInnertube } from "./innertubeClient";
import { getRuns, getText } from "./innertubeJson";
import { coverFromThumbnail, videoThumbnailCover } from "./innertubeThumbnail";
import { parseDurationMs } from "./innertubeTrackMapper";
import { TV_PROFILE } from "./playbackProfiles";

/**
 * Playlists of the signed-in account, read only. The sign-in token works on
 * the TV client alone, so these read TV tiles rather than the Music layout.
 */

const LIST_BROWSE_ID = "FEplaylist_aggregation";
const MAX_PAGES = 100;

export const LIKED_PLAYLIST_ID = "LL";
const WATCH_LATER_ID = "WL";

export interface YoutubePlaylistSummary {
  id: string;
  title: string;
  cover?: Cover;
  trackCount?: number;
}

const accountPlaylistIds = new Set<string>();

/** Private playlists are only readable through the account. */
export function isYoutubeAccountPlaylist(id: string): boolean {
  return accountPlaylistIds.has(id);
}

function countIn(value: unknown): number | undefined {
  const match = /([\d,]+)\s+(?:videos?|tracks?|songs?)/i.exec(stringValue(value) ?? "");
  return match ? Number(match[1].replace(/,/g, "")) : undefined;
}

// Mixes (RD…) are endless radios and watch later is not a music playlist.
function isListed(id: string | undefined): id is string {
  return Boolean(id) && id !== WATCH_LATER_ID && !id!.startsWith("RD");
}

function tilePlaylist(value: unknown): YoutubePlaylistSummary | null {
  const tile = asRecord(value);
  if (tile?.contentType !== "TILE_CONTENT_TYPE_PLAYLIST") return null;
  const id = stringValue(tile.contentId)?.replace(/^VL/, "");
  const title = getText(recordAt(tile, "metadata", "tileMetadataRenderer")?.title);
  if (!isListed(id) || !title) return null;
  const header = recordAt(tile, "header", "tileHeaderRenderer");
  const trackCount = countIn(getText(findFirst(header?.thumbnailOverlays, "thumbnailOverlayTimeStatusRenderer")?.text));
  const cover = coverFromThumbnail(header?.thumbnail);
  return { id, title, ...(cover ? { cover } : {}), ...(trackCount !== undefined ? { trackCount } : {}) };
}

function lockupPlaylist(value: unknown): YoutubePlaylistSummary | null {
  const lockup = asRecord(value);
  if (lockup?.contentType !== "LOCKUP_CONTENT_TYPE_PLAYLIST") return null;
  const id = stringValue(lockup.contentId)?.replace(/^VL/, "");
  const title = stringValue(recordAt(lockup, "metadata", "lockupMetadataViewModel", "title")?.content);
  if (!isListed(id) || !title) return null;
  const cover = coverFromThumbnail({
    thumbnails: findFirst(lockup.contentImage, "image")?.sources,
  });
  const trackCount = collectByKey(lockup.contentImage, "text").map(countIn).find((count) => count !== undefined);
  return { id, title, ...(cover ? { cover } : {}), ...(trackCount !== undefined ? { trackCount } : {}) };
}

export function playlistsIn(body: unknown): YoutubePlaylistSummary[] {
  return [
    ...collectByKey(body, "tileRenderer").map(tilePlaylist),
    ...collectByKey(body, "lockupViewModel").map(lockupPlaylist),
  ].filter((playlist): playlist is YoutubePlaylistSummary => playlist !== null);
}

function tileTrack(value: unknown): Track | null {
  const tile = asRecord(value);
  const short = stringValue(recordAt(tile, "onSelectCommand", "reelWatchEndpoint")?.videoId);
  const id = short ?? stringValue(recordAt(tile, "onSelectCommand", "watchEndpoint")?.videoId);
  const metadata = recordAt(tile, "metadata", "tileMetadataRenderer");
  const title = getText(metadata?.title);
  const overlay = findFirst(tile?.header, "thumbnailOverlayTimeStatusRenderer");
  const durationMs = parseDurationMs(getText(overlay?.text) ?? "") ?? 0;
  // Deleted and private entries stay in the list without a length. Shorts have none either.
  if (!id || !title || (!durationMs && !short)) return null;
  const byline = findFirst(asArray(metadata?.lines)[0], "lineItemRenderer")?.text;
  const channel = recordAt(getRuns(byline)[0], "navigationEndpoint", "browseEndpoint");
  return {
    id,
    title,
    artists: [{
      id: stringValue(channel?.browseId) ?? "unknown",
      name: getText(byline)?.replace(/ - Topic$/, "") || "Unknown Artist",
    }],
    durationMs,
    cover: videoThumbnailCover(id),
  };
}

export function tracksIn(body: unknown): Track[] {
  return collectByKey(body, "tileRenderer")
    .map(tileTrack)
    .filter((track): track is Track => track !== null);
}

async function browsePages(browseId: string, signal?: AbortSignal): Promise<unknown[]> {
  const options = { profile: TV_PROFILE, requireAuth: true, signal };
  const pages = [await postInnertube("browse", { browseId }, options)];
  const used = new Set<string>();
  while (pages.length < MAX_PAGES) {
    const token = stringValue(findFirst(pages[pages.length - 1], "nextContinuationData")?.continuation);
    if (!token || used.has(token)) break;
    used.add(token);
    pages.push(await postInnertube("browse", { continuation: token }, options));
  }
  return pages;
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

export async function fetchYoutubePlaylists(signal?: AbortSignal): Promise<YoutubePlaylistSummary[]> {
  const playlists = uniqueById((await browsePages(LIST_BROWSE_ID, signal)).flatMap(playlistsIn));
  accountPlaylistIds.clear();
  playlists.forEach((playlist) => accountPlaylistIds.add(playlist.id));
  return playlists;
}

export async function fetchYoutubePlaylist(id: string, signal?: AbortSignal): Promise<CatalogPlaylistDetails> {
  const pages = await browsePages(`VL${id}`, signal);
  const tracks = uniqueById(pages.flatMap(tracksIn));
  return {
    type: "playlist",
    id,
    title: getText(findFirst(pages[0], "entityMetadataRenderer")?.title) ?? "YouTube Music",
    ...(tracks[0]?.cover ? { cover: tracks[0].cover } : {}),
    trackCount: tracks.length,
    tracks,
  };
}
