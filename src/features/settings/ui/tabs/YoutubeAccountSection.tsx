import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Button from "@/shared/ui/Button";
import { useTranslation } from "@/languages";
import {
  isSignedInToYoutube,
  signInToYoutube,
  signOutOfYoutube,
  subscribeToYoutubeAuth,
  YoutubeSignInError,
  type DeviceCodePrompt,
} from "@/shared/media/innertube/youtubeAuth";

export default function YoutubeAccountSection() {
  const { t } = useTranslation();
  const signedIn = useSyncExternalStore(
    subscribeToYoutubeAuth,
    isSignedInToYoutube,
    isSignedInToYoutube,
  );

  const [prompt, setPrompt] = useState<DeviceCodePrompt | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPrompt(null);
    setBusy(false);
  }, []);

  const start = useCallback(async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setMessage("");
    setCopied(false);
    try {
      await signInToYoutube({ onPrompt: setPrompt, signal: controller.signal });
      setPrompt(null);
    } catch (error) {
      if (controller.signal.aborted) return;
      setMessage(
        error instanceof YoutubeSignInError
          ? t(`youtube.errors.${error.failure}`)
          : error instanceof Error
            ? error.message
            : String(error),
      );
      setPrompt(null);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
    }
  }, [t]);

  return (
    <section className="rounded-2xl border border-border-primary/60 bg-bg-panel p-[16px] text-text-primary dark:border-transparent dark:bg-white/[0.035]">
      <h3 className="m-0 text-[16px] font-semibold">{t("youtube.title")}</h3>
      <p className="mt-2 mb-0 text-[13px] text-text-secondary">{t("youtube.description")}</p>

      {signedIn ? (
        <div className="mt-3 space-y-3 text-[13px]">
          <p className="m-0 text-text-secondary">{t("youtube.signed_in")}</p>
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
            <Button variant="secondary" onClick={cancel}>
              {t("youtube.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <Button variant="primary" disabled={busy} onClick={() => void start()}>
            {busy ? t("youtube.signing_in") : t("youtube.sign_in")}
          </Button>
        </div>
      )}

      {message && (
        <p role="alert" className="mt-2 text-[13px] text-red-500">
          {t("youtube.sign_in_failed")}: {message}
        </p>
      )}
    </section>
  );
}
