import { listHistory, importExternalPlays } from "@/shared/api/localHistory";
import * as guestLibrary from "@/shared/api/guestLibrary";
import { log } from "@/shared/utils/logger";
import { asRecord, findFirst, stringValue, walkRecords } from "@/shared/utils/json";
import { getText } from "./innertubeJson";
import { mapInnertubeBrowseTracks } from "./innertubeCollectionMapper";
import { InnertubeError, postInnertube } from "./innertubeClient";
import { VISIONOS_PROFILE, ANDROID_VR_PROFILE } from "./playbackProfiles";
import { toVideoId } from "./innertubeAudio";
import { isSignedInToYoutube, subscribeToYoutubeAuth } from "./youtubeAuth";

const LEDGER_KEY = "soniq_ytm_mirror_v1";
const GAP_MS = 250;
const PLAYLIST_BATCH = 50;
const TRACKING_TTL_MS = 10 * 60 * 1000;

export type MirrorPhase = "idle" | "uploading" | "done" | "error";

interface MirrorLedger {
  history: string[];
  likes: string[];
  /** Local playlist id -> YouTube playlist id. */
  playlists: Record<string, string>;
}

interface TrackingUrls {
  playback?: string;
  watchtime?: string;
  at: number;
}

const trackingCache = new Map<string, TrackingUrls>();
const listeners = new Set<() => void>();
let phase: MirrorPhase = "idle";
let running: Promise<void> | null = null;
const playlistCreates = new Map<string, Promise<string | null>>();

function readLedger(): MirrorLedger {
  const empty: MirrorLedger = { history: [], likes: [], playlists: {} };
  if (typeof localStorage === "undefined") return empty;
  try {
    const parsed = JSON.parse(localStorage.getItem(LEDGER_KEY) ?? "") as Partial<MirrorLedger>;
    return {
      history: Array.isArray(parsed.history) ? parsed.history.filter((id) => typeof id === "string") : [],
      likes: Array.isArray(parsed.likes) ? parsed.likes.filter((id) => typeof id === "string") : [],
      playlists: parsed.playlists && typeof parsed.playlists === "object" ? parsed.playlists : {},
    };
  } catch {
    return empty;
  }
}

function writeLedger(ledger: MirrorLedger): void {
  try {
    localStorage.setItem(LEDGER_KEY, JSON.stringify(ledger));
  } catch {
    // a missed entry is retried next launch
  }
}

function publish(next: MirrorPhase): void {
  if (next === phase) return;
  phase = next;
  listeners.forEach((listener) => listener());
}

