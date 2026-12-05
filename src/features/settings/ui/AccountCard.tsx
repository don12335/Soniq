import type { ReactNode } from "react";

export function AccountCard({
  media,
  placeholder,
  title,
  subtitle,
  loading = false,
  action,
}: {
  media?: ReactNode;
  placeholder: ReactNode;
  title: string;
  subtitle?: string;
  loading?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-[12px] rounded-[14px] bg-white/[0.04] py-[10px] pl-[10px] pr-[12px]">
      <div className="relative flex size-[44px] shrink-0 items-center justify-center overflow-hidden rounded-[12px] bg-white/[0.06] text-text-tertiary">
        {media ?? (loading ? <span className="size-[18px] animate-pulse rounded-full bg-white/20" /> : placeholder)}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
        {loading ? (
          <>
            <span className="h-[12px] w-[110px] animate-pulse rounded-full bg-white/15" />
            <span className="h-[10px] w-[160px] animate-pulse rounded-full bg-white/10" />
          </>
        ) : (
          <>
            <span className="truncate text-[14px] font-[600] text-text-primary">{title}</span>
            {subtitle ? <span className="truncate text-[12px] text-text-tertiary">{subtitle}</span> : null}
          </>
        )}
      </div>
      {action}
    </div>
  );
}

export const accountActionClass =
  "h-[30px] shrink-0 rounded-full border-0 px-[14px] text-[13px] font-[500] cursor-pointer disabled:cursor-default disabled:opacity-60";
