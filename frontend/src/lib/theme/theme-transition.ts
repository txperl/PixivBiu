import { flushSync } from "react-dom";

// Duration/easing of the circular reveal (M3 "emphasized decelerate").
const REVEAL_MS = 560;
const REVEAL_EASING = "cubic-bezier(0.05, 0.7, 0.1, 1)";

// Marks <html> while a theme reveal runs so the view-transition CSS in
// globals.css only overrides the default crossfade for this transition.
const ATTR = "data-theme-transition";

let running: ViewTransition | null = null;

// withThemeReveal applies a theme change with a circular reveal growing from
// `origin` (viewport px), via the View Transitions API. The update runs
// inside flushSync so React-rendered parts (e.g. the toggle icon) are in the
// new snapshot. Falls back to an instant change when the API is missing or
// the user prefers reduced motion; a click mid-reveal finishes the previous
// one first.
export function withThemeReveal(update: () => void, origin: { x: number; y: number }): void {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduced) {
        update();
        return;
    }
    running?.skipTransition();

    const root = document.documentElement;
    const { x, y } = origin;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

    root.setAttribute(ATTR, "");
    const transition = document.startViewTransition(() => flushSync(update));
    running = transition;

    transition.ready
        .then(() => {
            root.animate(
                { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
                { duration: REVEAL_MS, easing: REVEAL_EASING, pseudoElement: "::view-transition-new(root)" },
            );
        })
        .catch(() => {
            // Skipped or aborted: the update itself has already been applied.
        });
    transition.finished.finally(() => {
        if (running === transition) {
            running = null;
            root.removeAttribute(ATTR);
        }
    });
}
