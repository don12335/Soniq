import { useEffect, useRef } from "react";
import { usePlayerState } from "@/features/player/hooks/usePlayerState";
import { useIsTrackLiked, useLikeTrack, useUnlikeTrack } from "@/features/library/hooks";
import { showToast } from "@/shared/ui/Toast";
import type { OverlayAction } from "@/features/overlay/contracts";

/** Keeps the system-wide like shortcut working after the floating window is gone. */
export function useGlobalLikeShortcut() {
  const player = usePlayerState();
  const currentTrack = player.currentTrack;
  const isLiked = useIsTrackLiked(currentTrack?.id);
  const likeMutation = useLikeTrack();
  const unlikeMutation = useUnlikeTrack();
  const busy = useRef(false);

  useEffect(() => {
    window.linerElectron?.setOverlayAuthenticated?.(true);
  }, []);

  useEffect(() => {
    if (!window.linerElectron?.onOverlayAction) return;
    return window.linerElectron.onOverlayAction((action: OverlayAction) => {
      if (action.type !== "like" || !currentTrack || busy.current) return;
      busy.current = true;
      const fromGlobal = Boolean(
        (action.payload as { fromGlobalShortcut?: boolean } | undefined)?.fromGlobalShortcut ||
          (action as { fromGlobalShortcut?: boolean }).fromGlobalShortcut,
      );
      const onSettled = () => {
        busy.current = false;
      };
      if (isLiked) {
        unlikeMutation.mutate(currentTrack.id, {
          onSuccess: () => {
            if (fromGlobal) {
              showToast(currentTrack.title || "Song", "info", {
                description: "Removed from favorites",
              });
            }
          },
          onSettled,
        });
      } else {
        likeMutation.mutate(currentTrack.id, {
          onSuccess: () => {
            if (fromGlobal) {
              showToast(currentTrack.title || "Song", "checkmark", {
                description: "Added to favorites",
              });
            }
          },
          onSettled,
        });
      }
    });
  }, [currentTrack, isLiked, likeMutation, unlikeMutation]);
}
