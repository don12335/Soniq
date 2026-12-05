import { describe, expect, it } from "vitest";
import { watchtimeUrl } from "./youtubeMirror";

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
