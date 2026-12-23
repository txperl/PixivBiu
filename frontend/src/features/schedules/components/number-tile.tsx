import { HugeiconsIcon } from "@hugeicons/react";
import { type ComponentProps, type RefObject, useRef, useState } from "react";
import { ChevronDownIcon, ChevronUpIcon } from "@/lib/icons";

type NumberTileProps = {
    // For moving on to this one from the one before.
    ref?: RefObject<HTMLInputElement | null>;
    "aria-label": string;
    value: number;
    max: number;
    format?: (value: number) => string;
    onChange: (value: number) => void;
    // The chevrons, and arrow up and down.
    onStep: (by: 1 | -1) => void;
    // No further digit would fit.
    onFilled?: () => void;
    // Enter.
    onDone: () => void;
};

// A number large enough to read as the setting itself. Pointing at it brings
// out the chevrons that step it; clicking it puts a caret behind the digits,
// and the first digit typed starts the number over.
function NumberTile({
    ref,
    value,
    max,
    format = String,
    onChange,
    onStep,
    onFilled,
    onDone,
    ...props
}: NumberTileProps) {
    const ownRef = useRef<HTMLInputElement>(null);
    const inputRef = ref ?? ownRef;
    // What is typed so far; null shows the value.
    const [text, setText] = useState<string | null>(null);
    const places = String(max).length;

    const step = (by: 1 | -1) => {
        setText(null);
        onStep(by);
    };
    const type = (next: string) => {
        const digits = next.replace(/\D/g, "").slice(0, places);
        setText(digits);
        if (!digits) return;
        const number = Math.min(max, Number(digits));
        onChange(number);
        if (digits.length === places || number * 10 > max) onFilled?.();
    };

    return (
        // biome-ignore lint/a11y/noStaticElementInteractions: a larger target for the input inside
        <div
            // Focus by hand: the caret belongs behind the digits wherever the
            // click lands, and a chevron must not take the focus away.
            onMouseDown={(e) => {
                e.preventDefault();
                setText(null);
                inputRef.current?.focus();
            }}
            className="group/number relative inset-ring-2 inset-ring-transparent h-14 cursor-text rounded-xl bg-control transition-[background-color,box-shadow] duration-150 ease-standard focus-within:inset-ring-primary focus-within:bg-secondary focus-within:text-secondary-foreground"
        >
            <input
                {...props}
                ref={inputRef}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={text ?? format(value)}
                onFocus={(e) => e.target.setSelectionRange(places, places)}
                onChange={(e) => {
                    const typed = (e.nativeEvent as InputEvent).data;
                    type(text === null && typed ? typed : e.target.value);
                }}
                onBlur={() => setText(null)}
                onKeyDown={(e) => {
                    if (e.key === "Enter") onDone();
                    else if (e.key === "ArrowUp") step(1);
                    else if (e.key === "ArrowDown") step(-1);
                    else return;
                    e.preventDefault();
                }}
                className="size-full min-w-0 cursor-text bg-transparent text-center font-medium text-2xl tabular-nums caret-primary outline-none"
            />
            <span
                aria-hidden
                className="absolute inset-y-1 right-1 grid w-6 grid-rows-2 opacity-0 transition-opacity duration-150 group-focus-within/number:opacity-100 group-hover/number:opacity-100"
            >
                <StepButton icon={ChevronUpIcon} onClick={() => step(1)} />
                <StepButton icon={ChevronDownIcon} onClick={() => step(-1)} />
            </span>
        </div>
    );
}

type StepButtonProps = { icon: ComponentProps<typeof HugeiconsIcon>["icon"]; onClick: () => void };

function StepButton({ icon, onClick }: StepButtonProps) {
    return (
        <button
            type="button"
            tabIndex={-1}
            onClick={onClick}
            className="flex cursor-pointer items-center justify-center rounded-md opacity-60 outline-none transition-[background-color,opacity] hover:bg-foreground/10 hover:opacity-100"
        >
            <HugeiconsIcon icon={icon} size={14} strokeWidth={2} />
        </button>
    );
}

export default NumberTile;
