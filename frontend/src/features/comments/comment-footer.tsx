import { HugeiconsIcon } from "@hugeicons/react";
import type { ReactNode, RefObject } from "react";
import { Button } from "@/components/ui/button";
import { useMessages } from "@/i18n";
import { formatCount } from "@/lib/format";
import { ChevronLeftIcon, CommentIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

const iconMotion =
    "absolute transition-[opacity,rotate,scale] duration-200 ease-standard motion-reduce:transition-none";

type Props = {
    back: boolean;
    count?: number;
    buttonRef: RefObject<HTMLButtonElement | null>;
    onToggle: () => void;
    children: ReactNode;
};

export default function CommentFooter({ back, count, buttonRef, onToggle, children }: Props) {
    const m = useMessages();
    return (
        <footer className="@container/actions col-start-1 row-start-2 flex items-end gap-2 border-hairline border-t px-(--pane-inset)">
            <Button
                ref={buttonRef}
                variant="ghost"
                size="lg"
                onClick={onToggle}
                aria-label={back ? m.common_back() : m.illust_stat_comments()}
                className={cn(
                    "relative z-10 mr-auto cursor-pointer gap-0 rounded-full bg-primary/10 text-[13px] text-primary duration-200 ease-standard hover:bg-primary/15 hover:text-primary motion-reduce:transition-none dark:hover:bg-primary/15",
                    // Escape can leave an expanded editor. Restore visibility immediately for focus.
                    back
                        ? "comment-expanded:pointer-events-none comment-expanded:invisible my-4 h-8 px-[7px] comment-expanded:opacity-0"
                        : "my-3.5 px-3 transition-[height,margin,padding,opacity,background-color,color,box-shadow]",
                )}
            >
                <span className="relative grid size-4 place-items-center" aria-hidden="true">
                    <HugeiconsIcon
                        icon={CommentIcon}
                        strokeWidth={1.8}
                        className={cn(iconMotion, back && "-rotate-45 scale-75 opacity-0")}
                    />
                    <HugeiconsIcon
                        icon={ChevronLeftIcon}
                        strokeWidth={2}
                        className={cn(
                            iconMotion,
                            "size-[18px] comment-expanded:-rotate-45 comment-expanded:scale-75",
                            !back && "rotate-45 scale-75 opacity-0",
                        )}
                    />
                </span>
                {/* Collapse the intrinsic label width so only the left edge stays fixed. */}
                <span
                    aria-hidden="true"
                    className={cn(
                        "grid transition-[grid-template-columns,opacity] duration-200 ease-standard motion-reduce:transition-none",
                        back ? "grid-cols-[0fr] opacity-0" : "grid-cols-[1fr]",
                    )}
                >
                    <span className="flex min-w-0 items-center overflow-hidden">
                        <span className="ml-1 @max-[240px]/actions:hidden @max-[308px]/actions:[&:lang(en,ja)]:hidden">
                            {m.illust_stat_comments()}
                        </span>
                        {!!count && <span className="ml-1 tabular-nums">{formatCount(count)}</span>}
                    </span>
                </span>
            </Button>
            <div
                className={cn(
                    "my-3.5 min-w-0 items-center gap-2",
                    back ? "hidden" : "fade-in-0 flex animate-in duration-200 ease-standard motion-reduce:animate-none",
                )}
            >
                {children}
            </div>
        </footer>
    );
}
