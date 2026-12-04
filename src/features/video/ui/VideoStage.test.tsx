import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { VideoStage } from "./VideoStage";
import { useVideoStore } from "../store/videoStore";

// Both hooks reach for the network and the audio element; the stage itself is
// what these tests are about.
vi.mock("../hooks/useVideoStage", () => ({ useVideoStage: () => undefined }));
vi.mock("../hooks/useVideoClock", () => ({ useVideoClock: () => undefined }));

describe("VideoStage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const readyState = {
    enabled: true,
    status: "ready" as const,
    trackId: "track-1",
    url: "https://example.test/video.mp4",
    aspectRatio: 16 / 9,
    dismissedTrackId: null,
    expanded: false,
    offsetX: 0,
    offsetY: 0,
  };

  // The stage portals into the body so no shell transform can anchor it.
  const stage = () => document.body.querySelector("video");

  const render = async () => {
    await act(async () => {
      root.render(<VideoStage />);
    });
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    useVideoStore.setState(readyState);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    useVideoStore.getState().reset();
  });

  it("stays out of the way until a stream is ready", async () => {
    useVideoStore.setState({ status: "loading", url: null });
    await render();

    expect(stage()).toBeNull();
  });

  it("shows the resolved stream in a preview", async () => {
    await render();

    const video = stage();
    expect(video?.getAttribute("src")).toBe(readyState.url);
    expect(video?.muted).toBe(true);
  });

  it("keeps the expanded controls clear of the window buttons", async () => {
    await render();

    const controls = () => stage()?.nextElementSibling as HTMLElement;
    expect(controls().className).toContain("right-[6px]");

    await act(async () => {
      useVideoStore.getState().setExpanded(true);
    });

    // The minimize/maximize/close pill owns the top-right corner, so an
    // expanded video has to put its own buttons on the other side.
    expect(controls().className).toContain("left-[20px]");
    expect(controls().className).not.toContain("right-[6px]");
  });

  it("collapses on Escape", async () => {
    useVideoStore.setState({ expanded: true });
    await render();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });

    expect(useVideoStore.getState().expanded).toBe(false);
  });

  it("hides the preview for the current track when dismissed", async () => {
    await render();

    const close = stage()?.nextElementSibling?.lastElementChild as HTMLButtonElement;
    await act(async () => {
      close.click();
    });

    expect(useVideoStore.getState().dismissedTrackId).toBe("track-1");
    expect(stage()).toBeNull();
  });
});