export function subscribeToYoutubeMirror(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getYoutubeMirrorPhase(): MirrorPhase {
  return phase;
}

export function watchtimeUrl(base: string, seconds: number): string {
  const url = new URL(base);
  const played = String(Math.max(1, Math.round(seconds)));
  url.searchParams.set("st", "0");
  url.searchParams.set("et", played);
  url.searchParams.set("cmt", played);
  return url.toString();
}

function playbackUrl(base: string): string {
  const url = new URL(base);
  url.searchParams.set("cmt", "0");
  url.searchParams.set("rt", "1");
  return url.toString();
}

function trackingFrom(response: unknown): Pick<TrackingUrls, "playback" | "watchtime"> {
  const tracking = findFirst(response, "playbackTracking");
  const playback = stringValue(asRecord(tracking?.videostatsPlaybackUrl)?.baseUrl);
  const watchtime = stringValue(asRecord(tracking?.videostatsWatchtimeUrl)?.baseUrl);
  return { ...(playback ? { playback } : {}), ...(watchtime ? { watchtime } : {}) };
}

async function ping(url: string): Promise<void> {
  const { getYoutubeAccessToken } = await import("./youtubeAuth");
  const token = await getYoutubeAccessToken();
  const response = await fetch(url, {
    method: "GET",
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok && response.status !== 204) {
    throw new InnertubeError(`YouTube did not record the play (${response.status}).`, response.status);
  }
}

async function trackingFor(videoId: string): Promise<TrackingUrls | null> {
  const cached = trackingCache.get(videoId);
  if (cached && Date.now() - cached.at < TRACKING_TTL_MS && cached.watchtime) return cached;
  for (const profile of [VISIONOS_PROFILE, ANDROID_VR_PROFILE]) {
    try {
      const response = await postInnertube(
        "player",
        { videoId, contentCheckOk: true, racyCheckOk: true },
        { profile, requireAuth: true },
      );
      const found = trackingFrom(response);
      if (!found.watchtime) continue;
      const entry = { ...found, at: Date.now() };
      trackingCache.set(videoId, entry);
      return entry;
    } catch (error) {
      if (error instanceof InnertubeError && error.status === 401) throw error;
    }
  }
  return null;
}

/** Tells YouTube Music this account listened, the same report its own player sends. */
export async function reportListen(videoId: string, playedMs: number): Promise<void> {
  if (!isSignedInToYoutube()) return;
  const id = toVideoId(videoId);
  if (!id) return;
  const cached = trackingCache.get(id);
  const tracking = await trackingFor(id);
  if (!tracking?.watchtime) throw new InnertubeError(`No playback report for ${id}.`, 404);
  // The first ping opens the play. Later pings for the same song only extend it,
  // so the ten-second mark and the end of the song stay one history entry.
  if (!cached?.playback && tracking.playback) await ping(playbackUrl(tracking.playback));
  await ping(watchtimeUrl(tracking.watchtime, playedMs / 1000));
}

async function mutate(endpoint: string, body: Record<string, unknown>): Promise<unknown> {
  return postInnertube(endpoint, body, { requireAuth: true });
}

export async function likeOnYoutube(videoId: string): Promise<void> {
  const id = toVideoId(videoId);
  if (!id || !isSignedInToYoutube()) return;
  await mutate("like/like", { target: { videoId: id } });
}

export async function unlikeOnYoutube(videoId: string): Promise<void> {
  const id = toVideoId(videoId);
  if (!id || !isSignedInToYoutube()) return;
  await mutate("like/removelike", { target: { videoId: id } });
}

async function createRemotePlaylist(title: string): Promise<string | null> {
  const response = await mutate("playlist/create", {
    title,
    privacyStatus: "PRIVATE",
  });
  const playlistId = stringValue(asRecord(response)?.playlistId);
  return playlistId ?? null;
}

async function addRemoteTracks(playlistId: string, videoIds: string[]): Promise<void> {
  for (let index = 0; index < videoIds.length; index += PLAYLIST_BATCH) {
    const batch = videoIds.slice(index, index + PLAYLIST_BATCH);
    await mutate("browse/edit_playlist", {
      playlistId,
      actions: batch.map((addedVideoId) => ({ action: "ACTION_ADD_VIDEO", addedVideoId })),
    });
  }
}

export function mirrorPlaylist(localId: string, title: string): Promise<string | null> {
  const ledger = readLedger();
  const known = ledger.playlists[localId];
  if (known) return Promise.resolve(known);
  const existing = playlistCreates.get(localId);
  if (existing) return existing;
  const task = (async () => {
    if (!isSignedInToYoutube()) return null;
    const remoteId = await createRemotePlaylist(title);
    if (!remoteId) return null;
    const next = readLedger();
    next.playlists[localId] = remoteId;
    writeLedger(next);
    return remoteId;
  })().finally(() => playlistCreates.delete(localId));
  playlistCreates.set(localId, task);
  return task;
}

export async function mirrorPlaylistTrack(localPlaylistId: string, videoId: string): Promise<void> {
  const id = toVideoId(videoId);
  if (!id || !isSignedInToYoutube()) return;
  const local = guestLibrary.getPlaylist(localPlaylistId);
  const remoteId = await mirrorPlaylist(localPlaylistId, local?.playlist.title ?? "Soniq");
  if (!remoteId) return;
  await addRemoteTracks(remoteId, [id]);
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function uploadHistory(ledger: MirrorLedger): Promise<boolean> {
  const done = new Set(ledger.history);
  const pending = listHistory(undefined, 5000).items.filter((item) => item.id && !done.has(item.id)).reverse();
  let failed = false;
  for (const item of pending) {
    const videoId = toVideoId(item.track?.id ?? "");
    if (!videoId) {
      ledger.history.push(item.id);
      continue;
    }
    try {
      await reportListen(videoId, Math.max(item.playedDurationMs, 10_000));
      ledger.history.push(item.id);
      writeLedger(ledger);
    } catch (error) {
      failed = true;
      log("yellow", "youtube", `history ${videoId}: ${error instanceof Error ? error.message : String(error)}`);
    }
    await pause(GAP_MS);
  }
  return failed;
}

async function uploadLikes(ledger: MirrorLedger): Promise<boolean> {
  const done = new Set(ledger.likes);
  let failed = false;
  for (const like of guestLibrary.listLikedTracks().items) {
    const videoId = toVideoId(like.track.id);
    if (!videoId || done.has(videoId)) continue;
    try {
      await likeOnYoutube(videoId);
      ledger.likes.push(videoId);
      writeLedger(ledger);
    } catch (error) {
      failed = true;
      log("yellow", "youtube", `like ${videoId}: ${error instanceof Error ? error.message : String(error)}`);
    }
    await pause(GAP_MS);
  }
  return failed;
}

async function uploadPlaylists(ledger: MirrorLedger): Promise<boolean> {
  let failed = false;
  for (const entry of guestLibrary.listPlaylists().items) {
    try {
      const remoteId = await mirrorPlaylist(entry.id, entry.title);
      if (!remoteId) continue;
      const tracks = (guestLibrary.getPlaylist(entry.id)?.items ?? [])
        .map((item) => toVideoId(item.track.id))
        .filter((id): id is string => Boolean(id));
      const sentKey = `sent:${entry.id}`;
      const sent = new Set((ledger.playlists[sentKey] ?? "").split(",").filter(Boolean));
      const fresh = tracks.filter((id) => !sent.has(id));
      if (fresh.length > 0) {
        await addRemoteTracks(remoteId, fresh);
        ledger.playlists[sentKey] = [...sent, ...fresh].join(",");
        writeLedger(ledger);
      }
    } catch (error) {
      failed = true;
      log("yellow", "youtube", `playlist ${entry.title}: ${error instanceof Error ? error.message : String(error)}`);
    }
    await pause(GAP_MS);
  }
  return failed;
}

function remotePlaylistIds(ledger: MirrorLedger): Set<string> {
  return new Set(
    Object.entries(ledger.playlists)
      .filter(([key]) => !key.startsWith("sent:"))
      .map(([, value]) => value),
  );
}

function playlistIdOf(browseId: string): string | null {
  if (!browseId.startsWith("VL")) return null;
  const id = browseId.slice(2);
  if (!id.startsWith("PL")) return null;
  return id;
}

function libraryPlaylists(body: unknown): { id: string; title: string }[] {
  const found: { id: string; title: string }[] = [];
  walkRecords(body, (record) => {
    const item = asRecord(record.musicTwoRowItemRenderer);
    const browseId = stringValue(
      asRecord(asRecord(asRecord(item?.navigationEndpoint)?.browseEndpoint))?.browseId,
    );
    const title = getText(item?.title);
    const id = browseId ? playlistIdOf(browseId) : null;
    if (id && title) found.push({ id, title });
    return false;
  });
  return found;
}

async function pullAccount(ledger: MirrorLedger): Promise<void> {
  try {
    const history = await postInnertube("browse", { browseId: "FEmusic_history" }, { requireAuth: true });
    const tracks = mapInnertubeBrowseTracks(history);
    // These already live on the account. Recording them again would replay the
    // whole YouTube Music history back into itself.
    for (const track of tracks) {
      const entryId = `ytm-${track.id}`;
      if (!ledger.history.includes(entryId)) ledger.history.push(entryId);
    }
    writeLedger(ledger);
    const now = new Date().toISOString();
    importExternalPlays(
      tracks.map((track) => ({
        track,
        listenedAt: now,
        playedDurationMs: track.durationMs || 180_000,
      })),
    );
  } catch (error) {
    log("yellow", "youtube", `pull history: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    const liked = await postInnertube("browse", { browseId: "VLLM" }, { requireAuth: true });
    for (const track of mapInnertubeBrowseTracks(liked)) {
      guestLibrary.likeTrack({ ...track, type: "track" });
      if (!ledger.likes.includes(track.id)) ledger.likes.push(track.id);
    }
    writeLedger(ledger);
  } catch (error) {
    log("yellow", "youtube", `pull likes: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    const library = await postInnertube(
      "browse",
      { browseId: "FEmusic_liked_playlists" },
      { requireAuth: true },
    );
    const known = remotePlaylistIds(ledger);
    for (const playlist of libraryPlaylists(library)) {
      if (known.has(playlist.id)) continue;
      const body = await postInnertube("browse", { browseId: `VL${playlist.id}` }, { requireAuth: true });
      const local = guestLibrary.createPlaylist({ title: playlist.title });
      ledger.playlists[local.id] = playlist.id;
      const sent: string[] = [];
      for (const track of mapInnertubeBrowseTracks(body)) {
        guestLibrary.addPlaylistTrack(local.id, { ...track, type: "track" });
        sent.push(track.id);
      }
      ledger.playlists[`sent:${local.id}`] = sent.join(",");
      known.add(playlist.id);
      writeLedger(ledger);
    }
  } catch (error) {
    log("yellow", "youtube", `pull playlists: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function runMirror(): Promise<void> {
  if (!isSignedInToYoutube()) return;
  publish("uploading");
  const ledger = readLedger();
  let failed = false;
  try {
    failed = (await uploadHistory(ledger)) || failed;
    failed = (await uploadLikes(ledger)) || failed;
    failed = (await uploadPlaylists(ledger)) || failed;
    await pullAccount(ledger);
    publish(failed ? "error" : "done");
    log("green", "youtube", failed ? "YouTube Music mirror finished with gaps" : "YouTube Music mirror finished");
  } catch (error) {
    publish("error");
    log("yellow", "youtube", `mirror stopped: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Pushes this device's library into the account, then pulls the account back. One run at a time. */
export function mirrorEverything(): Promise<void> {
  if (!isSignedInToYoutube()) return Promise.resolve();
  if (running) return running;
  running = runMirror().finally(() => {
    running = null;
  });
  return running;
}

let booted = false;

export function bootYoutubeMirror(): void {
  if (booted) return;
  booted = true;
  let signedIn = isSignedInToYoutube();
  subscribeToYoutubeAuth((credentials) => {
    const next = credentials !== null;
    // A token refresh stores new credentials too. Only a real sign-in starts a mirror.
    if (next && !signedIn) void mirrorEverything();
    if (!next) publish("idle");
    signedIn = next;
  });
  if (signedIn) void mirrorEverything();
}
