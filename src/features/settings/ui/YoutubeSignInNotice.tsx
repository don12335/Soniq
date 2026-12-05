import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslation } from "@/languages";
import { isMobileLayout } from "@/shared/platform";
import { QrCode } from "@/shared/ui/QrCode";
import {
  cancelYoutubeSignIn,
  getYoutubeSignInState,
  signInToYoutube,
  subscribeToYoutubeSignIn,
} from "@/shared/media/innertube/youtubeAuth";

function activationUrl(verificationUrl: string, userCode: string): string {
  if (verificationUrl.includes("user_code=")) return verificationUrl;
  const join = verificationUrl.includes("?") ? "&" : "?";
  return `${verificationUrl}${join}user_code=${encodeURIComponent(userCode)}`;
}

function openExternal(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}

export function YoutubeSignInNotice() {
  const { t } = useTranslation();
  const signIn = useSyncExternalStore(subscribeToYoutubeSignIn, getYoutubeSignInState, getYoutubeSignInState);
  const open = signIn.running || signIn.failure !== null;
  const prompt = signIn.prompt;
  const url = prompt ? activationUrl(prompt.verificationUrl, prompt.userCode) : null;
  const mobile = isMobileLayout();

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-live="polite"
          data-no-window-drag
          initial={mobile ? { opacity: 0, y: 28 } : { opacity: 0, y: -16, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={mobile ? { opacity: 0, y: 28 } : { opacity: 0, y: -12, scale: 0.98 }}
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
          className={
            mobile
              ? "fixed inset-x-0 bottom-0 z-[9998] flex max-h-[92vh] flex-col gap-[16px] overflow-y-auto rounded-t-[24px] bg-bg-elevated p-[20px] pb-[calc(20px+env(safe-area-inset-bottom))] shadow-[0_-16px_60px_rgba(0,0,0,0.45)]"
              : "fixed left-1/2 top-[44px] z-[9998] flex w-[600px] max-w-[calc(100vw-24px)] -translate-x-1/2 items-stretch gap-[20px] overflow-hidden rounded-[26px] bg-bg-elevated/80 p-[18px] shadow-[0_24px_80px_rgba(0,0,0,0.35)] backdrop-blur-[40px]"
          }
        >
          <div className="flex min-w-0 flex-1 flex-col">
            <h2 className="m-0 text-[22px] font-[600] leading-[1.25] tracking-[-0.01em] text-text-primary">
              {t("youtube.title")}
            </h2>
            <p className="mt-[8px] mb-0 text-[14px] leading-[1.45] text-text-secondary">
              {signIn.failure ? t(`youtube.errors.${signIn.failure}`) : t("youtube.description")}
            </p>
            <div className="mt-[16px] flex flex-wrap gap-[8px]">
              <button
                type="button"
                disabled={!signIn.failure}
                onClick={signIn.failure ? () => void signInToYoutube({ onPrompt() {} }) : undefined}
                className="h-[40px] rounded-full bg-text-primary px-[18px] text-[14px] font-[500] text-bg-primary disabled:cursor-default disabled:opacity-70"
              >
                {signIn.failure ? t("youtube.sign_in") : t("youtube.signing_in")}
              </button>
              <button
                type="button"
                onClick={cancelYoutubeSignIn}
                className="h-[40px] rounded-full bg-white/10 px-[18px] text-[14px] font-[500] text-text-primary"
              >
                {t("youtube.cancel")}
              </button>
            </div>
          </div>
          <div className={mobile ? "flex flex-col items-center" : "flex w-[160px] shrink-0 flex-col items-center justify-center"}>
            <div className="flex h-[148px] w-[148px] items-center justify-center rounded-[16px] bg-white p-[10px] text-black">
              {url ? <QrCode value={url} className="h-full w-full" label={t("youtube.open_page")} /> : null}
            </div>
            <button
              type="button"
              disabled={!url}
              onClick={() => url && openExternal(url)}
              className="mt-[12px] border-0 bg-transparent p-0 text-[15px] font-[600] text-text-primary underline underline-offset-[3px] disabled:opacity-40"
            >
              {t("youtube.open_page")}
            </button>
            <button
              type="button"
              disabled={!prompt}
              onClick={() => {
                if (prompt) void navigator.clipboard.writeText(prompt.userCode);
              }}
              className="mt-[12px] flex h-[44px] w-full items-center justify-center rounded-[10px] bg-white/10 text-[18px] font-[700] tracking-[0.16em] text-text-primary disabled:opacity-40"
            >
              {prompt?.userCode ?? "····"}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
