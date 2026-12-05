import { useState, useSyncExternalStore } from "react";
import { YoutubeFill } from "@mingcute/react";
import { useTranslation } from "@/languages";
import AppImage from "@/features/covers/ui/AppImage";
import {
  cancelYoutubeSignIn,
  getYoutubeSignInState,
  isSignedInToYoutube,
  signInToYoutube,
  signOutOfYoutube,
  subscribeToYoutubeAuth,
  subscribeToYoutubeSignIn,
} from "@/shared/media/innertube/youtubeAuth";
import {
  getYoutubeMirrorState,
  subscribeToYoutubeMirror,
} from "@/shared/media/innertube/youtubeMirror";
import {
  getYoutubeAccountProfile,
  subscribeToYoutubeAccount,
} from "@/shared/media/innertube/youtubeAccount";
import { AccountCard, accountActionClass } from "../AccountCard";

export default function YoutubeAccountSection() {
  const { t } = useTranslation();
  const signedIn = useSyncExternalStore(subscribeToYoutubeAuth, isSignedInToYoutube, isSignedInToYoutube);
  const signIn = useSyncExternalStore(subscribeToYoutubeSignIn, getYoutubeSignInState, getYoutubeSignInState);
  const account = useSyncExternalStore(subscribeToYoutubeAccount, getYoutubeAccountProfile, getYoutubeAccountProfile);
  const mirror = useSyncExternalStore(subscribeToYoutubeMirror, getYoutubeMirrorState, getYoutubeMirrorState);
  const [busy, setBusy] = useState(false);

  const title = signedIn
    ? (account?.name || t("youtube.signed_in"))
    : t("youtube.signed_out_title");
  const subtitle = signedIn
    ? (account?.email || account?.handle || mirrorLine(mirror, t))
    : signIn.running
      ? t("youtube.signing_in")
      : t("youtube.signed_out_description");

  return (
    <section className="flex flex-col gap-[8px]">
      <h3 className="m-0 px-[2px] text-[12px] font-[600] uppercase tracking-[0.04em] text-text-tertiary">
        YouTube Music
      </h3>
      <AccountCard
        media={account?.photoUrl ? <AppImage src={account.photoUrl} alt="" fill className="object-cover" /> : undefined}
        placeholder={<YoutubeFill size={18} />}
        title={title}
        subtitle={subtitle}
        loading={signedIn && !account && mirror.phase === "uploading"}
        action={
          signedIn ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void signOutOfYoutube().finally(() => setBusy(false));
              }}
              className={`${accountActionClass} bg-white/10 text-text-primary hover:bg-white/15`}
            >
              {t("youtube.sign_out")}
            </button>
          ) : (
            <button
              type="button"
              disabled={signIn.running}
              onClick={() => {
                if (signIn.running) cancelYoutubeSignIn();
                else void signInToYoutube({ onPrompt() {} }).catch(() => undefined);
              }}
              className={`${accountActionClass} bg-text-primary text-bg-primary hover:opacity-90`}
            >
              {signIn.running ? t("youtube.cancel") : t("youtube.sign_in")}
            </button>
          )
        }
      />
      {signedIn && account && mirror.phase !== "idle" && (
        <p className="m-0 px-[2px] text-[12px] text-text-tertiary">{mirrorLine(mirror, t)}</p>
      )}
      {signIn.failure && !signedIn && (
        <p role="alert" className="m-0 px-[2px] text-[12px] text-red-400">
          {t(`youtube.errors.${signIn.failure}`)}
        </p>
      )}
    </section>
  );
}

function mirrorLine(
  mirror: { phase: string; done: number; total: number },
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  if (mirror.phase === "uploading" && mirror.total > 0) {
    return t("youtube.mirror_progress", { done: mirror.done, total: mirror.total });
  }
  if (mirror.phase === "uploading") return t("youtube.mirror_uploading");
  if (mirror.phase === "done" || mirror.phase === "error") return t(`youtube.mirror_${mirror.phase}`);
  return "";
}
