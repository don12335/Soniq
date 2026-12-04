import { useCallback, useEffect, useRef, useState } from "react";
import { CloseLine, FullscreenExitLine, FullscreenLine } from "@mingcute/react";
import { useTranslation } from "@/languages";
import { isMobileLayout } from "@/shared/platform";
import { useVideoStore } from "../store/videoStore";
import { useVideoClock } from "../hooks/useVideoClock";
import { useVideoStage } from "../hooks/useVideoStage";

const PREVIEW_WIDTH = 248;
const MOBILE_BOTTOM = "calc(var(--m-tab-h) + var(--m-mini-h) + var(--safe-bottom) + 18px)";
const DOCK_GAP = 16;
const DOCK_LOOKUP_FRAMES = 40;

/**
 * Distance from the bottom of the window to the top of the player dock, so the
 * preview sits above the mini player instead of covering it.
 */
function useDockBottom(): string {
  const [bottom, setBottom] = useState<string>(() =>
    isMobileLayout() ? MOBILE_BOTTOM : `${DOCK_GAP}px`,
  );

  useEffect(() => {
    if (isMobileLayout()) {
      setBottom(MOBILE_BOTTOM);
      return;
    }

    let frame = 0;
    let attempts = 0;
    let observer: ResizeObserver | undefined;

    const attach = () => {
      const dock = document.querySelector<HTMLElement>("[data-player-dock]");
      if (!dock) {
        // The dock mounts with the mini player, which can lag the first video frame.
        if (attempts++ < DOCK_LOOKUP_FRAMES) frame = requestAnimationFrame(attach);
        return;
      }
      const measure = () => setBottom(`${dock.offsetHeight + DOCK_GAP}px`);
      measure();
      observer = new ResizeObserver(measure);
      observer.observe(dock);
    };

    frame = requestAnimationFrame(attach);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, []);

  return bottom;
}

export function VideoStage() {
  const { t } = useTranslation();
  useVideoStage();

  const url = useVideoStore((state) => state.url);
  const status = useVideoStore((state) => state.status);
  const enabled = useVideoStore((state) => state.enabled);
  const expanded = useVideoStore((state) => state.expanded);
  const aspectRatio = useVideoStore((state) => state.aspectRatio);
  const trackId = useVideoStore((state) => state.trackId);
  const dismissedTrackId = useVideoStore((state) => state.dismissedTrackId);
  const setExpanded = useVideoStore((state) => state.setExpanded);
  const dismissCurrent = useVideoStore((state) => state.dismissCurrent);

  const videoRef = useRef<HTMLVideoElement>(null);
  const dockBottom = useDockBottom();
  useVideoClock(videoRef, url);

  const collapse = useCallback(() => setExpanded(false), [setExpanded]);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      collapse();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [expanded, collapse]);

  if (!enabled || status !== "ready" || !url || trackId === dismissedTrackId) return null;

  return (
    <div
      className={
        expanded
          ? "fixed inset-0 z-[300] flex items-center justify-center bg-black/95"
          : "fixed z-[60] overflow-hidden rounded-[14px] border border-border-primary/60 bg-black shadow-2xl"
      }
      style={
        expanded
          ? undefined
          : { left: `${DOCK_GAP}px`, bottom: dockBottom, width: `${PREVIEW_WIDTH}px` }
      }
    >
      <video
        ref={videoRef}
        src={url}
        muted
        playsInline
        disablePictureInPicture
        className={
          expanded
            ? "max-h-full max-w-full object-contain"
            : "block w-full cursor-pointer object-cover"
        }
        style={expanded ? undefined : { aspectRatio: `${aspectRatio}` }}
        onClick={expanded ? collapse : () => setExpanded(true)}
      />

      <div className={`absolute flex gap-[6px] ${expanded ? "right-[20px] top-[20px]" : "right-[6px] top-[6px]"}`}>
        <button
          type="button"
          aria-label={expanded ? t("video.collapse") : t("video.expand")}
          onClick={() => setExpanded(!expanded)}
          className="flex size-[28px] items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition-colors hover:bg-black/80"
        >
          {expanded ? <FullscreenExitLine size={15} /> : <FullscreenLine size={15} />}
        </button>
        <button
          type="button"
          aria-label={t("video.close")}
          onClick={dismissCurrent}
          className="flex size-[28px] items-center justify-center rounded-full bg-black/55 text-white backdrop-blur transition-colors hover:bg-black/80"
        >
          <CloseLine size={15} />
        </button>
      </div>
    </div>
  );
}
