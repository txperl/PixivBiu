import { PencilEdit02Icon, ViewIcon, ViewOffSlashIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type FocusEvent, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import Segmented from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { detectProxies } from "@/features/auth/api";
import { choiceValue, choiceValues, type FieldSpec, useFieldEnumLabel } from "@/features/settings";
import {
    IMAGE_UPSTREAM_MIRRORS,
    IMAGE_UPSTREAM_OFFICIAL,
    matchImageUpstreamPreset,
} from "@/features/settings/image-upstream";
import { useMessages } from "@/i18n";
import { MapsSearchIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { TemplateEditDialog } from "./template-edit-dialog";

// The two control widths. Every control is one or the other, so the right
// column of a settings card reads as two clean edges. Below the row's @lg
// container width the label stacks and controls take the full width.
export const COMPACT_WIDTH = "w-full @lg:w-40";
export const WIDE_WIDTH = "w-full @lg:w-72";

// A short line under a control: what just happened (a detected proxy) or what
// the current choice implies (a mirror). Never permanent help text. It hugs
// the trailing edge; wrapped lines stay left-aligned inside it.
export function ControlNote({
    id,
    role,
    children,
    tone = "muted",
}: {
    id?: string;
    role?: "alert";
    children: string;
    tone?: "muted" | "error";
}) {
    return (
        <p
            id={id}
            role={role}
            className={cn(
                "m-0 @lg:max-w-80 text-xs leading-relaxed",
                tone === "error" ? "text-destructive" : "text-muted-foreground",
            )}
        >
            {children}
        </p>
    );
}

export interface ControlProps {
    field: FieldSpec;
    id: string;
    // The row label's id. Controls that are buttons (select, segmented, template)
    // are named by aria-labelledby instead of a <label for>, so hovering or
    // clicking the label never acts on them.
    labelId: string;
    value: string;
    invalid: boolean;
    // A sensitive field already holds a value; the form never echoes it.
    secretSet: boolean;
    describedBy?: string;
    // A text edit in progress; nothing is saved until onCommit.
    onChange: (value: string) => void;
    // Save the given value, or the edit in progress. Choices commit as they're
    // picked; text commits on blur or Enter.
    onCommit: (value?: string) => void;
    // Drop the edit in progress (Esc).
    onRevert: () => void;
}

// Keys for text entry: Enter saves (Mod+Enter in a multi-line field, where
// Enter is a newline) and Esc puts the saved value back. An Enter that
// confirms an IME composition belongs to the input method.
function textKeys(onCommit: () => void, onRevert: () => void, multiline = false) {
    return (e: KeyboardEvent) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onCommit();
        } else if (e.key === "Escape") {
            onRevert();
        }
    };
}

// The kinds a <label for> may point at: text entry, where a label click
// focuses the field, and the switch, where it toggles like on every platform.
export const LABELABLE_CONTROLS: ReadonlySet<FieldSpec["control"]> = new Set([
    "text",
    "number",
    "duration",
    "password",
    "proxy",
    "textarea",
    "switch",
]);

