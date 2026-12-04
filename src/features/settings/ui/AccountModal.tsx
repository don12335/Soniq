import { CloseLine } from "@mingcute/react";
import Dialog from "@/shared/ui/Dialog";
import { useTranslation } from "@/languages";
import { useModalStore } from "@/features/library";
import CloudAccountSection from "./tabs/CloudAccountSection";
import YoutubeAccountSection from "./tabs/YoutubeAccountSection";

const font = { fontFamily: "var(--font-inter), sans-serif" } as const;

export default function AccountModal() {
  const { t } = useTranslation();
  const open = useModalStore((state) => state.accountOpen);
  const close = useModalStore((state) => state.closeAccount);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (!next ? close() : undefined)}
      maxWidth={520}
      className="p-0 max-h-[86vh] !bg-bg-elevated !border-0"
    >
      <div className="flex items-center justify-between gap-[16px] px-[22px] pt-[18px] pb-[12px] shrink-0">
        {/* Each section carries its own title, so this one stays generic. */}
        <h3 className="m-0 text-[15px] font-[600] tracking-[-0.01em] text-text-primary" style={font}>
          {t("common.sidebar.account") || "Account"}
        </h3>
        <button
          type="button"
          aria-label={t("common.close") || "Close"}
          onClick={close}
          className="w-[28px] h-[28px] shrink-0 inline-flex items-center justify-center rounded-md border-0 bg-transparent p-0 text-text-tertiary hover:bg-border-alpha-14 hover:text-text-primary transition-colors cursor-pointer"
        >
          <CloseLine size={17} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-[22px] pb-[20px] flex flex-col gap-[14px]">
        <CloudAccountSection />
        <YoutubeAccountSection />
      </div>
    </Dialog>
  );
}
