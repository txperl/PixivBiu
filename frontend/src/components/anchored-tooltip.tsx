import { type ReactNode, type RefObject, useEffect, useState } from "react";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip";

type AnchoredTooltipProps = {
    anchorRef: RefObject<HTMLElement | null>;
    children: ReactNode;
};

/**
 * A tooltip for an existing control, mounted only while there is something to
 * say (such as an error). It positions against the control and follows its own
 * hover and focus, so the control is never wrapped in a trigger: it keeps its
 * focus and popup anchors, and repeated cards don't pay for a tooltip root each.
 * Give the control an `aria-describedby` for the same text; this is visual only.
 */
function AnchoredTooltip({ anchorRef, children }: AnchoredTooltipProps) {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        const anchor = anchorRef.current;
        if (!anchor) return;
        setOpen(anchor.matches(":hover, :focus-visible"));
        const show = () => setOpen(true);
        const hide = () => setOpen(false);
        anchor.addEventListener("pointerenter", show);
        anchor.addEventListener("pointerleave", hide);
        anchor.addEventListener("focus", show);
        anchor.addEventListener("blur", hide);
        return () => {
            anchor.removeEventListener("pointerenter", show);
            anchor.removeEventListener("pointerleave", hide);
            anchor.removeEventListener("focus", show);
            anchor.removeEventListener("blur", hide);
        };
    }, [anchorRef]);
    return (
        <Tooltip
            open={open}
            onOpenChange={(next) => {
                if (!next) setOpen(false);
            }}
        >
            <TooltipContent anchor={anchorRef}>{children}</TooltipContent>
        </Tooltip>
    );
}

export default AnchoredTooltip;
