import type { IconSvgElement } from "@hugeicons/react";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ComponentProps } from "react";
import { CONTROL_REST, CONTROL_SELECTED } from "@/components/ui/control-styles";
import { cn } from "@/lib/utils";

type ChipProps = Omit<ComponentProps<"button">, "type"> & {
    // Omit for a chip that acts (adds) rather than toggles.
    pressed?: boolean;
    // md: 34px, a filter panel row (as tall as its segmented and fields). sm:
    // 26px, for a dense cloud (the bookmark editor).
    size?: "md" | "sm";
    // Leads the label only while pressed (the bookmark editor's tag mark).
    icon?: IconSvgElement;
};

// One toggle out of a set that allows several: a recessed pill that fills with
// the primary colour when on, as a segmented choice does (control-styles.ts).
// Pressing gives a little; letting go springs back.
function Chip({ pressed, size = "md", icon, className, children, ...props }: ChipProps) {
    return (
        <button
            type="button"
            aria-pressed={pressed}
            className={cn(
                "inline-flex max-w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-xs outline-none transition-[background-color,color,box-shadow,scale] duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-96 disabled:cursor-default disabled:opacity-60 motion-reduce:transition-none",
                size === "sm" ? "h-[26px] px-2.5" : "h-[34px] min-w-14 px-3",
                pressed ? CONTROL_SELECTED : cn(CONTROL_REST, "text-muted-foreground hover:text-foreground"),
                className,
            )}
            {...props}
        >
            {icon && pressed && <HugeiconsIcon icon={icon} size={13} strokeWidth={1.8} className="shrink-0" />}
            <span className="min-w-0 truncate">{children}</span>
        </button>
    );
}

export default Chip;