// Backs the text, number, and duration kinds: single-line <Input>s that
// differ only in type, width, and placeholder.
function InputControl({ field, id, value, invalid, describedBy, onChange, onCommit, onRevert }: ControlProps) {
    const m = useMessages();
    const isNumber = field.control === "number";
    const isDuration = field.control === "duration";
    return (
        <Input
            id={id}
            type={isNumber ? "number" : undefined}
            inputMode={isNumber ? "numeric" : undefined}
            value={value}
            min={isNumber ? field.minimum : undefined}
            max={isNumber ? field.maximum : undefined}
            spellCheck={isDuration ? false : undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            placeholder={
                isDuration
                    ? m.settings_placeholder_duration()
                    : field.default != null
                      ? String(field.default)
                      : undefined
            }
            className={cn(
                isNumber || isDuration ? COMPACT_WIDTH : WIDE_WIDTH,
                // Values are code; a worded placeholder ("e.g. 15s…") is not.
                (isNumber || isDuration) && value !== "" && "font-mono tabular-nums",
            )}
            onChange={(e) => onChange(e.target.value)}
            onBlur={() => onCommit()}
            onKeyDown={textKeys(onCommit, onRevert)}
        />
    );
}

function SwitchControl({ id, value, describedBy, onCommit }: ControlProps) {
    return (
        <Switch
            id={id}
            checked={value === "true"}
            aria-describedby={describedBy}
            onCheckedChange={(checked) => onCommit(checked ? "true" : "false")}
        />
    );
}

// The choices for a select or segmented field, labelled. The value as first
// rendered stays a choice even when it's off the preset list (set by hand in
// the config file), so picking another value never makes it disappear.
function useChoices(field: FieldSpec, value: string) {
    const labelOf = useFieldEnumLabel();
    const [loaded] = useState(value);
    const items = choiceValues(field, [loaded, value]).map((v) => ({ value: v, label: labelOf(field, v) }));
    return { items, selected: choiceValue(field, value) };
}

function SegmentedControl({ field, labelId, value, describedBy, onCommit }: ControlProps) {
    const { items, selected } = useChoices(field, value);
    return (
        <Segmented
            items={items}
            value={selected}
            aria-labelledby={labelId}
            aria-describedby={describedBy}
            onChange={onCommit}
            className="grid @lg:inline-grid @lg:w-auto w-full"
        />
    );
}

function SelectControl({ field, id, labelId, value, invalid, describedBy, onCommit }: ControlProps) {
    const { items, selected } = useChoices(field, value);
    return (
        <Select items={items} value={selected} onValueChange={(v) => onCommit(String(v))}>
            <SelectTrigger
                id={id}
                aria-labelledby={labelId}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                className={COMPACT_WIDTH}
            >
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectGroup>
                    {items.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                            {item.label}
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}

// An icon button that sits inside an input's trailing edge.
function InlineIconButton({
    label,
    icon,
    disabled,
    onClick,
}: {
    label: string;
    icon: typeof ViewIcon;
    disabled?: boolean;
    onClick: () => void;
}) {
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={disabled}
                        aria-label={label}
                        className="cursor-pointer text-muted-foreground hover:bg-transparent hover:text-foreground"
                        // Keep focus in the input: pressing the button isn't leaving the field.
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={onClick}
                    >
                        <HugeiconsIcon icon={icon} strokeWidth={2} />
                    </Button>
                }
            />
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}

// A masked input with its actions inside the trailing edge: the reveal toggle,
// plus any `actions` before it (the proxy's detect button). The reveal state
// is uncontrolled unless `revealed` + `onRevealedChange` are passed. Focus
// moving onto those actions isn't leaving the field, so it doesn't save.
function SecretControl({
    id,
    value,
    invalid,
    secretSet,
    describedBy,
    onChange,
    onCommit,
    onRevert,
    placeholder,
    actions,
    revealed: revealedProp,
    onRevealedChange,
}: ControlProps & {
    placeholder?: string;
    actions?: ReactNode;
    revealed?: boolean;
    onRevealedChange?: (revealed: boolean) => void;
}) {
    const m = useMessages();
    const [internalRevealed, setInternalRevealed] = useState(false);
    const revealed = revealedProp ?? internalRevealed;
    const toggle = () => {
        const next = !revealed;
        if (revealedProp === undefined) setInternalRevealed(next);
        onRevealedChange?.(next);
    };
    const onBlur = (e: FocusEvent<HTMLDivElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onCommit();
    };
    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: observes focus leaving the input and its inline actions; it handles no input itself.
        <div className={cn("relative", WIDE_WIDTH)} onBlur={onBlur}>
            <Input
                id={id}
                type={revealed ? "text" : "password"}
                value={value}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                placeholder={secretSet ? m.settings_secret_set() : placeholder}
                className={cn(value && "font-mono", actions ? "pr-16" : "pr-9")}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={textKeys(onCommit, onRevert)}
            />
            <div className="absolute inset-y-0 right-1 flex items-center">
                {actions}
                <InlineIconButton
                    label={revealed ? m.settings_secret_hide() : m.settings_secret_reveal()}
                    icon={revealed ? ViewOffSlashIcon : ViewIcon}
                    onClick={toggle}
                />
            </div>
        </div>
    );
}

function TextareaControl({ field, id, value, invalid, describedBy, onChange, onCommit, onRevert }: ControlProps) {
    return (
        <Textarea
            id={id}
            value={value}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            placeholder={field.default != null ? String(field.default) : undefined}
            className={cn("font-mono", WIDE_WIDTH)}
            onChange={(e) => onChange(e.target.value)}
            onBlur={() => onCommit()}
            onKeyDown={textKeys(onCommit, onRevert, true)}
        />
    );
}

// Template fields (output_dir / file_template / file_group_template): the
// current template is itself the button that opens the token editor. The
// dialog keeps a draft and saves it on "Done".
function TemplateControl({ field, id, labelId, value, invalid, describedBy, onCommit }: ControlProps) {
    const placeholder = field.default != null ? String(field.default) : "";
    return (
        <TemplateEditDialog
            field={field}
            value={value}
            onChange={onCommit}
            trigger={
                <Button
                    id={id}
                    type="button"
                    variant="outline"
                    title={value || placeholder}
                    aria-labelledby={labelId}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    className={cn("justify-between gap-2 px-2.5 font-mono font-normal", WIDE_WIDTH)}
                >
                    <span className={cn("truncate", !value && "text-muted-foreground")}>{value || placeholder}</span>
                    <HugeiconsIcon icon={PencilEdit02Icon} className="text-muted-foreground" />
                </Button>
            }
        />
    );
}

// Backs the "proxy" control kind (pixiv.proxy): the secret input with a
// detect button beside the reveal toggle. Detect reads the OS system-proxy
// configuration (the endpoint login onboarding uses) and saves what it finds.
function ProxyControl(props: ControlProps) {
    const m = useMessages();
    const { onCommit } = props;
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const [revealed, setRevealed] = useState(false);

    const onDetect = async () => {
        if (busy) return;
        setBusy(true);
        setNote(null);
        const { data } = await detectProxies();
        setBusy(false);
        const candidate = data?.candidates?.[0]?.url;
        if (!candidate) {
            setNote(m.settings_proxy_detect_none());
            return;
        }
        onCommit(candidate);
        setRevealed(true); // show the freshly detected address rather than dots
        setNote(m.settings_proxy_detect_found());
    };

    return (
        <div className="flex @lg:w-auto w-full flex-col @lg:items-end gap-1.5">
            <SecretControl
                {...props}
                placeholder={m.cfg_pixiv_proxy_none()}
                revealed={revealed}
                onRevealedChange={setRevealed}
                actions={
                    <InlineIconButton
                        label={busy ? m.settings_proxy_detecting() : m.settings_proxy_detect()}
                        icon={MapsSearchIcon}
                        disabled={busy}
                        onClick={onDetect}
                    />
                }
            />
            {note && <ControlNote>{note}</ControlNote>}
        </div>
    );
}

// Select sentinels: "" can't be a Select item value, and "custom" isn't a URL.
const UPSTREAM_OFFICIAL_ITEM = "official";
const UPSTREAM_CUSTOM_ITEM = "custom";

// Backs the "imageUpstream" control kind (image.upstream): a preset picker
// (official CDN, known public mirrors, custom) with a URL input below it in
// custom mode. The saved value is always a plain base URL ("" = official), so
// the backend stays preset-agnostic; a value matching no preset shows as
// custom. Any non-official choice notes what a mirror can see.
function ImageUpstreamControl({
    id,
    labelId,
    value,
    invalid,
    describedBy,
    onChange,
    onCommit,
    onRevert,
}: ControlProps) {
    const m = useMessages();
    const preset = matchImageUpstreamPreset(value);
    // Choosing "custom" opens the input even though the value still maps to
    // a preset; nothing is saved until a URL is entered.
    const [customChosen, setCustomChosen] = useState(false);
    const custom = customChosen || preset === null;
    const selected = custom
        ? UPSTREAM_CUSTOM_ITEM
        : preset === IMAGE_UPSTREAM_OFFICIAL
          ? UPSTREAM_OFFICIAL_ITEM
          : (preset as string);

    // Focus the input once the picker opens it, its text selected so typing
    // replaces a preset address instead of appending to it.
    const inputRef = useRef<HTMLInputElement>(null);
    const [focusInput, setFocusInput] = useState(false);
    useEffect(() => {
        if (!focusInput) return;
        setFocusInput(false);
        inputRef.current?.focus();
        inputRef.current?.select();
    }, [focusInput]);

    const items = [
        { value: UPSTREAM_OFFICIAL_ITEM, label: m.settings_image_upstream_official() },
        ...IMAGE_UPSTREAM_MIRRORS.map((url) => ({ value: url, label: new URL(url).host })),
        { value: UPSTREAM_CUSTOM_ITEM, label: m.settings_image_upstream_custom() },
    ];

    const onSelect = (next: string) => {
        if (next === UPSTREAM_CUSTOM_ITEM) {
            setCustomChosen(true);
            setFocusInput(true);
            return;
        }
        setCustomChosen(false);
        onCommit(next === UPSTREAM_OFFICIAL_ITEM ? IMAGE_UPSTREAM_OFFICIAL : next);
    };

    // An empty URL isn't a choice: the saved value comes back and the input
    // closes. A URL that turns out to be a preset shows as that preset.
    const leave = () => {
        if (value.trim() === "") {
            onRevert();
            setCustomChosen(false);
            return;
        }
        onCommit();
        if (matchImageUpstreamPreset(value) !== null) setCustomChosen(false);
    };
    const cancel = () => {
        onRevert();
        setCustomChosen(false);
    };

    return (
        <div className="flex @lg:w-auto w-full flex-col @lg:items-end gap-1.5">
            <Select items={items} value={selected} onValueChange={(v) => onSelect(String(v))}>
                <SelectTrigger
                    id={id}
                    aria-labelledby={labelId}
                    aria-invalid={(invalid && !custom) || undefined}
                    aria-describedby={describedBy}
                    className={COMPACT_WIDTH}
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectGroup>
                        {items.map((item) => (
                            <SelectItem key={item.value} value={item.value}>
                                {item.label}
                            </SelectItem>
                        ))}
                    </SelectGroup>
                </SelectContent>
            </Select>
            {custom && (
                <Input
                    ref={inputRef}
                    type="url"
                    inputMode="url"
                    spellCheck={false}
                    autoComplete="off"
                    value={value}
                    aria-label={m.settings_image_upstream_custom_label()}
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    placeholder="https://example.com"
                    className={cn("font-mono", WIDE_WIDTH)}
                    onChange={(e) => onChange(e.target.value)}
                    onBlur={leave}
                    onKeyDown={textKeys(leave, cancel)}
                />
            )}
            {selected !== UPSTREAM_OFFICIAL_ITEM && (
                <ControlNote>{m.settings_image_upstream_mirror_note()}</ControlNote>
            )}
        </div>
    );
}

// Dispatches to the right control for a field. The control kind was decided
// once in compileSchema, so this is a pure switch.
export function FieldControl(props: ControlProps) {
    switch (props.field.control) {
        case "switch":
            return <SwitchControl {...props} />;
        case "select":
            return <SelectControl {...props} />;
        case "segmented":
            return <SegmentedControl {...props} />;
        case "password":
            return <SecretControl {...props} />;
        case "textarea":
            return <TextareaControl {...props} />;
        case "template":
            return <TemplateControl {...props} />;
        case "proxy":
            return <ProxyControl {...props} />;
        case "imageUpstream":
            return <ImageUpstreamControl {...props} />;
        default:
            return <InputControl {...props} />;
    }
}
