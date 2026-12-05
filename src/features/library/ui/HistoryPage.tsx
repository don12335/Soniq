import { useSyncExternalStore } from "react";
import { listHistory, subscribeToHistory } from "@/shared/api/localHistory";
import { playerEngine } from "@/features/player";
import { useTranslation } from "@/languages";
import SongCardWithMenu from "@/features/player/ui/SongCardWithMenu";
import type { Track as ContractTrack } from "@/shared/contracts";
import type { Track } from "@/shared/types";

function toPlayerTrack(track: ContractTrack): Track {
  return {
    id: track.id,
    title: track.title,
    artists: track.artists.map((artist) => artist.name).join(", "),
    artistList: track.artists,
    coverUrl: track.cover?.url ?? "",
    durationMs: track.durationMs,
    playCount: 0,
    explicit: track.explicit,
    ...(track.album ? { album: track.album } : {}),
  };
}

let historySnapshot = listHistory(undefined, 200).items;

function subscribeHistory(listener: () => void) {
  return subscribeToHistory(() => {
    historySnapshot = listHistory(undefined, 200).items;
    listener();
  });
}

export default function HistoryPage() {
  const { t } = useTranslation();
  const items = useSyncExternalStore(subscribeHistory, () => historySnapshot, () => historySnapshot);
  const tracks = items.map((item) => toPlayerTrack(item.track));

  return (
    <div className="h-full overflow-y-auto px-[28px] pb-[24px] pt-[64px]">
      <h1 className="m-0 text-[28px] font-[700] tracking-[-0.03em] text-text-primary">{t("library.history")}</h1>
      <div className="mt-[16px] flex flex-col">
        {tracks.map((track) => (
          <SongCardWithMenu
            key={track.id}
            id={track.id}
            title={track.title}
            artists={track.artists}
            coverUrl={track.coverUrl}
            durationMs={track.durationMs}
            explicit={track.explicit}
            onPlay={() => playerEngine.playTrack(track, tracks, "history")}
          />
        ))}
      </div>
    </div>
  );
}
