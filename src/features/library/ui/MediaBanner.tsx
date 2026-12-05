import { useEffect, useRef, useState, type ReactNode } from "react";
import { AddLine, BookmarkFill, BookmarkLine, CloseCircleFill, More2Line, PlayFill, Search2Line } from "@mingcute/react";
import { LuShuffle } from "react-icons/lu";
import CoverImage from "@/features/covers/ui/CoverImage";
import Button from "@/shared/ui/Button";
import DropdownMenu, { type DropdownMenuItem } from "@/shared/ui/DropdownMenu";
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
  menuItems = [],
  onSave,
  saved = false,
  saveLabel,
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
  menuItems?: DropdownMenuItem[];
  onSave?: () => void;
  saved?: boolean;
  saveLabel?: string;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const query = searchQuery ?? "";
  const shortcut = isMacPlatform() ? "⌘F" : "Ctrl F";
  const moreItems: DropdownMenuItem[] = [
    {
      id: "add-to-queue",
      label: queueLabel,
      icon: <AddLine size={15} />,
      onClick: onAddToQueue,
    },
    ...menuItems,
  ];

  useEffect(() => {
    if (!searchFocusToken || isMobileLayout()) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [searchFocusToken]);

  return (
    <div className="flex w-full flex-col gap-[14px] px-[28px] pt-[56px] pb-[16px] mobile:hidden" data-no-window-drag>
      <div className="flex min-w-0 items-center gap-[20px]">
        <div className="h-[148px] w-[148px] shrink-0 overflow-hidden rounded-[14px] bg-bg-elevated">
          {coverUrl ? (
            <CoverImage src={coverUrl} alt="" width={148} height={148} className="h-full w-full object-cover" />
          ) : null}
        </div>
        <div className="flex min-w-0 flex-1 items-start justify-between gap-[16px]">
          <div className="min-w-0">
            <h1 className="m-0 truncate text-[40px] font-[700] leading-none tracking-[-0.03em] text-text-primary">{title}</h1>
            <p className="m-0 mt-[10px] truncate text-[14px] text-text-secondary">
              {subtitle}
              {subtitle && meta ? <span className="text-text-tertiary"> · </span> : null}
              {meta}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-[8px]">
          {onSearchQuery && (
            <label className="box-border flex h-[36px] min-h-[36px] max-h-[36px] w-[260px] items-center gap-[8px] rounded-full bg-text-primary/[0.07] pl-[12px] pr-[8px] text-text-tertiary ring-1 ring-inset ring-text-primary/10 transition-[background,box-shadow] duration-150 focus-within:bg-text-primary/[0.11] focus-within:ring-text-primary/25">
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
                className="h-[20px] min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] leading-none text-text-primary outline-none placeholder:text-text-tertiary"
              />
              {searchMatchCount != null && searchTotalCount != null && (
                <span className="shrink-0 text-[12px] tabular-nums leading-none text-text-tertiary" aria-live="polite">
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
                  className="flex h-[20px] w-[20px] shrink-0 items-center justify-center border-0 bg-transparent p-0 text-text-tertiary hover:text-text-primary cursor-pointer"
                >
                  <CloseCircleFill size={16} />
                </button>
              ) : !focused ? (
                <kbd className="shrink-0 rounded-[6px] bg-text-primary/[0.08] px-[6px] py-[2px] text-[10px] font-[560] leading-none tracking-[0.02em] text-text-tertiary">
                  {shortcut}
                </kbd>
              ) : null}
            </label>
          )}
          {onSave && (
            <button
              type="button"
              aria-label={saveLabel}
              title={saveLabel}
              onClick={onSave}
              className="box-border inline-flex h-[36px] min-h-[36px] max-h-[36px] w-[36px] items-center justify-center rounded-full border-0 bg-text-primary/[0.07] text-text-secondary hover:bg-text-primary/10 hover:text-text-primary cursor-pointer"
            >
              {saved ? <BookmarkFill size={18} /> : <BookmarkLine size={18} />}
            </button>
          )}
          <DropdownMenu
            align="end"
            trigger={
              <button
                type="button"
                aria-label={t("common.more")}
                title={t("common.more")}
                className="box-border inline-flex h-[36px] min-h-[36px] max-h-[36px] w-[36px] items-center justify-center rounded-full border-0 bg-text-primary/[0.07] text-text-secondary hover:bg-text-primary/10 hover:text-text-primary cursor-pointer"
              >
                <More2Line size={18} />
              </button>
            }
            items={moreItems}
          />
          </div>
        </div>
      </div>
      <div className="flex h-[36px] items-center gap-[8px]">
        <Button
          variant="primary"
          size="sm"
          onClick={onPlay}
          className="!h-[36px] !min-h-[36px] !max-h-[36px] !rounded-full !px-[16px] !py-0 !text-[13px] !font-[600] !leading-none"
        >
          <PlayFill size={14} />
          <span>{playLabel}</span>
        </Button>
        <button
          type="button"
          aria-label="Shuffle"
          onClick={onShuffle}
          className="box-border inline-flex h-[36px] min-h-[36px] w-[36px] items-center justify-center rounded-[10px] border-0 bg-text-primary/10 text-text-primary hover:bg-text-primary/15 cursor-pointer"
        >
          <LuShuffle size={16} />
        </button>
      </div>
    </div>
  );
}
