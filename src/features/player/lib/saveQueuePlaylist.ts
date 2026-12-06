import { api } from "@/shared/api";
import type { Track as ApiTrack } from "@/shared/contracts";
import type { Track } from "@/shared/types";
import { notifyLibraryChanged } from "@/features/library/hooks/usePlaylists";

const TITLE_MAX = 20;

function snapshot(track: Track): ApiTrack {
  const artists = track.artistList?.length
    ? track.artistList.map((artist) => ({
        id: ("id" in artist && artist.id) || track.artistId || "unknown",
        name: artist.name,
      }))
    : [
        {
          id: track.artistId || "unknown",
          name: track.artists?.trim() || "Unknown Artist",
        },
      ];
  return {
    id: track.id,
    title: track.title || "Unknown Track",
    artists,
    album: track.album
      ? { id: track.album.id || "", title: track.album.title || "" }
      : undefined,
    cover: track.coverUrl ? { url: track.coverUrl, width: 512, height: 512 } : undefined,
    durationMs: track.durationMs || 0,
  };
}

export function queueSnapshots(tracks: Track[]): ApiTrack[] {
  const seen = new Set<string>();
  const snapshots: ApiTrack[] = [];
  for (const track of tracks) {
    if (!track.id || seen.has(track.id)) continue;
    seen.add(track.id);
    snapshots.push(snapshot(track));
  }
  return snapshots;
}

export async function saveQueueAsPlaylist(title: string, tracks: Track[]): Promise<string> {
  const playlist = await api.createPlaylist({
    title: title.trim().slice(0, TITLE_MAX),
  });
  try {
    const songs = queueSnapshots(tracks);
    if (songs.length > 0) {
      await api.addPlaylistTrackSnapshots(playlist.id, songs);
    }
  } finally {
    notifyLibraryChanged();
  }
  return playlist.title || title.trim();
}
