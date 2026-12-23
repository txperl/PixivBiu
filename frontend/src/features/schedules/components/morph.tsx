import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

// Follows its content's height, so a popover's steps read as one panel changing.
function Morph({ children }: { children: ReactNode }) {
    const inner = useRef<HTMLDivElement>(null);
    const [height, setHeight] = useState<number>();
    useLayoutEffect(() => {
        const el = inner.current;
        if (!el) return;
        const measure = () => setHeight(el.offsetHeight);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    return (
        <div
            className="overflow-hidden transition-[height] duration-300 ease-emphasized motion-reduce:transition-none"
            style={{ height }}
        >
            <div ref={inner}>{children}</div>
        </div>
    );
}

export default Morph;
