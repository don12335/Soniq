import { useEffect } from "react";
import { resolveDirectVideoStream, toVideoId } from "@/shared/media/innertube";
import { toPlayableMediaUrl } from "@/shared/platform";
import { log } from "@/shared/utils/logger";
import { usePlayerStore } from "@/features/player/store/playerStore";
import { useVideoStore } from "../store/videoStore";

// Audio resolution hands its player response to the video cache, so waiting a
// moment after the track changes usually turns the lookup below into a cache hit.
const RESOLVE_DELAY_MS = 600;

/** Keeps the video stream in step with the track the player is on. */
export function useVideoStage(): void {
  const enabled = useVideoStore((state) => state.enabled);
  const trackId = usePlayerStore((state) => state.currentTrack?.id ?? null);
  const isActive = usePlayerStore((state) => state.status !== "idle" && state.status !== "error");

  useEffect(() => {
    if (!enabled || !trackId || !isActive) {
      if (useVideoStore.getState().trackId) useVideoStore.getState().reset();
      return;
    }

    const videoId = toVideoId(trackId);
    useVideoStore.getState().beginLoad(trackId);
    if (!videoId) {
      useVideoStore.getState().setUnavailable(trackId);
      return;
    }
    if (useVideoStore.getState().status === "ready") return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      void resolveDirectVideoStream(videoId, { signal: controller.signal })
        .then((stream) => {
          useVideoStore
            .getState()
            .setStream(trackId, toPlayableMediaUrl(stream.url), stream.width / stream.height);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          log("yellow", "playback", `no video for ${videoId}: ${error instanceof Error ? error.message : String(error)}`);
          useVideoStore.getState().setUnavailable(trackId);
        });
    }, RESOLVE_DELAY_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, trackId, isActive]);
}
