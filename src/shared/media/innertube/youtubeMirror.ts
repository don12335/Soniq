import type { Track } from "@/shared/contracts";
import { listHistory, importExternalPlays } from "@/shared/api/localHistory";
import * as guestLibrary from "@/shared/api/guestLibrary";
import { log } from "@/shared/utils/logger";
import { asRecord, findFirst, stringValue, walkRecords } from "@/shared/utils/json";
import { getText } from "./innertubeJson";
import { InnertubeError, postInnertube } from "./innertubeClient";
import { TV_PROFILE } from "./playbackProfiles";
import { toVideoId } from "./innertubeAudio";
import { isSignedInToYoutube, subscribeToYoutubeAuth } from "./youtubeAuth";

const LEDGER_KEY = "soniq_ytm_mirror_v1";
const GAP_MS = 250;
const TRACKING_TTL_MS = 10 * 60 * 1000;
const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;

export type MirrorPhase = "idle" | "uploading" | "done" | "error";

export interface YoutubeMirrorState {
  phase: MirrorPhase;
  done: number;
  total: number;
}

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
let mirrorState: YoutubeMirrorState = { phase: "idle", done: 0, total: 0 };
let running: Promise<void> | null = null;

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

function publish(next: YoutubeMirrorState): void {
  if (next.phase === mirrorState.phase && next.done === mirrorState.done && next.total === mirrorState.total) return;
  mirrorState = next;
  listeners.forEach((listener) => listener());
}

