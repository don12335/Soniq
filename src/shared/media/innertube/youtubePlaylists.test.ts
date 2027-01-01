import { beforeEach, describe, expect, it, vi } from "vitest";

const postInnertube = vi.hoisted(() => vi.fn());
vi.mock("./innertubeClient", () => ({ postInnertube }));

import { fetchYoutubePlaylist, fetchYoutubePlaylists, isYoutubeAccountPlaylist, playlistsIn, tracksIn } from "./youtubePlaylists";

const playlistTile = (id: string, title: string, count = "49") => ({
  tileRenderer: {
    header: {
      tileHeaderRenderer: {
        thumbnail: { thumbnails: [{ url: "https://i.ytimg.com/vi/lYsIYKsXheE/hqdefault.jpg", width: 320, height: 180 }] },
        thumbnailOverlays: [
          { thumbnailOverlayTimeStatusRenderer: { text: { runs: [{ text: count, bold: true }, { text: " videos" }] } } },
        ],
      },
    },
    metadata: { tileMetadataRenderer: { title: { simpleText: title } } },
    onSelectCommand: { browseEndpoint: { browseId: `VL${id}` } },
    contentId: id,
    contentType: "TILE_CONTENT_TYPE_PLAYLIST",
  },
});

const videoTile = (id: string, title: string, artist: string, length?: string) => ({
  tileRenderer: {
    header: {
      tileHeaderRenderer: {
        thumbnailOverlays: length ? [{ thumbnailOverlayTimeStatusRenderer: { text: { simpleText: length } } }] : [],
      },
    },
    metadata: {
      tileMetadataRenderer: {
        title: { simpleText: title },
        lines: [
          {
            lineRenderer: {
              items: [
                {
                  lineItemRenderer: {
                    text: { runs: [{ text: artist, navigationEndpoint: { browseEndpoint: { browseId: "UCartist" } } }] },
                  },
                },
              ],
            },
          },
          { lineRenderer: { items: [{ lineItemRenderer: { text: { simpleText: "2B views" } } }] } },
        ],
      },
    },
    onSelectCommand: { watchEndpoint: { videoId: id } },
    contentId: id,
    contentType: "TILE_CONTENT_TYPE_VIDEO",
  },
});

const more = (continuation: string) => ({ continuations: [{ nextContinuationData: { continuation } }] });

beforeEach(() => postInnertube.mockReset());

describe("YouTube account playlists", () => {
  it("lists playlists without watch later and mixes", async () => {
    postInnertube
      .mockResolvedValueOnce({ contents: [playlistTile("PL1", "Night drive"), playlistTile("WL", "Watch later")], ...more("page2") })
      .mockResolvedValueOnce({ contents: [playlistTile("PL2", "Gym", "1,204"), playlistTile("RDabc", "My mix")] });
    const playlists = await fetchYoutubePlaylists();
    expect(playlists.map(({ id, title, trackCount }) => [id, title, trackCount])).toEqual([
      ["PL1", "Night drive", 49],
      ["PL2", "Gym", 1204],
    ]);
    expect(playlists[0].cover?.url).toContain("lYsIYKsXheE");
    expect(isYoutubeAccountPlaylist("PL2")).toBe(true);
    expect(isYoutubeAccountPlaylist("WL")).toBe(false);
  });

  it("reads the newer lockup layout", () => {
    const body = {
      lockupViewModel: {
        contentImage: {
          collectionThumbnailViewModel: {
            primaryThumbnail: {
              thumbnailViewModel: {
                image: { sources: [{ url: "https://i.ytimg.com/vi/a/hqdefault.jpg", width: 320, height: 180 }] },
                overlays: [{ thumbnailBadgeViewModel: { text: "12 videos" } }],
              },
            },
          },
        },
        metadata: { lockupMetadataViewModel: { title: { content: "Rain" } } },
        contentId: "PL3",
        contentType: "LOCKUP_CONTENT_TYPE_PLAYLIST",
      },
    };
    expect(playlistsIn(body)).toEqual([
      { id: "PL3", title: "Rain", trackCount: 12, cover: { url: "https://i.ytimg.com/vi/a/hqdefault.jpg", width: 320, height: 180 } },
    ]);
  });

  it("reads every page of a playlist and leaves out unavailable entries", async () => {
    postInnertube
      .mockResolvedValueOnce({
        entityMetadataRenderer: { title: { simpleText: "Night drive" } },
        contents: [videoTile("aaaaaaaaaaa", "One", "Artist - Topic", "4:13"), videoTile("bbbbbbbbbbb", "[Private video]", "")],
        ...more("page2"),
      })
      .mockResolvedValueOnce({ contents: [videoTile("ccccccccccc", "Two", "Band", "1:02:03")] });
    const playlist = await fetchYoutubePlaylist("PL1");
    expect(postInnertube.mock.calls.map((call) => call[1])).toEqual([{ browseId: "VLPL1" }, { continuation: "page2" }]);
    expect(playlist.title).toBe("Night drive");
    expect(playlist.tracks.map((track) => [track.id, track.artists[0].name, track.durationMs])).toEqual([
      ["aaaaaaaaaaa", "Artist", 253_000],
      ["ccccccccccc", "Band", 3_723_000],
    ]);
  });

  it("keeps Shorts, which have no length", () => {
    const { tileRenderer } = videoTile("ddddddddddd", "Short", "Band");
    const short = { ...tileRenderer, onSelectCommand: { reelWatchEndpoint: { videoId: "ddddddddddd" } } };
    expect(tracksIn({ tileRenderer: short }).map((track) => track.id)).toEqual(["ddddddddddd"]);
  });
});
