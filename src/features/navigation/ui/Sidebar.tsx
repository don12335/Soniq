import { selectEffectiveBackground, selectBlockConfig } from "@/features/settings/store/customizationStore";
import { memo, useSyncExternalStore } from "react";
import AppImage from "@/features/covers/ui/AppImage";
import { Link, useLocation } from "react-router-dom";
import { User3Fill } from "@mingcute/react";
import { sidebarNavItems } from "../data/navigation";
// Soniq has a single black-and-white mark, so the old colour variants are gone
import logo from "@/assets/soniq-mark.png";
import likesCover from "@/assets/likes-cover.svg";
import historyCover from "@/assets/history-cover.svg";
import { useTranslation } from "@/languages";
import { useTheme } from "next-themes";
import { useModalStore } from "@/features/library";
import { usePlaylistsList } from "@/features/library/hooks";
import { getPinnedPlaylistIds, subscribePinnedPlaylists } from "@/features/library/store/pinnedPlaylists";
import CoverImage from "@/features/covers/ui/CoverImage";
import { useCustomizationStore, getBlockStyle } from "@/features/settings";
import { Tooltip } from "@/shared/ui";

function PlaylistRailCover({ urls }: { urls: string[] }) {
  const covers = urls.filter(Boolean).slice(0, 4);
  if (covers.length === 0) return null;
  if (covers.length === 1) {
    return (
      <CoverImage src={covers[0]} alt="" width={36} height={36} className="h-full w-full object-cover" />
    );
  }
  const sideBySide = covers.length === 2;
  return (
    <div
      className={`grid h-full w-full gap-px bg-black/40 ${
        sideBySide ? "grid-cols-2 grid-rows-1" : "grid-cols-2 grid-rows-2"
      }`}
    >
      {covers.map((url, index) => (
        <div
          key={`${url}-${index}`}
          className={`relative min-h-0 overflow-hidden ${covers.length === 3 && index === 0 ? "row-span-2" : ""}`}
        >
          <CoverImage src={url} alt="" fill className="object-cover" />
        </div>
      ))}
    </div>
  );
}


interface SidebarProps {
  searchOpen: boolean;
  onSearchToggle: () => void;
}

