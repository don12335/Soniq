import { useState, useSyncExternalStore } from "react";
import Button from "@/shared/ui/Button";
import { useTranslation } from "@/languages";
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

export default function YoutubeAccountSection() {
  const { t } = useTranslation();
  const signedIn = useSyncExternalStore(
    subscribeToYoutubeAuth,
    isSignedInToYoutube,
    isSignedInToYoutube,
  );
  // The poll lives outside this panel, so closing it to approve in the browser
  // does not cancel the sign-in. Reopening shows the same code, then signed-in.
  const signIn = useSyncExternalStore(
    subscribeToYoutubeSignIn,
    getYoutubeSignInState,
    getYoutubeSignInState,
  );

  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const prompt = signIn.prompt;
  const mirror = useSyncExternalStore(
    subscribeToYoutubeMirror,
    getYoutubeMirrorState,
    getYoutubeMirrorState,
  );

  return (
    <section className="rounded-2xl border border-border-primary/60 bg-bg-panel p-[16px] text-text-primary dark:border-transparent dark:bg-white/[0.035]">
      <h3 className="m-0 text-[16px] font-semibold">{t("youtube.title")}</h3>
      <p className="mt-2 mb-0 text-[13px] text-text-secondary">{t("youtube.description")}</p>

      {signedIn ? (
        <div className="mt-3 space-y-3 text-[13px]">
          <p className="m-0 text-text-secondary">{t("youtube.signed_in")}</p>
          {mirror.phase === "uploading" && mirror.total > 0 && (
            <p className="m-0 text-text-secondary">
              {t("youtube.mirror_progress", { done: mirror.done, total: mirror.total })}
            </p>
          )}
          {mirror.phase !== "idle" && mirror.phase !== "uploading" && (
            <p className="m-0 text-text-secondary">{t(`youtube.mirror_${mirror.phase}`)}</p>
          )}
          {mirror.phase === "uploading" && mirror.total === 0 && (
            <p className="m-0 text-text-secondary">{t("youtube.mirror_uploading")}</p>
          )}
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void signOutOfYoutube().finally(() => setBusy(false));
            }}
          >
            {t("youtube.sign_out")}
          </Button>
        </div>
      ) : prompt ? (
        <div className="mt-3 space-y-3 text-[13px]">
          <p className="m-0 text-text-secondary">
            {t("youtube.code_instructions", { url: prompt.verificationUrl })}
          </p>
          <code className="my-1 block select-all break-all text-[22px] tracking-[0.12em]">
            {prompt.userCode}
          </code>
          <p className="m-0 text-text-secondary">{t("youtube.signing_in")}</p>
          <p className="m-0 text-text-secondary">{t("youtube.can_close")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                void navigator.clipboard.writeText(prompt.userCode).then(() => setCopied(true));
              }}
            >
              {copied ? t("youtube.copied") : t("youtube.copy_code")}
            </Button>
            <Button
              variant="secondary"
              onClick={() => window.open(prompt.verificationUrl, "_blank", "noopener")}
            >
              {t("youtube.open_page")}
            </Button>
            <Button variant="secondary" onClick={cancelYoutubeSignIn}>
              {t("youtube.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <Button
            variant="primary"
            disabled={signIn.running}
            onClick={() => {
              setCopied(false);
              void signInToYoutube({ onPrompt: () => undefined }).catch(() => undefined);
            }}
          >
            {signIn.running ? t("youtube.signing_in") : t("youtube.sign_in")}
          </Button>
        </div>
      )}

      {signIn.failure && !signedIn && (
        <p role="alert" className="mt-2 text-[13px] text-red-500">
          {t("youtube.sign_in_failed")}: {t(`youtube.errors.${signIn.failure}`)}
        </p>
      )}
    </section>
  );
}
