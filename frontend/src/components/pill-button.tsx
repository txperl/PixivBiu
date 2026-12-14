import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// A compact rounded action (not a choice: that is Pill, Chip or Segmented).
// outline: a hairline ring; quiet: the same, with muted text until hovered;
// filled: the secondary fill. sm is the 28px footer size, md the 32px trigger.
export const pillButtonVariants = cva(
    "inline-flex shrink-0 cursor-pointer items-center rounded-full outline-none transition-[background-color,color,scale] duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-96 disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none",
    {
        variants: {
            tone: {
                outline:
                    "inset-ring inset-ring-foreground/14 text-foreground hover:bg-foreground/5 data-popup-open:bg-foreground/5",
                quiet: "inset-ring inset-ring-foreground/14 text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                filled: "bg-secondary font-medium text-secondary-foreground hover:bg-secondary/80",
            },
            size: {
                sm: "h-7 gap-1.5 px-3 text-xs",
                md: "h-8 gap-2 px-3 font-medium text-[13px]",
            },
        },
        defaultVariants: { tone: "outline", size: "sm" },
    },
);

type PillButtonProps = ComponentProps<"button"> & VariantProps<typeof pillButtonVariants>;

function PillButton({ tone, size, className, type = "button", ...props }: PillButtonProps) {
    return <button type={type} className={cn(pillButtonVariants({ tone, size }), className)} {...props} />;
}

export default PillButton;