function Sidebar({ searchOpen, onSearchToggle }: SidebarProps) {
  const { pathname, search } = useLocation();
  const selectedPlaylist = new URLSearchParams(search).get("id");
  const { data: playlistData } = usePlaylistsList();
  const pinnedIds = useSyncExternalStore(subscribePinnedPlaylists, getPinnedPlaylistIds, getPinnedPlaylistIds);
  const pinnedPlaylists = pinnedIds.flatMap((id) => {
    const playlist = playlistData?.playlists.find((item) => item.id === id);
    return playlist ? [playlist] : [];
  });
  const { t } = useTranslation();
  const settingsOpen = useModalStore((state) => state.settingsOpen);
  const toggleSettings = useModalStore((state) => state.toggleSettings);
  const accountOpen = useModalStore((state) => state.accountOpen);
  const toggleAccount = useModalStore((state) => state.toggleAccount);

  const isRouteActive = (href: string) => {
    if (href === "/") {
      return pathname === "/" || pathname === "/home";
    }
    return pathname === href || pathname?.startsWith(`${href}/`);
  };
  const isItemActive = (id: string, href?: string) => {
    if (id === "search") {
      return searchOpen;
    }
    if (id === "settings") {
      return settingsOpen;
    }
    return href ? isRouteActive(href) : false;
  };

  const renderNavItems = () =>
    sidebarNavItems
      .filter((item) => item.id !== "settings")
      .map((item) => {
      const active = isItemActive(item.id, item.href);
      const Icon = item.Icon;
      const tooltipLabel = t(`common.sidebar.${item.id}`) || item.label;

      if (item.id === "search") {
        return (
          <Tooltip
            key={item.id}
            content={tooltipLabel}
            side="right"
            sideOffset={12}
          >
            <button
              type="button"
              aria-pressed={searchOpen}
              onClick={onSearchToggle}
              data-active={active ? "true" : undefined}
              className={`soniq-nav-item group relative inline-flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer active:scale-[0.96] transition-transform duration-100`}
            >
              <Icon
                size={26}
                className={`relative z-10 text-text-primary transition-opacity duration-150 ease-out ${
                  active ? "opacity-100" : "opacity-55 group-hover:opacity-90"
                }`}
              />
            </button>
          </Tooltip>
        );
      }

      return (
        <Tooltip
          key={item.id}
          content={tooltipLabel}
          side="right"
          sideOffset={12}
        >
          <Link
            key={item.id}
            to={item.href!}
            aria-current={active ? "page" : undefined}
            data-active={active ? "true" : undefined}
            className={`soniq-nav-item group relative inline-flex items-center justify-center cursor-pointer active:scale-[0.96] transition-transform duration-100`}
          >
            <Icon
              size={26}
              className={`relative z-10 text-text-primary transition-opacity duration-150 ease-out ${
                active ? "opacity-100" : "opacity-55 group-hover:opacity-90"
              }`}
            />
          </Link>
        </Tooltip>
      );
      });

  const renderAccountButton = () => (
    <Tooltip content={t("common.sidebar.account") || "Account"} side="right" sideOffset={12}>
      <button
        type="button"
        aria-pressed={accountOpen}
        onClick={toggleAccount}
        className="group relative inline-flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer active:scale-[0.96] transition-transform duration-100"
      >
        <User3Fill
          size={26}
          className={`relative z-10 text-text-primary transition-opacity duration-150 ease-out ${
            accountOpen ? "opacity-100" : "opacity-55 group-hover:opacity-90"
          }`}
        />
      </button>
    </Tooltip>
  );

  const renderSettingsButton = () => {
    const settingsItem = sidebarNavItems.find((item) => item.id === "settings");
    if (!settingsItem) return null;
    const Icon = settingsItem.Icon;
    const tooltipLabel = t("common.sidebar.settings") || settingsItem.label;
    return (
      <Tooltip
        content={tooltipLabel}
        side="right"
        sideOffset={12}
      >
        <button
          type="button"
          aria-pressed={settingsOpen}
          onClick={toggleSettings}
          className={`group relative inline-flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer active:scale-[0.96] transition-transform duration-100`}
        >
          <Icon
            size={26}
            className={`relative z-10 text-text-primary transition-opacity duration-150 ease-out ${
              settingsOpen ? "opacity-100" : "opacity-55 group-hover:opacity-90"
            }`}
          />
        </button>
      </Tooltip>
    );
  };

  const { resolvedTheme } = useTheme();
  const isDark =
    resolvedTheme
      ? resolvedTheme === "dark"
      : typeof document !== "undefined" &&
        (document.documentElement.getAttribute("data-theme") === "dark" ||
          (!document.documentElement.getAttribute("data-theme") &&
            window.matchMedia?.("(prefers-color-scheme: dark)")?.matches));
  const backgroundImage = useCustomizationStore(selectEffectiveBackground);
  const sidebarConfig = useCustomizationStore(selectBlockConfig("sidebar"));
  const hasCustomBg = Boolean(backgroundImage && isDark);
  const sidebarStyle = getBlockStyle(sidebarConfig, isDark, hasCustomBg);

  return (
    <aside className="h-full">
      <div
        className={`h-full w-[58px] rounded-l-xl rounded-r-sm ${
          hasCustomBg ? "" : "bg-bg-primary"
        } flex flex-col overflow-hidden`}
        style={sidebarStyle}
      >
        <div className="flex justify-center items-center pt-[16px] pb-[16px] shrink-0">

          <AppImage
            src={logo}
            alt="Logo"
            width={34}
            height={34}
            className={
              "w-[34px] h-[34px] " + "theme-logo invert dark:invert-0"
            }
            draggable={false}
          />
        </div>

        <nav className="relative flex shrink-0 flex-col items-center gap-[18px] pt-[8px]">
          {renderNavItems()}
        </nav>

        <div className="mt-[14px] flex min-h-0 flex-1 flex-col items-center gap-[10px] overflow-y-auto px-[6px] pb-[8px] pt-[6px]">
          <Tooltip content={t("library.liked_songs")} side="right" sideOffset={12}>
            <Link
              to="/library/playlist?id=likes"
              aria-current={pathname.startsWith("/library/playlist") && selectedPlaylist === "likes" ? "page" : undefined}
              className={`block h-[40px] w-[40px] overflow-hidden rounded-[10px] ${
                selectedPlaylist === "likes" ? "ring-2 ring-white" : ""
              }`}
            >
              <img src={likesCover} alt="" draggable={false} className="h-full w-full object-cover" />
            </Link>
          </Tooltip>
          <Tooltip content={t("library.history")} side="right" sideOffset={12}>
            <Link
              to="/history"
              aria-current={pathname === "/history" ? "page" : undefined}
              className={`block h-[40px] w-[40px] overflow-hidden rounded-[10px] ${
                pathname === "/history" ? "ring-2 ring-white" : ""
              }`}
            >
              <img src={historyCover} alt="" draggable={false} className="h-full w-full object-cover" />
            </Link>
          </Tooltip>
          {pinnedPlaylists.map((playlist) => (
            <Tooltip key={playlist.id} content={playlist.title} side="right" sideOffset={12}>
              <Link
                to={`/library/playlist?id=${encodeURIComponent(playlist.id)}`}
                aria-current={selectedPlaylist === playlist.id ? "page" : undefined}
                className={`block h-[36px] w-[36px] overflow-hidden rounded-[10px] bg-bg-elevated ${
                  selectedPlaylist === playlist.id ? "ring-2 ring-white" : ""
                }`}
              >
                <PlaylistRailCover urls={playlist.coverUrls?.length ? playlist.coverUrls : playlist.coverUrl ? [playlist.coverUrl] : []} />
              </Link>
            </Tooltip>
          ))}
        </div>

        <div className="shrink-0 flex flex-col justify-center items-center gap-[22px] pb-[16px] pt-[8px]">
          {renderAccountButton()}
          {renderSettingsButton()}
        </div>
      </div>
    </aside>
  );
}

export default memo(Sidebar);
