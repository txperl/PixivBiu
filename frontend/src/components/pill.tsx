import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type PillProps = ComponentProps<"button"> & { active: boolean };

// One choice out of a short set: a filter, or a section in a page's own nav.
function Pill({ active, className, ...props }: PillProps) {
    return (
        <button
            type="button"
            aria-pressed={active}
            className={cn(
                // No colour transition: when the active choice follows scrolling,
                // a fade leaves two pills half-lit and reads as a flicker.
                "inline-flex h-9 cursor-pointer items-center gap-2.5 rounded-full px-3.5 font-medium text-sm",
                active ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:bg-muted",
                className,
            )}
            {...props}
        />
    );
}

export default Pill;
