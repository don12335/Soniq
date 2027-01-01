import { beforeEach, describe, expect, it, vi } from "vitest";

const postInnertube = vi.hoisted(() => vi.fn());
vi.mock("./innertubeClient", async (original) => ({ ...(await original<object>()), postInnertube }));
vi.mock("./youtubeAuth", () => ({
  isSignedInToYoutube: () => true,
  subscribeToYoutubeAuth: () => () => undefined,
  getYoutubeAccessToken: async () => "token",
}));

import { recordPlayback } from "@/shared/api/localHistory";
import { likeTrack } from "@/shared/api/guestLibrary";
import { likeOnYoutube, mirrorEverything, mirrorListen, videoIdsIn, watchtimeUrl } from "./youtubeMirror";

const play = (session: string, trackId: string, playedDurationMs = 60_000) =>
  recordPlayback({
    playbackSessionId: session,
    listeningSessionId: "listening",
    trackId,
    trackSnapshot: { id: trackId, title: trackId, artists: [{ id: "a", name: "A" }], durationMs: 200_000 },
    playedDurationMs,
    completionRate: 0.5,
  })!;

const tile = (videoId: string) => ({ tileRenderer: { onSelectCommand: { watchEndpoint: { videoId } } } });

let accountHistory: string[] = [];
const fetchMock = vi.fn(async (_url: string) => new Response(null, { status: 204 }));
const watchtimePings = () =>
  fetchMock.mock.calls.map(([url]) => new URL(url)).filter((url) => url.pathname.endsWith("watchtime"));
const likeCalls = () => postInnertube.mock.calls.filter(([endpoint]) => endpoint === "like/like");

beforeEach(() => {
  localStorage.clear();
  accountHistory = [];
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  postInnertube.mockReset();
  postInnertube.mockImplementation(async (endpoint: string, body: { videoId?: string; browseId?: string }) => {
    if (endpoint === "player") {
      const stats = (name: string) => ({ baseUrl: `https://s.youtube.com/api/stats/${name}?docid=${body.videoId}` });
      return { playbackTracking: { videostatsPlaybackUrl: stats("playback"), videostatsWatchtimeUrl: stats("watchtime") } };
    }
    if (body.browseId === "FEhistory") return { contents: accountHistory.map(tile) };
    return {};
  });
});

describe("YouTube mirror", () => {
  it("does not send a play again after it was reported live", async () => {
    await mirrorListen(play("s1", "aaaaaaaaaaa"), "aaaaaaaaaaa", 60_000);
    expect(watchtimePings()).toHaveLength(1);
    await mirrorEverything();
    expect(watchtimePings()).toHaveLength(1);
  });

  it("sends several unreported plays of one song once, as the longest", async () => {
    play("s1", "aaaaaaaaaaa", 30_000);
    play("s2", "aaaaaaaaaaa", 90_000);
    await mirrorEverything();
    await mirrorEverything();
    expect(watchtimePings().map((url) => url.searchParams.get("et"))).toEqual(["90"]);
  });

  it("skips plays the account already has", async () => {
    accountHistory = ["aaaaaaaaaaa"];
    play("s1", "aaaaaaaaaaa");
    await mirrorEverything();
    expect(watchtimePings()).toHaveLength(0);
  });

  it("does not send a like again after it was sent live", async () => {
    likeTrack({ id: "bbbbbbbbbbb", title: "B", artists: [], durationMs: 1, type: "track" } as never);
    await likeOnYoutube("bbbbbbbbbbb");
    await mirrorEverything();
    expect(likeCalls()).toHaveLength(1);
  });

  it("asks the account nothing when there is nothing to send", async () => {
    await mirrorEverything();
    expect(postInnertube).not.toHaveBeenCalled();
  });
});

describe("videoIdsIn", () => {
  it("finds the videos in TV tiles", () => {
    expect(videoIdsIn([tile("aaaaaaaaaaa"), tile("bbbbbbbbbbb"), tile("aaaaaaaaaaa")])).toEqual(["aaaaaaaaaaa", "bbbbbbbbbbb"]);
  });
});

describe("watchtimeUrl", () => {
  it("reports the play from the start through the listened point", () => {
    const url = watchtimeUrl("https://s.youtube.com/api/stats/watchtime?ns=yt&docid=abcdefghijk", 95.4);
    const params = new URL(url).searchParams;
    expect(params.get("docid")).toBe("abcdefghijk");
    expect(params.get("st")).toBe("0");
    expect(params.get("et")).toBe("95");
    expect(params.get("cmt")).toBe("95");
  });
});
