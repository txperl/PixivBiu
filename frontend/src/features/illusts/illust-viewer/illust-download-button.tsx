import { HugeiconsIcon } from "@hugeicons/react";
import { useIllustDownload } from "@/features/illusts/use-illust-download";
import { useMessages } from "@/i18n";
import { CheckIcon, DownloadIcon, LoaderIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

// The info pane's one filled action. Shares useIllustDownload with the card
// button, so the "sent" check only appears once the job completes (never
// mid-download). The icon spins while active (the percent is in its accessible
// label); a failure tints it destructive and keeps the reason in its label.
function IllustDownloadButton({ illustId }: { illustId: number }) {
    const m = useMessages();
    const { downloading, justSent, errorTitle, percent, trigger } = useIllustDownload(illustId);

    const label =
        errorTitle ??
        (downloading
            ? `${m.downloads_btn_downloading()}${percent != null ? ` ${Math.round(percent * 100)}%` : ""}`
            : m.downloads_btn_download());
    const icon = justSent ? CheckIcon : downloading ? LoaderIcon : DownloadIcon;
    return (
        <button
            type="button"
            onClick={trigger}
            aria-label={label}
            className={cn(
                "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full @max-[310px]/actions:px-2.5 px-3 font-medium text-[13px] outline-none transition-[background-color,color,scale] duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-96",
                errorTitle
                    ? "bg-destructive/12 text-destructive hover:bg-destructive/18"
                    : "bg-primary text-primary-foreground hover:bg-primary/90",
            )}
        >
            <HugeiconsIcon icon={icon} size={16} strokeWidth={1.9} className={cn(downloading && "animate-spin")} />
            <span className="@max-[310px]/actions:hidden">{m.illust_action_download()}</span>
        </button>
    );
}

export default IllustDownloadButton;
