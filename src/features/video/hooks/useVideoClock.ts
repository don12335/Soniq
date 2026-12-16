import { useEffect, type RefObject } from "react";

// The picture is a silent layer on top of the existing audio element: the audio
// stays the single source of truth for position, speed and scrobbling, so none
// of the caching, crossfade or pitch pipeline has to learn about video.
const MAX_DRIFT_S = 0.35;
const DRIFT_CHECK_MS = 500;

function audioElement(): HTMLAudioElement | null {
  return document.getElementById("liner-audio") as HTMLAudioElement | null;
}

export function useVideoClock(videoRef: RefObject<HTMLVideoElement | null>, url: string | null): void {
  useEffect(() => {
    const video = videoRef.current;
    const audio = audioElement();
    if (!video || !audio || !url) return;

    video.muted = true;
    video.defaultMuted = true;
    video.disableRemotePlayback = true;

    const align = () => {
      if (!Number.isFinite(audio.currentTime)) return;
      if (Math.abs(video.currentTime - audio.currentTime) > MAX_DRIFT_S) {
        video.currentTime = audio.currentTime;
      }
      if (video.playbackRate !== audio.playbackRate) video.playbackRate = audio.playbackRate;
    };

    const follow = () => {
      align();
      if (audio.paused) {
        if (!video.paused) video.pause();
        return;
      }
      if (video.paused) {
        const keepAudio = !audio.paused;
        // A rejected play() only means the picture stays still. If iOS pauses the
        // song to start the picture, put the song back.
        void video.play().then(() => {
          if (keepAudio && audio.paused) void audio.play().catch(() => undefined);
        }).catch(() => undefined);
      }
    };

    const snap = () => {
      if (Number.isFinite(audio.currentTime)) video.currentTime = audio.currentTime;
    };

    follow();
    const interval = setInterval(follow, DRIFT_CHECK_MS);
    audio.addEventListener("play", follow);
    audio.addEventListener("pause", follow);
    audio.addEventListener("ratechange", follow);
    audio.addEventListener("seeked", snap);
    video.addEventListener("loadedmetadata", follow);

    return () => {
      clearInterval(interval);
      audio.removeEventListener("play", follow);
      audio.removeEventListener("pause", follow);
      audio.removeEventListener("ratechange", follow);
      audio.removeEventListener("seeked", snap);
      video.removeEventListener("loadedmetadata", follow);
      video.pause();
    };
  }, [videoRef, url]);
}
