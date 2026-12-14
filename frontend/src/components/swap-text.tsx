import { type ReactNode, useRef } from "react";
import { cn } from "@/lib/utils";

type SwapTextProps = {
    // What the content shows; a new value replays the animation.
    value: string | number;
    // text rises in (transitions.dev text swap); number pops in.
    kind?: "text" | "number";
    className?: string;
    children?: ReactNode;
};

// A piece of text that animates when its value changes, and never on first paint:
// opening a view shows it still, and only the part that changed moves. Wrap just
// the changing word or number, not the sentence around it.
function SwapText({ value, kind = "text", className, children }: SwapTextProps) {
    const first = useRef(value);
    const changed = useRef(false);
    if (value !== first.current) changed.current = true;
    return (
        // Keyed by value, so each change remounts the span and replays its entrance.
        <span
            key={value}
            className={cn(
                "inline-block",
                kind === "number" && "tabular-nums",
                changed.current && "motion-reduce:animate-none",
                changed.current && (kind === "number" ? "animate-number-pop" : "animate-text-in"),
                className,
            )}
        >
            {children ?? value}
        </span>
    );
}

export default SwapText;
