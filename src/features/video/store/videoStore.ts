import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { debouncedStorage } from "@/shared/utils/storage";

export type VideoStatus = "idle" | "loading" | "ready" | "unavailable";

export interface VideoStore {
  /** User preference: watch the picture when the track is a real video. */
  enabled: boolean;
  expanded: boolean;
  /** Hidden for this track only; the next track gets the preview back. */
  dismissedTrackId: string | null;
  status: VideoStatus;
  trackId: string | null;
  url: string | null;
  aspectRatio: number;
  /** How far the preview was dragged away from its corner above the player. */
  offsetX: number;
  offsetY: number;

  setEnabled: (enabled: boolean) => void;
  toggleEnabled: () => void;
  setExpanded: (expanded: boolean) => void;
  setOffset: (offsetX: number, offsetY: number) => void;
  dismissCurrent: () => void;
  beginLoad: (trackId: string) => void;
  setStream: (trackId: string, url: string, aspectRatio: number) => void;
  setUnavailable: (trackId: string) => void;
  reset: () => void;
}

const VIDEO_SESSION_STORAGE_KEY = "soniq_video_v2";

export const useVideoStore = create<VideoStore>()(
  persist(
    (set, get) => ({
      enabled: false,
      expanded: false,
      dismissedTrackId: null,
      status: "idle",
      trackId: null,
      url: null,
      aspectRatio: 16 / 9,
      offsetX: 0,
      offsetY: 0,

      setEnabled: (enabled) =>
        set(
          enabled
            ? { enabled }
            : { enabled, expanded: false, status: "idle", trackId: null, url: null },
        ),
      toggleEnabled: () => get().setEnabled(!get().enabled),
      setExpanded: (expanded) => set({ expanded }),
      setOffset: (offsetX, offsetY) => set({ offsetX, offsetY }),
      dismissCurrent: () => set({ dismissedTrackId: get().trackId, expanded: false }),

      beginLoad: (trackId) => {
        if (get().trackId === trackId && get().status === "ready") return;
        set({ trackId, status: "loading", url: null, expanded: false });
      },
      setStream: (trackId, url, aspectRatio) => {
        if (get().trackId !== trackId) return;
        set({ status: "ready", url, aspectRatio });
      },
      setUnavailable: (trackId) => {
        if (get().trackId !== trackId) return;
        set({ status: "unavailable", url: null, expanded: false });
      },
      reset: () =>
        set({ status: "idle", trackId: null, url: null, expanded: false, dismissedTrackId: null }),
    }),
    {
      name: VIDEO_SESSION_STORAGE_KEY,
      storage: createJSONStorage(() => debouncedStorage),
      partialize: (state) => ({
        enabled: state.enabled,
        offsetX: state.offsetX,
        offsetY: state.offsetY,
      }),
    },
  ),
);
