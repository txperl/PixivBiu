import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Alert02Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type ReactNode, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import {
    type DatePreset,
    type FieldSpec,
    layoutPresetsForField,
    menuForField,
    type NamingLayoutPreset,
    useFieldText,
    useNamingFieldLabel,
    useNamingLayoutLabel,
    useNamingWarningText,
    useTemplatePreview,
} from "@/features/settings";
import { useMessages } from "@/i18n";
import { ChevronDownIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

// A flat "insert" chip for a date field. Because a date has several format
// presets, it carries a chevron and opens a small picker on click rather than
// inserting a token directly.
function DatePresetChip({
    label,
    presets,
    onInsert,
}: {
    label: string;
    presets: readonly DatePreset[];
    onInsert: (snippet: string) => void;
}) {
    const [open, setOpen] = useState(false);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={
                    <Button type="button" variant="outline" size="xs">
                        {label}
                        <HugeiconsIcon icon={ChevronDownIcon} className="text-muted-foreground" />
                    </Button>
                }
            />
            <PopoverContent align="start" sideOffset={6} className="w-auto min-w-40 p-1">
                <div className="flex flex-col">
                    {presets.map((preset) => (
                        <Button
                            key={preset.label}
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="justify-start font-mono"
                            onClick={() => {
                                onInsert(preset.insert);
                                setOpen(false);
                            }}
                        >
                            {preset.label}
                        </Button>
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    );
}

// Compact segmented control over whole-template layouts. The pressed item is
// derived from the draft, so a hand-edited template presses none (custom);
// re-clicking the pressed item is a no-op rather than an un-press.
function LayoutToggle({
    presets,
    draft,
    onSelect,
}: {
    presets: readonly NamingLayoutPreset[];
    draft: string;
    onSelect: (template: string) => void;
}) {
    const m = useMessages();
    const labelOf = useNamingLayoutLabel();
    const active = presets.find((p) => p.template === draft)?.id;
    return (
        <ToggleGroup
            value={active ? [active] : []}
            aria-label={m.settings_template_layout()}
            className="inline-flex gap-0.5 rounded-md bg-muted p-0.5"
            onValueChange={(next, details) => {
                const preset = presets.find((p) => p.id === next[0]);
                if (!preset) {
                    details.cancel();
                    return;
                }
                onSelect(preset.template);
            }}
        >
            {presets.map((preset) => (
                <Toggle
                    key={preset.id}
                    value={preset.id}
                    title={preset.template}
                    className={cn(
                        buttonVariants({ variant: "ghost", size: "xs" }),
                        "h-5 rounded-sm px-2 font-normal text-muted-foreground aria-pressed:bg-popover aria-pressed:text-foreground aria-pressed:shadow-xs",
                    )}
                >
                    {labelOf(preset.id)}
                </Toggle>
            ))}
        </ToggleGroup>
    );
}

// One dialog section: a label row (with an optional trailing control) above
// its content, 8px apart. Sections sit 20px apart (DialogContent gap-5), so
// every block in the dialog follows the same two-step rhythm.
function Section({
    label,
    htmlFor,
    action,
    children,
}: {
    label: string;
    htmlFor?: string;
    action?: ReactNode;
    children: ReactNode;
}) {
    const Label = htmlFor ? "label" : "h3";
    return (
        <section className="flex flex-col gap-2">
            <div className="flex min-h-6 items-center justify-between gap-3">
                <Label htmlFor={htmlFor} className="font-medium text-muted-foreground text-xs">
                    {label}
                </Label>
                {action}
            </div>
            {children}
        </section>
    );
}

interface TemplateEditDialogProps {
    field: FieldSpec;
    id: string;
    value: string;
    invalid: boolean;
    disabled: boolean;
    describedBy?: string;
    onChange: (value: string) => void;
}

// The dialog launched from a template field's "Edit" button. Holds a draft of
// the template; the palette only ever inserts COMPLETE {{...}} tokens, and a
// live preview renders the full example path. "Done" writes the draft back to
// the form (page-level Save still commits); "Cancel"/close discards it.
export function TemplateEditDialog({
    field,
    id,
    value,
    invalid,
    disabled,
    describedBy,
    onChange,
}: TemplateEditDialogProps) {
    const m = useMessages();
    const fieldText = useFieldText();
    const labelOf = useNamingFieldLabel();
    const warningText = useNamingWarningText();
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState(value);
    const ref = useRef<HTMLTextAreaElement>(null);
    const editorId = `${id}-editor`;
    const hintId = `${editorId}-hint`;
    const preview = useTemplatePreview(field.key, draft, open);
    const fieldDefault = field.default != null ? String(field.default) : "";
    // Only the tokens/layouts valid for THIS field; see naming-tokens.ts.
    const menu = menuForField(field.key);
    const layouts = layoutPresetsForField(field.key, fieldDefault);

    // Re-seed the draft from the committed value on every open, so a cancelled
    // edit doesn't linger. Done in the event (not an effect) so the first open
    // render already shows the right text.
    const handleOpenChange = (next: boolean) => {
        if (next) setDraft(value);
        setOpen(next);
    };

    // The dialog's initial focus: the editor, caret at the end. An un-placed
    // caret reports 0, so the first insert would prepend instead of append.
    const focusEditor = () => {
        const ta = ref.current;
        ta?.setSelectionRange(ta.value.length, ta.value.length);
        return ta;
    };

    // Splice a complete token in at the caret (replacing any selection), then
    // restore the caret just after it once React re-renders the controlled value.
    const insert = (snippet: string) => {
        const ta = ref.current;
        if (!ta) {
            setDraft((d) => d + snippet);
            return;
        }
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        setDraft((d) => d.slice(0, start) + snippet + d.slice(end));
        const caret = start + snippet.length;
        requestAnimationFrame(() => {
            ta.focus();
            ta.setSelectionRange(caret, caret);
        });
    };

    const commit = () => {
        onChange(draft);
        setOpen(false);
    };

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogTrigger
                render={
                    <Button
                        id={id}
                        type="button"
                        variant="outline"
                        disabled={disabled}
                        aria-invalid={invalid || undefined}
                        aria-describedby={describedBy}
                    />
                }
            >
                <HugeiconsIcon icon={PencilEdit02Icon} />
                {m.settings_template_edit()}
            </DialogTrigger>

            <DialogContent className="gap-5 sm:max-w-xl" initialFocus={focusEditor}>
                <DialogHeader>
                    <DialogTitle>{fieldText(field)}</DialogTitle>
                    <DialogDescription className="font-mono text-xs">{field.key}</DialogDescription>
                </DialogHeader>

                <Section
                    label={m.settings_template_editor()}
                    htmlFor={editorId}
                    action={layouts.length > 0 && <LayoutToggle presets={layouts} draft={draft} onSelect={setDraft} />}
                >
                    {/* Metrics (px-3 py-2, 20px lines) match the preview panel. */}
                    <Textarea
                        ref={ref}
                        id={editorId}
                        value={draft}
                        rows={1}
                        spellCheck={false}
                        aria-invalid={preview.error ? true : undefined}
                        aria-describedby={hintId}
                        placeholder={fieldDefault || undefined}
                        className="min-h-0 resize-none px-3 py-2 font-mono text-xs leading-5 md:text-xs"
                        onChange={(e) => setDraft(e.target.value)}
                    />
                    <p id={hintId} className="text-muted-foreground text-xs">
                        {m.settings_template_hint()}
                    </p>
                </Section>

                <Section label={m.settings_template_insert_field()}>
                    <div className="flex flex-wrap gap-1.5">
                        {menu.map((item) =>
                            item.presets ? (
                                <DatePresetChip
                                    key={item.id}
                                    label={labelOf(item.id)}
                                    presets={item.presets}
                                    onInsert={insert}
                                />
                            ) : (
                                <Button
                                    key={item.id}
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    title={item.insert}
                                    onClick={() => item.insert && insert(item.insert)}
                                >
                                    {labelOf(item.id)}
                                </Button>
                            ),
                        )}
                    </div>
                </Section>

                {/* Read-only result, deliberately not input-shaped. The part this
                    template produces is emphasized over the inherited output
                    directory, so a folder-creating "/" is visible at a glance. */}
                <Section label={m.settings_template_preview()}>
                    <code
                        aria-live="polite"
                        className="block min-h-9 break-all rounded-lg bg-muted px-3 py-2 font-mono text-xs leading-5"
                    >
                        {preview.error ? (
                            <span className="text-destructive">{preview.error}</span>
                        ) : (
                            <>
                                <span className="text-muted-foreground/70">{preview.prefix}</span>
                                <span className="text-foreground">{preview.own}</span>
                            </>
                        )}
                    </code>
                    {preview.warnings.map((code) => (
                        <p
                            key={code}
                            role="status"
                            className="flex items-start gap-1.5 text-amber-700 text-xs leading-5 dark:text-amber-400"
                        >
                            <HugeiconsIcon icon={Alert02Icon} className="mt-0.75 size-3.5 shrink-0" />
                            {warningText(code)}
                        </p>
                    ))}
                </Section>

                <DialogFooter>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="sm:mr-auto"
                        onClick={() => setDraft(fieldDefault)}
                    >
                        {m.settings_template_reset_default()}
                    </Button>
                    <DialogClose render={<Button type="button" variant="outline" size="sm" />}>
                        {m.common_cancel()}
                    </DialogClose>
                    <Button type="button" size="sm" onClick={commit}>
                        {m.settings_template_done()}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
