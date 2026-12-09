import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type ConfigSource, type FieldSpec, useFieldEnumLabel, useFieldHint, useFieldText } from "@/features/settings";
import { useMessages } from "@/i18n";
import { LockIcon, UndoIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { fieldId } from "../field-id";
import { ControlNote, FieldControl, LABELABLE_CONTROLS } from "./controls";

interface SettingsFieldProps {
    field: FieldSpec;
    value: string;
    error?: string;
    source: ConfigSource | undefined;
    // Whether a persisted file-layer override exists (derived from view.file,
    // not `source`, which is stale for pending restart-required keys).
    overridden: boolean;
    busy: boolean;
    onChange: (value: string) => void;
    onReset: () => void;
}

// One settings row: the label (and, where the name alone isn't enough, a
// one-line description) on the left, the control on the right, so every
// control in a card shares one trailing edge. Below the card's @lg container
// width the label stacks above the control (switches stay inline). An
// override adds a reset button before the control; an error or a control's
// own note appears under it.
export function SettingsField({
    field,
    value,
    error,
    source,
    overridden,
    busy,
    onChange,
    onReset,
}: SettingsFieldProps) {
    const m = useMessages();
    const fieldText = useFieldText();
    const fieldHint = useFieldHint();
    const label = fieldText(field);
    const hint = fieldHint(field);
    const fromEnv = source === "env";

    // An env override wins at runtime, and internal (program-only) keys change
    // only in the config file, so neither is editable here.
    if (fromEnv || field.internal) {
        return (
            <ReadOnlyRow
                field={field}
                label={label}
                hint={hint}
                value={value}
                note={fromEnv ? m.settings_read_only_env() : m.settings_read_only_file()}
                secretSet={field.sensitive && fromEnv}
            />
        );
    }

    const id = fieldId(field.key);
    const labelId = `${id}-label`;
    const hintId = `${id}-hint`;
    const errorId = `${id}-error`;
    const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;
    const inline = field.control === "switch";
    const resetLabel = m.settings_reset_field();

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
                htmlFor={LABELABLE_CONTROLS.has(field.control) ? id : undefined}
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
                <div className="flex min-h-8 items-center @lg:justify-end gap-1">
                    {overridden && (
                        <Tooltip>
                            <TooltipTrigger
                                render={
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-sm"
                                        disabled={busy}
                                        aria-label={resetLabel}
                                        className="shrink-0 text-muted-foreground hover:text-foreground"
                                        onClick={onReset}
                                    >
                                        <HugeiconsIcon icon={UndoIcon} />
                                    </Button>
                                }
                            />
                            <TooltipContent>{resetLabel}</TooltipContent>
                        </Tooltip>
                    )}
                    <FieldControl
                        field={field}
                        id={id}
                        labelId={labelId}
                        value={value}
                        invalid={!!error}
                        secretSet={field.sensitive && overridden}
                        describedBy={describedBy}
                        onChange={onChange}
                    />
                </div>
                {error && (
                    <ControlNote id={errorId} tone="error">
                        {error}
                    </ControlNote>
                )}
            </div>
        </div>
    );
}

// The left column: the field's name, and its description when it has one.
// A <label for> only for controls a label may act on (see LABELABLE_CONTROLS);
// the rest are named through aria-labelledby={labelId}.
function FieldLabel({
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
    hintId: string;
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

// A value that can't be changed here: the value as selectable text behind a
// lock. Pointing at either (or focusing it) says where the value is managed,
// after a short delay (transitions.dev tooltip: 80ms) so it reads as an answer
// to the pointer rather than a hover-intent wait.
const READ_ONLY_TOOLTIP_DELAY = 80;
function ReadOnlyRow({
    field,
    label,
    hint,
    value,
    note,
    secretSet,
}: {
    field: FieldSpec;
    label: string;
    hint?: string;
    value: string;
    note: string;
    secretSet: boolean;
}) {
    const m = useMessages();
    const labelOf = useFieldEnumLabel();
    // Words read as text; paths, addresses, numbers and durations as code.
    let display = value;
    let code = true;
    if (secretSet) {
        display = m.settings_secret_set();
        code = false;
    } else if (field.type === "boolean") {
        display = value === "true" ? m.settings_value_on() : m.settings_value_off();
        code = false;
    } else if (field.control === "select" || field.control === "segmented") {
        display = labelOf(field, value);
        code = false;
    }
    if (display === "") {
        display = "—";
        code = false;
    }

    return (
        <div className="flex items-center justify-between gap-6 py-3">
            <FieldLabel
                label={label}
                labelId={`${fieldId(field.key)}-label`}
                hint={hint}
                hintId={`${fieldId(field.key)}-hint`}
                className="py-1.5"
            />
            <Tooltip>
                <TooltipTrigger
                    delay={READ_ONLY_TOOLTIP_DELAY}
                    render={
                        <button
                            type="button"
                            className="flex min-w-0 cursor-default select-text items-center gap-2 rounded-sm text-muted-foreground text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                        />
                    }
                >
                    <HugeiconsIcon
                        icon={LockIcon}
                        size={14}
                        strokeWidth={1.75}
                        className="shrink-0 text-muted-foreground/70"
                        aria-hidden
                    />
                    <span className={cn("min-w-0 @lg:max-w-72 break-all text-right", code && "font-mono")}>
                        {display}
                    </span>
                    <span className="sr-only">{note}</span>
                </TooltipTrigger>
                <TooltipContent>{note}</TooltipContent>
            </Tooltip>
        </div>
    );
}
