import { describe, expect, it } from "vitest";
import { extractVideoFormats, isWatchableMusicVideo } from "./innertubeVideoFormats";

function player(videoType: string | null, fps?: number) {
  return {
    videoDetails: videoType ? { musicVideoType: videoType } : {},
    streamingData: {
      adaptiveFormats: [
        {
          itag: 136,
          url: "https://example.test/video",
          mimeType: "video/mp4; codecs=\"avc1\"",
          width: 1280,
          height: 720,
          ...(fps === undefined ? {} : { fps }),
        },
      ],
    },
  };
}

describe("isWatchableMusicVideo", () => {
  it("keeps official videos and rejects art tracks", () => {
    const official = extractVideoFormats(player("MUSIC_VIDEO_TYPE_OMV", 30));
    const art = extractVideoFormats(player("MUSIC_VIDEO_TYPE_ATV", 1));
    expect(isWatchableMusicVideo("MUSIC_VIDEO_TYPE_OMV", official)).toBe(true);
    expect(isWatchableMusicVideo("MUSIC_VIDEO_TYPE_ATV", art)).toBe(false);
  });

  it("does not treat a still cover with no fps as a video", () => {
    const still = extractVideoFormats(player(null));
    expect(still[0]?.fps).toBe(0);
    expect(isWatchableMusicVideo(null, still)).toBe(false);
  });

  it("accepts an untyped stream only when the picture moves", () => {
    const moving = extractVideoFormats(player(null, 30));
    expect(isWatchableMusicVideo(null, moving)).toBe(true);
  });
});
