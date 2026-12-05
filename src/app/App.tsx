import { HashRouter } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { ToastProvider, AppleEmojiProvider, RootErrorBoundary, GlobalTooltip, WindowAnimationContainer } from "@/shared/ui";
import { useWindowDrag } from "@/shared/hooks";
import { useAppIconSync } from "@/features/player";
import { I18nProvider } from "@/languages";
import { AuthLock } from "@/features/auth";
import { CoverSwRegistrar } from "@/features/covers";
import { useThemeCustomizationSync } from "@/features/settings";
import { useTouchBarSync } from "@/features/touchbar";
import { useDiscordSync } from "@/features/discord";
import { useGlobalLikeShortcut } from "@/features/shortcuts/hooks/useGlobalLikeShortcut";
import { AppRoutes } from "./routes";
import DeeplinkHandler from "./DeeplinkHandler";
import EnvironmentWarning from "./EnvironmentWarning";
import { ConnectivityWall } from "@/features/connectivity";
import { VideoStage } from "@/features/video";
import { isElectron, isMobileLayout } from "@/shared/platform";
import "./globals.css";
import "./soniq-liquid.css";

function AppIconSync() {
  useAppIconSync();
  return null;
}

function ThemeSync() {
  useThemeCustomizationSync();
  return null;
}

function TouchBarSync() {
  useTouchBarSync();
  return null;
}

function DiscordSync() {
  useDiscordSync();
  return null;
}

function GlobalLikeSync() {
  useGlobalLikeShortcut();
  return null;
}

function WindowDragSync() {
  useWindowDrag();
  return null;
}

// Window, Touch Bar, overlay and Discord sync only exist in the Electron shell.
function DesktopShellSync() {
  return (
    <>
      <WindowDragSync />
      <AppIconSync />
      <TouchBarSync />
      <DiscordSync />
      <GlobalLikeSync />
    </>
  );
}

export default function App() {
  return (
    <HashRouter>
      <CoverSwRegistrar />
      <ThemeProvider
        attribute="data-theme"
        defaultTheme="system"
        enableSystem={true}
        disableTransitionOnChange
      >
        {!isMobileLayout() && <GlobalTooltip />}
        <ThemeSync />
        {isElectron() && <DesktopShellSync />}
        <AppleEmojiProvider>
          <I18nProvider>
            <ToastProvider>
              <RootErrorBoundary>
                <WindowAnimationContainer>
                  <DeeplinkHandler />
                  <EnvironmentWarning />
                  <ConnectivityWall />
                  <AuthLock>
                    <AppRoutes />
                  </AuthLock>
                  {/* Outside the shells: the desktop one routes children through
                      a keyed page transition, and the phone one renders its own
                      routes and drops them. */}
                  <VideoStage />
                </WindowAnimationContainer>
              </RootErrorBoundary>
            </ToastProvider>
          </I18nProvider>
        </AppleEmojiProvider>
      </ThemeProvider>
    </HashRouter>
  );
}
