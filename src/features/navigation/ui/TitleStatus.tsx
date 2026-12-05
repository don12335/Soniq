import { useEffect, useState } from "react";

function formatRate(bytesPerSecond: number): string {
  if (bytesPerSecond < 1024) return `${Math.round(bytesPerSecond)} B/s`;
  if (bytesPerSecond < 1024 * 1024) return `${(bytesPerSecond / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSecond / 1024 / 1024).toFixed(1)} MB/s`;
}

function useDownloadRate(): number {
  const [rate, setRate] = useState(0);

  useEffect(() => {
    let bytes = 0;
    let last = performance.now();
    let observer: PerformanceObserver | undefined;
    try {
      observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          bytes += (entry as PerformanceResourceTiming).transferSize || 0;
        }
      });
      observer.observe({ type: "resource", buffered: false });
    } catch {
      return;
    }
    const timer = window.setInterval(() => {
      const now = performance.now();
      const seconds = Math.max((now - last) / 1000, 0.001);
      setRate(bytes / seconds);
      bytes = 0;
      last = now;
    }, 1000);
    return () => {
      observer?.disconnect();
      window.clearInterval(timer);
    };
  }, []);

  return rate;
}

/** The thin status pill at the top of the window: name and transfer rate. */
export function TitleStatus() {
  const down = useDownloadRate();

  return (
    <div
      data-window-drag
      className="pointer-events-auto absolute left-1/2 top-[14px] z-[78] flex -translate-x-1/2 items-center gap-[10px] rounded-full bg-bg-panel/80 px-[14px] py-[5px] text-[12px] text-text-secondary backdrop-blur-xl"
      style={{ fontFamily: "var(--font-inter), sans-serif" }}
    >
      <span className="font-[600] text-text-primary">Soniq</span>
      <span className="text-text-tertiary" aria-hidden>
        ↕
      </span>
      <span className="tabular-nums">0 B/s</span>
      <span className="text-text-tertiary" aria-hidden>
        ↓
      </span>
      <span className="tabular-nums">{formatRate(down)}</span>
    </div>
  );
}