export function subscribeToYoutubeMirror(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getYoutubeMirrorState(): YoutubeMirrorState {
  return mirrorState;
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
  if (response.ok || response.status === 204) return;
  throw new InnertubeError(`YouTube did not record the play (${response.status}).`, response.status);
}

async function trackingFor(videoId: string): Promise<TrackingUrls | null> {
  const cached = trackingCache.get(videoId);
  if (cached && Date.now() - cached.at < TRACKING_TTL_MS && cached.watchtime) return cached;
  for (const profile of [TV_PROFILE]) {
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
  // Opening the play is optional. The watchtime ping is what YouTube records,
  // and a rejected opening ping must not throw the song away.
  if (!cached?.playback && tracking.playback) {
    await ping(playbackUrl(tracking.playback)).catch(() => undefined);
  }
  await ping(watchtimeUrl(tracking.watchtime, playedMs / 1000));
}

async function mutate(endpoint: string, body: Record<string, unknown>): Promise<unknown> {
  return postInnertube(endpoint, body, { profile: TV_PROFILE, requireAuth: true });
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

// playlist/create answers this TV sign-in with "precondition failed". History
// and likes go through; a playlist made here does not appear on the account.
export function mirrorPlaylist(_localId: string, _title: string): Promise<string | null> {
  return Promise.resolve(null);
}

export async function mirrorPlaylistTrack(_localPlaylistId: string, _videoId: string): Promise<void> {}

function skippable(error: unknown): boolean {
  return error instanceof InnertubeError && error.status !== 401 && error.status !== 0;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function videosIn(body: unknown): { id: string; title: string; artist: string }[] {
  const found: { id: string; title: string; artist: string }[] = [];
  const seen = new Set<string>();
  walkRecords(body, (record) => {
    const watch =
      asRecord(asRecord(record.navigationEndpoint)?.watchEndpoint) ?? asRecord(record.watchEndpoint);
    const id = stringValue(watch?.videoId) ?? stringValue(record.videoId);
    const title = getText(record.title) ?? getText(record.headline);
    if (!id || !VIDEO_ID.test(id) || !title || seen.has(id)) return false;
    seen.add(id);
    found.push({
      id,
      title,
      artist: getText(record.shortBylineText) ?? getText(record.longBylineText) ?? "",
    });
    return false;
  });
  return found;
}

function asTrack(video: { id: string; title: string; artist: string }): Track {
  return {
    id: video.id,
    title: video.title,
    artists: [{ id: "", name: video.artist }],
    durationMs: 0,
  };
}

async function accountVideos(browseId: string): Promise<{ id: string; title: string; artist: string }[]> {
  const body = await postInnertube("browse", { browseId }, { profile: TV_PROFILE, requireAuth: true });
  return videosIn(body);
}

async function uploadHistory(ledger: MirrorLedger): Promise<boolean> {
  const remote = new Set((await accountVideos("FEhistory")).map((video) => video.id));
  const done = new Set(ledger.history);
  const best = new Map<string, { entryId: string; playedMs: number }>();
  for (const item of listHistory(undefined, 5000).items) {
    const videoId = toVideoId(item.track?.id ?? "");
    if (!item.id || done.has(item.id)) continue;
    if (!videoId || remote.has(videoId)) {
      ledger.history.push(item.id);
      continue;
    }
    const previous = best.get(videoId);
    if (!previous || item.playedDurationMs > previous.playedMs) {
      best.set(videoId, { entryId: item.id, playedMs: item.playedDurationMs });
    }
  }
  writeLedger(ledger);

  const pending = [...best.entries()];
  publish({ phase: "uploading", done: 0, total: pending.length });
  for (const [index, [videoId, item]] of pending.entries()) {
    try {
      await reportListen(videoId, Math.max(item.playedMs, 10_000));
      ledger.history.push(item.entryId);
      writeLedger(ledger);
    } catch (error) {
      // A song with no playable report is skipped. It must not turn a finished
      // sync into "YouTube rejected everything", and it must not be retried forever.
      if (skippable(error)) {
        ledger.history.push(item.entryId);
        writeLedger(ledger);
        log("yellow", "youtube", `skipped ${videoId}: ${error instanceof Error ? error.message : String(error)}`);
      } else if (index === 0) {
        throw error;
      } else {
        log("yellow", "youtube", `history ${videoId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    publish({ phase: "uploading", done: index + 1, total: pending.length });
    await pause(GAP_MS);
  }
  return false;
}

async function uploadLikes(ledger: MirrorLedger): Promise<boolean> {
  const done = new Set(ledger.likes);
  for (const like of guestLibrary.listLikedTracks().items) {
    const videoId = toVideoId(like.track.id);
    if (!videoId || done.has(videoId)) continue;
    try {
      await likeOnYoutube(videoId);
      ledger.likes.push(videoId);
      writeLedger(ledger);
    } catch (error) {
      if (skippable(error)) {
        ledger.likes.push(videoId);
        writeLedger(ledger);
      } else {
        throw error;
      }
      log("yellow", "youtube", `like ${videoId}: ${error instanceof Error ? error.message : String(error)}`);
    }
    await pause(GAP_MS);
  }
  return false;
}

async function pullAccount(ledger: MirrorLedger): Promise<void> {
  const now = new Date().toISOString();
  const history = await accountVideos("FEhistory");
  for (const video of history) {
    const entryId = `ytm-${video.id}`;
    if (!ledger.history.includes(entryId)) ledger.history.push(entryId);
  }
  writeLedger(ledger);
  importExternalPlays(
    history.map((video) => ({
      track: asTrack(video),
      listenedAt: now,
      playedDurationMs: 180_000,
    })),
  );

  const liked = await accountVideos("VLLL");
  for (const video of liked) {
    guestLibrary.likeTrack({ ...asTrack(video), type: "track" });
    if (!ledger.likes.includes(video.id)) ledger.likes.push(video.id);
  }
  writeLedger(ledger);
}

async function runMirror(): Promise<void> {
  if (!isSignedInToYoutube()) return;
  publish({ phase: "uploading", done: 0, total: 0 });
  const ledger = readLedger();
  try {
    await uploadHistory(ledger);
    await uploadLikes(ledger);
    try {
      await pullAccount(ledger);
    } catch (error) {
      log("yellow", "youtube", `pull: ${error instanceof Error ? error.message : String(error)}`);
    }
    publish({ phase: "done", done: mirrorState.done, total: mirrorState.total });
    log("green", "youtube", "YouTube Music mirror finished");
  } catch (error) {
    publish({ phase: "error", done: mirrorState.done, total: mirrorState.total });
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
    if (!next) publish({ phase: "idle", done: 0, total: 0 });
    signedIn = next;
  });
  if (signedIn) void mirrorEverything();
}
