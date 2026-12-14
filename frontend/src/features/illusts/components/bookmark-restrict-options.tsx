import { HugeiconsIcon } from "@hugeicons/react";
import type { Restrict } from "@/features/illusts/api";
import { useMessages } from "@/i18n";
import { HeartIcon, MagnetIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

// A row of the bookmark chooser: 28px, as wide as its words. The current choice
// fills with secondary, as everywhere a choice is shown.
export const BOOKMARK_MENU_ITEM =
    "flex h-7 cursor-pointer items-center gap-1.5 rounded-md pr-2.5 pl-2 text-xs outline-none transition-colors duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-ring/50";

const RESTRICT_ICONS: Record<Restrict, typeof MagnetIcon> = {
    private: MagnetIcon,
    public: HeartIcon,
};

// Card hover shortcuts. The nested tag editor owns the complete status control.
// Keep these labels visible while fetching the current visibility.
export function BookmarkRestrictOptions({
    currentRestrict,
    restrictLoading,
    pending,
    onPick,
}: {
    currentRestrict: Restrict | null;
    restrictLoading: boolean;
    pending: boolean;
    onPick: (restrict: Restrict) => void;
}) {
    const m = useMessages();
    const options = [
        { value: "private", icon: RESTRICT_ICONS.private, label: m.search_bookmark_private() },
        { value: "public", icon: RESTRICT_ICONS.public, label: m.search_bookmark_public() },
    ] as const satisfies ReadonlyArray<{ value: Restrict; icon: unknown; label: string }>;
    return (
        <div className="flex flex-col gap-0.5" aria-busy={restrictLoading}>
            {restrictLoading && (
                <span role="status" className="sr-only">
                    {m.bookmark_loading()}
                </span>
            )}
            {options.map(({ value, icon, label }) => (
                <button
                    key={value}
                    type="button"
                    aria-pressed={currentRestrict === value}
                    onClick={() => onPick(value)}
                    disabled={pending || (restrictLoading && currentRestrict === null)}
                    className={cn(
                        BOOKMARK_MENU_ITEM,
                        "disabled:cursor-wait disabled:opacity-60",
                        currentRestrict === value
                            ? "bg-secondary font-medium text-secondary-foreground"
                            : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                    )}
                >
                    <HugeiconsIcon
                        icon={icon}
                        size={13}
                        strokeWidth={1.8}
                        className={cn("shrink-0", currentRestrict === value && "text-rose-500")}
                        fill={currentRestrict === value ? "currentColor" : "none"}
                    />
                    {label}
                </button>
            ))}
        </div>
    );
}
