import { listHistory } from "@/shared/api/localHistory";
import * as guestLibrary from "@/shared/api/guestLibrary";
import { log } from "@/shared/utils/logger";
import { asRecord, collectByKey, findFirst, stringValue } from "@/shared/utils/json";
import { InnertubeError, postInnertube } from "./innertubeClient";
import { TV_PROFILE } from "./playbackProfiles";
import { toVideoId } from "./innertubeAudio";
import { isSignedInToYoutube, subscribeToYoutubeAuth } from "./youtubeAuth";
import { fetchYoutubePlaylist, LIKED_PLAYLIST_ID } from "./youtubePlaylists";

const LEDGER_KEY = "soniq_ytm_mirror_v1";
const GAP_MS = 250;
const TRACKING_TTL_MS = 10 * 60 * 1000;

export type MirrorPhase = "idle" | "uploading" | "done" | "error";

export interface YoutubeMirrorState {
  phase: MirrorPhase;
  done: number;
  total: number;
}

/** What the account already has, so nothing is sent twice. */
interface MirrorLedger {
  /** Local history entry ids. */
  history: string[];
  /** Video ids. */
  likes: string[];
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
  const empty: MirrorLedger = { history: [], likes: [] };
  if (typeof localStorage === "undefined") return empty;
  try {
    const parsed = JSON.parse(localStorage.getItem(LEDGER_KEY) ?? "") as Partial<MirrorLedger>;
    return {
      history: Array.isArray(parsed.history) ? parsed.history.filter((id) => typeof id === "string") : [],
      likes: Array.isArray(parsed.likes) ? parsed.likes.filter((id) => typeof id === "string") : [],
    };
  } catch {
    return empty;
  }
}

// Reads the stored copy every time: a song can finish while a mirror is running.
function updateLedger(change: (ledger: MirrorLedger) => MirrorLedger): void {
  const next = JSON.stringify(change(readLedger()));
  try {
    if (localStorage.getItem(LEDGER_KEY) !== next) localStorage.setItem(LEDGER_KEY, next);
  } catch {
    // a missed entry is retried next launch
  }
}

function markHistory(entryIds: string[]): void {
  updateLedger((ledger) => ({ ...ledger, history: [...new Set([...ledger.history, ...entryIds])] }));
}

function markLikes(videoIds: string[]): void {
  updateLedger((ledger) => ({ ...ledger, likes: [...new Set([...ledger.likes, ...videoIds])] }));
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

/** Reports a finished play once. If it fails, the next launch sends it instead. */
export async function mirrorListen(entryId: string, videoId: string, playedMs: number): Promise<void> {
  if (!isSignedInToYoutube()) return;
  await reportListen(videoId, playedMs);
  markHistory([entryId]);
}

async function mutate(endpoint: string, body: Record<string, unknown>): Promise<unknown> {
  return postInnertube(endpoint, body, { profile: TV_PROFILE, requireAuth: true });
}

export async function likeOnYoutube(videoId: string): Promise<void> {
  const id = toVideoId(videoId);
  if (!id || !isSignedInToYoutube()) return;
  await mutate("like/like", { target: { videoId: id } });
  markLikes([id]);
}

export async function unlikeOnYoutube(videoId: string): Promise<void> {
  const id = toVideoId(videoId);
  if (!id || !isSignedInToYoutube()) return;
  await mutate("like/removelike", { target: { videoId: id } });
  updateLedger((ledger) => ({ ...ledger, likes: ledger.likes.filter((liked) => liked !== id) }));
}

function skippable(error: unknown): boolean {
  return error instanceof InnertubeError && error.status !== 401 && error.status !== 0;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function videoIdsIn(body: unknown): string[] {
  const ids = collectByKey(body, "watchEndpoint").map((endpoint) => stringValue(asRecord(endpoint)?.videoId));
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

async function uploadHistory(): Promise<void> {
  const items = listHistory(undefined, 5000).items;
  const known = new Set(items.map((item) => item.id));
  const reported = new Set(readLedger().history);
  const settled: string[] = [];
  // Several plays of one song are sent as its longest one.
  const pending = new Map<string, { entryIds: string[]; playedMs: number }>();
  for (const item of items) {
    if (!item.id || reported.has(item.id)) continue;
    // "ytm-" entries were copied from the account by older versions
    const videoId = item.id.startsWith("ytm-") ? null : toVideoId(item.track?.id ?? "");
    if (!videoId) {
      settled.push(item.id);
      continue;
    }
    const play = pending.get(videoId) ?? { entryIds: [], playedMs: 0 };
    play.entryIds.push(item.id);
    play.playedMs = Math.max(play.playedMs, item.playedDurationMs);
    pending.set(videoId, play);
  }
  if (pending.size > 0) {
    const body = await postInnertube("browse", { browseId: "FEhistory" }, { profile: TV_PROFILE, requireAuth: true });
    for (const videoId of videoIdsIn(body)) {
      settled.push(...(pending.get(videoId)?.entryIds ?? []));
      pending.delete(videoId);
    }
  }
  updateLedger((ledger) => ({
    ...ledger,
    history: [...ledger.history.filter((id) => known.has(id)), ...settled],
  }));

  const total = pending.size;
  let done = 0;
  publish({ phase: "uploading", done, total });
  for (const [videoId, play] of pending) {
    try {
      await reportListen(videoId, Math.max(play.playedMs, 10_000));
      markHistory(play.entryIds);
    } catch (error) {
      // A song with no playable report is skipped. It must not turn a finished
      // sync into "YouTube rejected everything", and it must not be retried forever.
      if (skippable(error)) markHistory(play.entryIds);
      else if (done === 0) throw error;
      log("yellow", "youtube", `history ${videoId}: ${error instanceof Error ? error.message : String(error)}`);
    }
    done += 1;
    publish({ phase: "uploading", done, total });
    await pause(GAP_MS);
  }
}

async function uploadLikes(): Promise<void> {
  const sent = new Set(readLedger().likes);
  const pending = new Set<string>();
  for (const like of guestLibrary.listLikedTracks().items) {
    const videoId = toVideoId(like.track.id);
    if (videoId && !sent.has(videoId)) pending.add(videoId);
  }
  if (pending.size === 0) return;
  const liked = await fetchYoutubePlaylist(LIKED_PLAYLIST_ID).catch(() => null);
  const already = (liked?.tracks ?? []).map((track) => track.id).filter((id) => pending.delete(id));
  if (already.length > 0) markLikes(already);

  for (const videoId of pending) {
    try {
      await likeOnYoutube(videoId);
    } catch (error) {
      if (!skippable(error)) throw error;
      markLikes([videoId]);
      log("yellow", "youtube", `like ${videoId}: ${error instanceof Error ? error.message : String(error)}`);
    }
    await pause(GAP_MS);
  }
}

async function runMirror(): Promise<void> {
  if (!isSignedInToYoutube()) return;
  publish({ phase: "uploading", done: 0, total: 0 });
  try {
    await uploadHistory();
    await uploadLikes();
    publish({ phase: "done", done: mirrorState.done, total: mirrorState.total });
    log("green", "youtube", "YouTube Music mirror finished");
  } catch (error) {
    publish({ phase: "error", done: mirrorState.done, total: mirrorState.total });
    log("yellow", "youtube", `mirror stopped: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Sends plays and likes the account does not have yet. One run at a time. */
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
