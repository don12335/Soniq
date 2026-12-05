import { useEffect, useState, useSyncExternalStore } from "react";
import { User3Fill } from "@mingcute/react";
import Button from "@/shared/ui/Button";
import { useTranslation } from "@/languages";
import {
  acknowledgeCredential, createCloudAccount, getCloudState, getPendingCredential,
  loginCloud, logoutCloud, onCloudState, saveCloudEmail, syncCloud,
} from "@/shared/account/account";
import { AccountCard, accountActionClass } from "../AccountCard";

export default function CloudAccountSection() {
  const { t } = useTranslation();
  const cloud = useSyncExternalStore(onCloudState, getCloudState, getCloudState);
  const [credential, setCredential] = useState("");
  const [newCredential, setNewCredential] = useState(getPendingCredential);
  const [email, setEmail] = useState(() => getCloudState().session?.account.email ?? "");
  useEffect(() => { setEmail(cloud.session?.account.email ?? ""); }, [cloud.session?.account.email]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try { await action(); } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const signedIn = Boolean(cloud.session);
  const title = signedIn
    ? (cloud.session?.account.email || t("settings.account.signed_in"))
    : t("settings.account.signed_out_title");
  const subtitle = signedIn
    ? (cloud.busy ? t("settings.account.syncing") : cloud.lastSync ? t("settings.account.last_sync", { time: new Date(cloud.lastSync).toLocaleString() }) : t("settings.account.waiting"))
    : t("settings.account.guest");

  return (
    <section className="flex flex-col gap-[8px]">
      <h3 className="m-0 px-[2px] text-[12px] font-[600] uppercase tracking-[0.04em] text-text-tertiary">Soniq</h3>
      <AccountCard
        placeholder={<User3Fill size={18} />}
        title={title}
        subtitle={subtitle}
        action={
          signedIn ? (
            <button
              type="button"
              disabled={busy || Boolean(newCredential)}
              onClick={() => void run(logoutCloud)}
              className={`${accountActionClass} bg-white/10 text-text-primary hover:bg-white/15`}
            >
              {t("settings.account.logout")}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(async () => { setNewCredential(await createCloudAccount()); })}
              className={`${accountActionClass} bg-text-primary text-bg-primary hover:opacity-90`}
            >
              {t("settings.account.create")}
            </button>
          )
        }
      />
      {newCredential && (
        <div className="rounded-[14px] bg-amber-500/10 p-[12px]">
          <p className="m-0 text-[13px] text-text-primary">{t("settings.account.secret_warning")}</p>
          <code className="my-[8px] block select-all break-all text-[16px] tracking-[0.08em] text-text-primary">
            {newCredential.match(/.{1,6}/g)?.join(" ")}
          </code>
          <div className="flex gap-[8px]">
            <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(newCredential)}>{t("settings.account.copy")}</Button>
            <Button variant="secondary" onClick={() => { acknowledgeCredential(); setNewCredential(""); }}>{t("settings.account.saved")}</Button>
          </div>
        </div>
      )}
      {signedIn ? (
        <div className="flex flex-col gap-[8px]">
          {cloud.error && <p role="alert" className="m-0 text-[12px] text-red-400">{t("settings.account.sync_failed", { error: cloud.error })}</p>}
          <div className="flex flex-wrap gap-[8px]">
            <Button variant="secondary" disabled={busy || cloud.busy} onClick={() => void run(syncCloud)}>{t("settings.account.sync_now")}</Button>
          </div>
          <label className="text-[12px] text-text-tertiary">{t("settings.account.email")}</label>
          <div className="flex gap-[8px]">
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={t("settings.account.email_placeholder")}
              className="min-w-0 flex-1 rounded-full border-0 bg-white/[0.06] px-[14px] py-[8px] text-[14px] text-text-primary outline-none"
            />
            <Button variant="secondary" disabled={busy} onClick={() => void run(async () => {
              await saveCloudEmail(email.trim() || null);
              setMessage(t("settings.account.email_saved"));
            })}>{t("settings.account.save_email")}</Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-[8px]">
          <input
            value={credential}
            onChange={(event) => setCredential(event.target.value)}
            inputMode="numeric"
            autoComplete="off"
            placeholder={t("settings.account.login_placeholder")}
            className="min-w-0 flex-1 rounded-full border-0 bg-white/[0.06] px-[14px] py-[8px] text-[14px] text-text-primary outline-none"
          />
          <Button variant="secondary" disabled={busy} onClick={() => void run(async () => {
            await loginCloud(credential);
            setCredential("");
          })}>{t("settings.account.login")}</Button>
        </div>
      )}
      {message && <p role="status" className="m-0 text-[12px] text-text-secondary">{message}</p>}
    </section>
  );
}
