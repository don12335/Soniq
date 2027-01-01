import { useEffect, useState, useSyncExternalStore } from "react";
import { queryCache } from "@/shared/cache/queryCache";
import { isSignedInToYoutube, subscribeToYoutubeAuth } from "@/shared/media/innertube/youtubeAuth";
import { fetchYoutubePlaylists, type YoutubePlaylistSummary } from "@/shared/media/innertube/youtubePlaylists";
import { log } from "@/shared/utils/logger";
import { useYoutubePlaylistsStore } from "../store/youtubePlaylistsStore";

const CACHE_KEY = "youtube:playlists";
const NONE: YoutubePlaylistSummary[] = [];

// the next account must not start from this one's list
subscribeToYoutubeAuth((credentials) => {
  if (!credentials) queryCache.delete(CACHE_KEY);
});

export function useYoutubePlaylists(): { playlists: YoutubePlaylistSummary[]; failed: boolean } {
  const enabled = useYoutubePlaylistsStore((state) => state.enabled);
  const signedIn = useSyncExternalStore(subscribeToYoutubeAuth, isSignedInToYoutube, isSignedInToYoutube);
  const active = enabled && signedIn;
  const [playlists, setPlaylists] = useState(() => queryCache.get<YoutubePlaylistSummary[]>(CACHE_KEY) ?? NONE);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!active) return;
    let mounted = true;
    const show = (next: YoutubePlaylistSummary[]) => {
      if (mounted) setPlaylists(next);
    };
    const unsubscribe = queryCache.subscribe<YoutubePlaylistSummary[]>(CACHE_KEY, show);
    queryCache.fetchWithSwr(CACHE_KEY, () => fetchYoutubePlaylists()).then(
      ({ data }) => show(data),
      (error) => {
        log("yellow", "youtube", `playlists: ${error instanceof Error ? error.message : String(error)}`);
        if (!mounted) return;
        setPlaylists(NONE);
        setFailed(true);
      },
    );
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [active]);

  return { playlists: active ? playlists : NONE, failed: active && failed };
}
