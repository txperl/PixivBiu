import { HugeiconsIcon } from "@hugeicons/react";
import { type KeyboardEvent, useId, useState } from "react";
import { CONTROL_SELECTED } from "@/components/ui/control-styles";
import { Input } from "@/components/ui/input";
import { useMessages } from "@/i18n";
import { CloseIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { filterFieldClass } from "./filter-row";

type TagInputProps = {
    label: string;
    placeholder?: string;
    values: ReadonlyArray<string>;
    onChange: (next: ReadonlyArray<string>) => void;
    className?: string;
};

function TagInput({ label, placeholder, values, onChange, className }: TagInputProps) {
    const m = useMessages();
    const [draft, setDraft] = useState("");
    const inputId = useId();

    const add = (raw: string) => {
        const t = raw.trim();
        if (!t) return;
        if (values.includes(t)) {
            setDraft("");
            return;
        }
        onChange([...values, t]);
        setDraft("");
    };

    const remove = (t: string) => {
        onChange(values.filter((x) => x !== t));
    };

    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add(draft);
        } else if (e.key === "Backspace" && draft === "" && values.length > 0) {
            onChange(values.slice(0, -1));
        }
    };

    return (
        <div className={cn("flex flex-col gap-[7px]", className)}>
            <label htmlFor={inputId} className="text-muted-foreground text-xs">
                {label}
            </label>
            <Input
                id={inputId}
                value={draft}
                placeholder={placeholder}
                onChange={(e) => setDraft(e.currentTarget.value)}
                onBlur={() => add(draft)}
                onKeyDown={onKeyDown}
                className={filterFieldClass()}
            />
            {values.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {values.map((v) => (
                        <span
                            key={v}
                            className={cn(
                                "inline-flex h-[26px] max-w-full items-center gap-1 rounded-full pr-1 pl-2.5 text-xs",
                                CONTROL_SELECTED,
                            )}
                        >
                            <span className="min-w-0 truncate">{v}</span>
                            <button
                                type="button"
                                aria-label={m.filter_tag_remove({ tag: v })}
                                onClick={() => remove(v)}
                                className="inline-flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-full opacity-60 transition-opacity hover:bg-primary-foreground/15 hover:opacity-100"
                            >
                                <HugeiconsIcon icon={CloseIcon} size={10} strokeWidth={2.5} />
                            </button>
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
}

export default TagInput;
