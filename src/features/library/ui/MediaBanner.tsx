import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloseCircleFill, PlayFill, Search2Line } from "@mingcute/react";
import { LuShuffle } from "react-icons/lu";
import CoverImage from "@/features/covers/ui/CoverImage";
import Button from "@/shared/ui/Button";
import { useTranslation } from "@/languages";
import { isMacPlatform } from "@/features/shortcuts";
import { isMobileLayout } from "@/shared/platform/layout";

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
  searchFocusToken = 0,
  searchMatchCount = null,
  searchTotalCount,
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
  searchFocusToken?: number;
  searchMatchCount?: number | null;
  searchTotalCount?: number;
  extra?: ReactNode;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const query = searchQuery ?? "";
  const shortcut = isMacPlatform() ? "⌘F" : "Ctrl F";

  useEffect(() => {
    if (!searchFocusToken || isMobileLayout()) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [searchFocusToken]);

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
          <div className="ml-auto flex min-w-[280px] max-w-[460px] flex-1 items-center gap-[8px]">
            {onSearchQuery && (
              <label className="flex h-[36px] min-w-0 flex-1 items-center gap-[8px] rounded-full bg-text-primary/[0.07] pl-[12px] pr-[8px] text-text-tertiary ring-1 ring-inset ring-text-primary/10 transition-[background,box-shadow] duration-150 focus-within:bg-text-primary/[0.11] focus-within:ring-text-primary/25">
                <Search2Line size={16} className="shrink-0" />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(event) => onSearchQuery(event.target.value)}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    event.preventDefault();
                    event.stopPropagation();
                    if (query) onSearchQuery("");
                    else inputRef.current?.blur();
                  }}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  spellCheck={false}
                  autoComplete="off"
                  className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] text-text-primary outline-none placeholder:text-text-tertiary"
                />
                {searchMatchCount != null && searchTotalCount != null && (
                  <span className="shrink-0 text-[12px] tabular-nums text-text-tertiary" aria-live="polite">
                    {t("track_search.count", { count: searchMatchCount, total: searchTotalCount })}
                  </span>
                )}
                {query ? (
                  <button
                    type="button"
                    aria-label={t("track_search.clear")}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onSearchQuery("");
                      inputRef.current?.focus();
                    }}
                    className="flex shrink-0 items-center justify-center border-0 bg-transparent p-0 text-text-tertiary hover:text-text-primary cursor-pointer"
                  >
                    <CloseCircleFill size={16} />
                  </button>
                ) : !focused ? (
                  <kbd className="shrink-0 rounded-[6px] bg-text-primary/[0.08] px-[6px] py-[2px] text-[10px] font-[560] tracking-[0.02em] text-text-tertiary">
                    {shortcut}
                  </kbd>
                ) : null}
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
