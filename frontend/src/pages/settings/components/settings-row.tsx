import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// One settings row: the name (and, where the name alone isn't enough, a
// one-line description) on the left, the control on the right, so every
// control in a card shares one trailing edge. Below the card's @lg container
// width the name stacks above the control; an `inline` control (a switch)
// stays beside it. `note` (an error or the control's own note) sits under the
// control. Backend fields (SettingsField) and local preferences share it.
export function SettingsRow({
    label,
    labelId,
    htmlFor,
    hint,
    hintId,
    inline = false,
    note,
    children,
}: {
    label: string;
    labelId: string;
    htmlFor?: string;
    hint?: string;
    hintId?: string;
    inline?: boolean;
    note?: ReactNode;
    children: ReactNode;
}) {
    return (
        <div
            className={cn(
                "flex gap-x-6 gap-y-2 py-3",
                inline ? "items-center justify-between" : "@lg:flex-row flex-col @lg:items-start @lg:justify-between",
            )}
        >
            <FieldLabel
                label={label}
                labelId={labelId}
                htmlFor={htmlFor}
                hint={hint}
                hintId={hintId}
                className={cn(!inline && "@lg:pt-1.5")}
            />
            <div
                className={cn(
                    "flex min-w-0 flex-col @lg:items-end gap-1.5",
                    inline ? "shrink-0" : "@lg:w-auto w-full @lg:shrink-0",
                )}
            >
                <div className="flex min-h-8 items-center @lg:justify-end gap-1">{children}</div>
                {note}
            </div>
        </div>
    );
}

// The left column: the name, and its description when it has one. A
// <label for> only for controls a label may act on (see LABELABLE_CONTROLS);
// the rest are named through aria-labelledby={labelId}.
export function FieldLabel({
    label,
    labelId,
    htmlFor,
    hint,
    hintId,
    className,
}: {
    label: string;
    labelId: string;
    htmlFor?: string;
    hint?: string;
    hintId?: string;
    className?: string;
}) {
    const Name = htmlFor ? "label" : "span";
    return (
        <div className={cn("flex min-w-0 flex-1 flex-col gap-0.5", className)}>
            <Name id={labelId} htmlFor={htmlFor} className="font-medium text-foreground text-sm">
                {label}
            </Name>
            {hint && (
                <p id={hintId} className="m-0 text-muted-foreground text-xs leading-relaxed">
                    {hint}
                </p>
            )}
        </div>
    );
}
