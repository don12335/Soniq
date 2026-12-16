import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, animate, motion, useMotionValue } from "framer-motion";
import { CloseLine, FullscreenExitLine, FullscreenLine } from "@mingcute/react";
import { useTranslation } from "@/languages";
import { useVideoStore } from "../store/videoStore";
import { useVideoClock } from "../hooks/useVideoClock";
import { useVideoStage } from "../hooks/useVideoStage";

const PREVIEW_WIDTH = 248;
const EDGE_GAP = 16;
const DOCK_LOOKUP_FRAMES = 40;
const CLICK_SLOP_PX = 4;

/** Settles with a little overshoot, so moving the preview feels like jelly. */
const JELLY = { type: "spring", stiffness: 420, damping: 13, mass: 0.8 } as const;
/** Carries the preview between its corner and full screen without wobbling. */
const GLIDE = { type: "spring", stiffness: 260, damping: 28, mass: 0.9 } as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function useViewport() {
  const [size, setSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  useEffect(() => {
    const measure = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  return size;
}

/**
 * Top edge of the bottom chrome (mini player, tab bar), so the preview starts
 * above the player instead of covering it.
 *
 * @param trackId - Re-measures per track, since the chrome mounts with playback
 * @param viewportHeight - Fallback, and a reason to measure again after a resize
 */
function useDockTop(trackId: string | null, viewportHeight: number): number {
  const [dockTop, setDockTop] = useState(viewportHeight);

  useEffect(() => {
    let frame = 0;
    let attempts = 0;
    const observers: ResizeObserver[] = [];

    const measure = () => {
      const docks = [...document.querySelectorAll<HTMLElement>("[data-player-dock]")];
      const tops = docks
        .map((dock) => dock.getBoundingClientRect().top)
        .filter((top) => top > 0);
      setDockTop(tops.length > 0 ? Math.min(...tops) : viewportHeight);
      return docks;
    };

    const attach = () => {
      const docks = measure();
      if (docks.length === 0) {
        // The chrome mounts with the mini player, which can lag the first frame.
        if (attempts++ < DOCK_LOOKUP_FRAMES) frame = requestAnimationFrame(attach);
        return;
      }
      for (const dock of docks) {
        const observer = new ResizeObserver(measure);
        observer.observe(dock);
        observers.push(observer);
      }
    };

    frame = requestAnimationFrame(attach);
    return () => {
      cancelAnimationFrame(frame);
      for (const observer of observers) observer.disconnect();
    };
  }, [trackId, viewportHeight]);

  return dockTop;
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
  const offsetX = useVideoStore((state) => state.offsetX);
  const offsetY = useVideoStore((state) => state.offsetY);
  const setExpanded = useVideoStore((state) => state.setExpanded);
  const setOffset = useVideoStore((state) => state.setOffset);
  const dismissCurrent = useVideoStore((state) => state.dismissCurrent);

  const videoRef = useRef<HTMLVideoElement>(null);
  useVideoClock(videoRef, url);

  const viewport = useViewport();
  const dockTop = useDockTop(trackId, viewport.height);

  const x = useMotionValue(offsetX);
  const y = useMotionValue(offsetY);
  const [dragging, setDragging] = useState(false);
  const movedRef = useRef(false);

  const previewHeight = Math.round(PREVIEW_WIDTH / (aspectRatio || 16 / 9));
  const previewLeft = EDGE_GAP;
  const previewTop = Math.max(EDGE_GAP, dockTop - previewHeight - EDGE_GAP);

  // How far the preview may travel from its corner before it leaves the window.
  const limits = {
    left: EDGE_GAP - previewLeft,
    right: Math.max(0, viewport.width - EDGE_GAP - PREVIEW_WIDTH - previewLeft),
    top: EDGE_GAP - previewTop,
    bottom: Math.max(0, viewport.height - EDGE_GAP - previewHeight - previewTop),
  };

  // Full screen covers the window, so the drag offset folds away on the way out
  // and unfolds on the way back. Clamping here also rescues an offset stored
  // when the window was bigger.
  const restX = expanded ? 0 : clamp(offsetX, limits.left, limits.right);
  const restY = expanded ? 0 : clamp(offsetY, limits.top, limits.bottom);

  const collapse = useCallback(() => setExpanded(false), [setExpanded]);

  useEffect(() => {
    const spring = expanded ? GLIDE : JELLY;
    const toX = animate(x, restX, spring);
    const toY = animate(y, restY, spring);
    return () => {
      toX.stop();
      toY.stop();
    };
  }, [expanded, restX, restY, x, y]);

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

  // Storing the resting place is enough: the effect above springs the preview
  // out of the rubber band it was released in.
  const handleDragEnd = () => {
    setDragging(false);
    setOffset(
      clamp(x.get(), limits.left, limits.right),
      clamp(y.get(), limits.top, limits.bottom),
    );
  };

  const handleClick = () => {
    if (movedRef.current) {
      movedRef.current = false;
      return;
    }
    setExpanded(!expanded);
  };

  if (!enabled || status !== "ready" || !url || trackId === dismissedTrackId) return null;

  // Rendered into the body so the window coordinates below are the real ones:
  // anywhere inside a shell, a transformed ancestor would anchor `fixed` to itself.
  return createPortal(
    <>
      <AnimatePresence>
        {expanded && (
          <motion.div
            key="video-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24 }}
            onClick={collapse}
            className="fixed inset-0 z-[74] bg-black/[0.92]"
          />
        )}
      </AnimatePresence>

      <motion.div
        drag={!expanded}
        dragConstraints={limits}
        dragElastic={0.14}
        dragMomentum={false}
        onDragStart={() => {
          setDragging(true);
          movedRef.current = false;
        }}
        onDrag={(_, info) => {
          if (Math.hypot(info.offset.x, info.offset.y) > CLICK_SLOP_PX) movedRef.current = true;
        }}
        onDragEnd={handleDragEnd}
        initial={false}
        animate={{
          left: expanded ? 0 : previewLeft,
          top: expanded ? 0 : previewTop,
          width: expanded ? viewport.width : PREVIEW_WIDTH,
          height: expanded ? viewport.height : previewHeight,
          borderRadius: expanded ? 0 : 14,
          scale: dragging ? 1.05 : 1,
        }}
        transition={{ ...GLIDE, scale: JELLY }}
        style={{ x, y, position: "fixed", zIndex: expanded ? 75 : 60 }}
        className={`overflow-hidden bg-black ${
          expanded
            ? ""
            : `border border-border-primary/60 shadow-2xl ${dragging ? "cursor-grabbing" : "cursor-grab"}`
        }`}
      >
        <video
          ref={videoRef}
          src={url}
          muted
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          draggable={false}
          onClick={handleClick}
          className="h-full w-full object-contain"
        />

        {/* Expanded controls stay left: the window buttons own the top-right corner. */}
        <div
          className={`absolute flex gap-[6px] ${
            expanded ? "left-[20px] top-[20px]" : "right-[6px] top-[6px]"
          }`}
        >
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
      </motion.div>
    </>,
    document.body,
  );
}
