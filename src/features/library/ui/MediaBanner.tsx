import type { ReactNode } from "react";
import { PlayFill, Search2Line } from "@mingcute/react";
import { LuShuffle } from "react-icons/lu";
import CoverImage from "@/features/covers/ui/CoverImage";
import Button from "@/shared/ui/Button";

export function MediaBanner({
  coverUrl,
  title,
  subtitle,
  meta,
  playLabel,
  queueLabel,
  onPlay,
  onShuffle,
  onAddToQueue,
  searchQuery,
  onSearchQuery,
  searchPlaceholder,
  extra,
}: {
  coverUrl?: string;
  title: string;
  subtitle?: ReactNode;
  meta?: ReactNode;
  playLabel: string;
  queueLabel: string;
  onPlay: () => void;
  onShuffle: () => void;
  onAddToQueue: () => void;
  searchQuery?: string;
  onSearchQuery?: (query: string) => void;
  searchPlaceholder?: string;
  extra?: ReactNode;
}) {
  return (
    <div className="flex w-full items-center gap-[16px] px-[28px] pt-[64px] pb-[12px] mobile:hidden" data-no-window-drag>
      <div className="h-[72px] w-[72px] shrink-0 overflow-hidden rounded-[10px] bg-bg-elevated">
        {coverUrl ? (
          <CoverImage src={coverUrl} alt="" width={72} height={72} className="h-full w-full object-cover" />
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <h1 className="m-0 truncate text-[28px] font-[700] leading-none tracking-[-0.03em] text-text-primary">{title}</h1>
        <p className="m-0 mt-[6px] truncate text-[13px] text-text-secondary">
          {subtitle}
          {subtitle && meta ? <span className="text-text-tertiary"> · </span> : null}
          {meta}
        </p>
        <div className="mt-[10px] flex flex-wrap items-center gap-[8px]">
          <Button
            variant="primary"
            onClick={onPlay}
            className="!h-[32px] !rounded-full !px-[14px] !text-[13px] !font-[600]"
          >
            <PlayFill size={14} />
            <span>{playLabel}</span>
          </Button>
          <button
            type="button"
            aria-label="Shuffle"
            onClick={onShuffle}
            className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-full border-0 bg-transparent text-text-secondary hover:text-text-primary cursor-pointer"
          >
            <LuShuffle size={16} />
          </button>
          <div className="ml-auto flex min-w-[220px] items-center gap-[8px]">
            {onSearchQuery && (
              <label className="flex h-[32px] min-w-0 flex-1 items-center gap-[6px] rounded-full border border-border-primary/60 px-[10px] text-text-tertiary">
                <Search2Line size={14} />
                <input
                  value={searchQuery ?? ""}
                  onChange={(event) => onSearchQuery(event.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] text-text-primary outline-none placeholder:text-text-tertiary"
                />
              </label>
            )}
            <button
              type="button"
              onClick={onAddToQueue}
              className="inline-flex h-[32px] items-center rounded-full border border-border-primary/60 bg-transparent px-[12px] text-[13px] text-text-primary cursor-pointer"
            >
              + {queueLabel}
            </button>
            {extra}
          </div>
        </div>
      </div>
    </div>
  );
}
