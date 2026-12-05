const STORAGE_KEY = "soniq_pinned_playlists_v1";

const listeners = new Set<() => void>();
let pinnedIds = read();

function read(): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function publish(next: string[]): void {
  pinnedIds = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // the in-memory list still updates this session
  }
  listeners.forEach((listener) => listener());
}

export function getPinnedPlaylistIds(): string[] {
  return pinnedIds;
}

export function isPlaylistPinned(id: string): boolean {
  return pinnedIds.includes(id);
}

export function togglePinnedPlaylist(id: string): void {
  publish(pinnedIds.includes(id) ? pinnedIds.filter((item) => item !== id) : [...pinnedIds, id]);
}

export function subscribePinnedPlaylists(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
