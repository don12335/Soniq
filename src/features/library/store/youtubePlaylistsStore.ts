import { create } from "zustand";
import { persist } from "zustand/middleware";

interface YoutubePlaylistsState {
  /** Show the account's YouTube Music playlists in the library. */
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}

export const useYoutubePlaylistsStore = create<YoutubePlaylistsState>()(
  persist(
    (set) => ({
      enabled: true,
      setEnabled: (enabled) => set({ enabled }),
    }),
    { name: "soniq_youtube_playlists_v1" },
  ),
);
