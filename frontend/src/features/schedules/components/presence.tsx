import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const DURATION_MS = 300;

type Entry<T> = { key: string; item: T; appear: boolean; leaving: boolean };

type PresenceProps<T> = {
    items: readonly T[];
    keyOf: (item: T) => string;
    children: (item: T) => ReactNode;
    // Takes over once the last item has left.
    empty?: ReactNode;
};

// A list whose comings and goings show: an item that joins the others makes an
// entrance, and one that is gone keeps its place, as it last was, until its
// exit is over. What is there from the start, or comes to an empty list, just
// is; so lists can be nested, and only the outermost change moves.
function Presence<T>({ items, keyOf, children, empty = null }: PresenceProps<T>) {
    const [previous, setPrevious] = useState(items);
    const [entries, setEntries] = useState(() => merge([], items, keyOf));
    if (items !== previous) {
        setPrevious(items);
        setEntries(merge(entries, items, keyOf));
    }
    if (entries.length === 0) return empty;
    return entries.map(({ key, item, appear, leaving }) => (
        <Reveal
            key={key}
            appear={appear}
            show={!leaving}
            onGone={() => setEntries((list) => list.filter((entry) => entry.key !== key || !entry.leaving))}
        >
            {children(item)}
        </Reveal>
    ));
}

function merge<T>(entries: Entry<T>[], items: readonly T[], keyOf: (item: T) => string): Entry<T>[] {
    const known = new Map(entries.map((entry) => [entry.key, entry]));
    const next = items.map((item) => {
        const key = keyOf(item);
        return { key, item, appear: known.get(key)?.appear ?? entries.length > 0, leaving: false };
    });
    const present = new Set(next.map((entry) => entry.key));
    entries.forEach((entry, i) => {
        if (present.has(entry.key)) return;
        // After the one it followed, or first.
        const at = i === 0 ? 0 : next.findIndex(({ key }) => key === entries[i - 1].key) + 1;
        next.splice(at, 0, { ...entry, leaving: true });
    });
    return next;
}

type RevealProps = { appear: boolean; show: boolean; onGone: () => void; children: ReactNode };

// Makes room and then shows the content; an exit runs it backwards. Not
// @starting-style: a kept-alive page would replay it whenever it is shown.
function Reveal({ appear, show, onGone, children }: RevealProps) {
    const ref = useRef<HTMLDivElement>(null);
    const [entered, setEntered] = useState(!appear);
    const gone = useEffectEvent(onGone);
    const open = entered && show;

    useEffect(() => {
        if (entered) return;
        const frame = requestAnimationFrame(() => setEntered(true));
        return () => cancelAnimationFrame(frame);
    }, [entered]);

    // Once there is room, make sure it can be seen.
    useEffect(() => {
        if (!appear) return;
        const timer = setTimeout(
            () => ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
            DURATION_MS,
        );
        return () => clearTimeout(timer);
    }, [appear]);

    useEffect(() => {
        if (show) return;
        const timer = setTimeout(gone, DURATION_MS);
        return () => clearTimeout(timer);
    }, [show]);

    return (
        <div
            ref={ref}
            inert={!show}
            className={cn(
                "grid transition-[grid-template-rows] duration-300 ease-emphasized motion-reduce:transition-none",
                open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
            )}
        >
            <div
                className={cn(
                    "min-h-0 overflow-hidden transition-opacity duration-200 motion-reduce:transition-none",
                    open ? "delay-150" : "opacity-0",
                )}
            >
                {children}
            </div>
        </div>
    );
}

export default Presence;
