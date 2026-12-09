import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
    icon: IconSvgElement;
    title: ReactNode;
    // Only when it leads somewhere, e.g. what the action below will do.
    hint?: ReactNode;
    action?: ReactNode;
    className?: string;
};

// The one centered state for a list with nothing to show: empty, filtered out,
// past its end, or failed to load (see ErrorState).
function EmptyState({ icon, title, hint, action, className }: EmptyStateProps) {
    return (
        <div className={cn("flex flex-col items-center justify-center gap-3 px-8 py-16 text-center", className)}>
            <div className="flex size-12 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground/70">
                <HugeiconsIcon icon={icon} size={24} strokeWidth={1.5} />
            </div>
            <div className="space-y-1">
                <p className="m-0 font-medium text-foreground text-sm">{title}</p>
                {hint && <p className="m-0 text-muted-foreground text-xs leading-relaxed">{hint}</p>}
            </div>
            {action}
        </div>
    );
}

export default EmptyState;
