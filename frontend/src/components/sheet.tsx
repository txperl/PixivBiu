import type { IconSvgElement } from "@hugeicons/react";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ComponentProps } from "react";
import EmptyState from "@/components/empty-state";
import { cn } from "@/lib/utils";

type SheetProps = {
    children: React.ReactNode;
    className?: string;
};

function Sheet({ children, className }: SheetProps) {
    return <div className={cn("overflow-hidden rounded-2xl bg-card", className)}>{children}</div>;
}

type SheetHeadProps = {
    icon: IconSvgElement;
    title: string;
    meta?: string;
    actions?: React.ReactNode;
};

function SheetHead({ icon, title, meta, actions }: SheetHeadProps) {
    return (
        <div className="flex items-center gap-3 border-muted/40 border-b px-sheet py-3">
            <div className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} />
            </div>
            <h2 className="m-0 font-medium text-base text-foreground">{title}</h2>
            {meta && <span className="font-mono text-muted-foreground text-xs">{meta}</span>}
            <div className="flex-1" />
            <div className="flex gap-1">{actions}</div>
        </div>
    );
}

// Fixed-height body region for a Sheet panel. Owns the panel body height so
// call sites don't repeat the magic number, and gives a definite height for
// children like ScrollArea (h-full) or SheetEmpty to fill.
function SheetBody({ children }: { children: React.ReactNode }) {
    return <div className="h-[300px]">{children}</div>;
}

// Centered state for a Sheet with nothing to list: empty, or failed to load.
// Fills a definite-height parent (SheetBody).
function SheetEmpty(props: ComponentProps<typeof EmptyState>) {
    return <EmptyState {...props} className={cn("h-full", props.className)} />;
}

export { Sheet, SheetBody, SheetEmpty, SheetHead };
