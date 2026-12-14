import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import SwapText from "@/components/swap-text";
import { useMessages } from "@/i18n";
import { CloseIcon, DownloadIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { type SelectionController, useSelectionContext } from "../selection-context";

const RESULT_DURATION_MS = 3_000;

// The bar's controls: 32px pills that press in a little.
const PILL =
    "inline-flex h-8 cursor-pointer items-center rounded-full outline-none transition-[background-color,color,scale] duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-inverse-primary/60 active:scale-96 disabled:pointer-events-none disabled:opacity-50";

// Quiet controls on the bar: its own text colour, dimmed, with a faint wash on hover.
const GHOST = "text-inverse-foreground/70 hover:bg-inverse-foreground/12 hover:text-inverse-foreground";

// "3 selected", with only the number moving as it changes.
function SelectionCount({ count }: { count: number }) {
    const m = useMessages();
    const text = m.downloads_selection_count({ count });
    const at = text.indexOf(String(count));
    if (at < 0) return text;
    return (
        <>
            {text.slice(0, at)}
            <SwapText value={count} kind="number" />
            {text.slice(at + String(count).length)}
        </>
    );
}

function ActiveSelectionActionBar({ controller }: { controller: SelectionController }) {
    const { store, restoreFocus } = controller;
    const m = useMessages();
    const { download } = useSelectionContext();
    const { mode, selected, visibleIds, enabled, scope, pending, result } = useSyncExternalStore(
        store.subscribe,
        store.getSnapshot,
    );
    const root = useRef<HTMLDivElement>(null);
    const returnFocusOnExit = useRef(false);
    const wasSelecting = useRef(mode);
    const visible = mode || (result !== null && Date.now() - result.finishedAt < RESULT_DURATION_MS);
    const allSelected = store.allSelected;

    useEffect(() => {
        if (mode || !result) return;
        const timer = setTimeout(
            store.dismissResult,
            Math.max(0, RESULT_DURATION_MS - (Date.now() - result.finishedAt)),
        );
        return () => clearTimeout(timer);
    }, [mode, result, store]);

    useLayoutEffect(() => {
        if (wasSelecting.current && !mode) {
            const focused = document.activeElement;
            if (returnFocusOnExit.current && (focused === document.body || root.current?.contains(focused))) {
                restoreFocus();
            }
            returnFocusOnExit.current = false;
        }
        wasSelecting.current = mode;
    }, [mode, restoreFocus]);

    useLayoutEffect(() => {
        const element = root.current;
        const main = element?.closest("main");
        if (!element || !main || !visible) return;
        const measure = () =>
            main.style.setProperty(
                "--selection-bar-space",
                `${Math.ceil(element.getBoundingClientRect().height) + 32}px`,
            );
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => {
            observer.disconnect();
            main.style.removeProperty("--selection-bar-space");
        };
    }, [visible]);

    useEffect(() => {
        if (!mode) return;
        const onEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
            const target = event.target;
            if (
                target instanceof Element &&
                target.closest(
                    "input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=true], [role=dialog], [role=menu], [role=listbox]",
                )
            )
                return;
            if (
                document.querySelector(
                    '[role="dialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]',
                )
            )
                return;
            event.preventDefault();
            store.exit();
        };
        window.addEventListener("keydown", onEscape);
        return () => window.removeEventListener("keydown", onEscape);
    }, [mode, store]);

    if (!visible) return null;
    const resultText = result
        ? [
              result.added.length > 0 ? m.downloads_selection_added({ count: result.added.length }) : null,
              result.existing.length > 0 ? m.downloads_selection_existing({ count: result.existing.length }) : null,
              result.failed.length > 0 ? m.downloads_selection_failed({ count: result.failed.length }) : null,
          ]
              .filter(Boolean)
              .join(" · ")
        : null;

    return (
        <div
            ref={root}
            className="pointer-events-none absolute right-4 bottom-4 z-20 flex max-w-[calc(100%-2rem)] flex-col items-end gap-2"
        >
            {mode && (
                <fieldset
                    data-app-controls=""
                    aria-label={m.downloads_selection_actions()}
                    onFocusCapture={() => {
                        returnFocusOnExit.current = true;
                    }}
                    onBlurCapture={(event) => {
                        // Disabling the submit control may blur to body. Preserve its return
                        // target, but relinquish focus when the user moves to another control.
                        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
                            returnFocusOnExit.current = false;
                        }
                    }}
                    // The inverse surface (dark on a light page, light on a dark one), so the
                    // bar stands clear of whatever artwork it floats over.
                    className="pointer-events-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1 rounded-full bg-inverse-surface p-1.5 pl-4 text-[13px] text-inverse-foreground shadow-lg"
                >
                    <span role="status" aria-atomic="true" className="pr-2 font-medium">
                        {pending ? (
                            m.downloads_selection_adding({ completed: pending.completed, total: pending.total })
                        ) : (
                            <SelectionCount count={selected.size} />
                        )}
                    </span>
                    <button
                        type="button"
                        onClick={store.toggleAll}
                        disabled={!enabled || pending !== null || visibleIds.length === 0}
                        title={
                            allSelected
                                ? m.downloads_selection_deselect()
                                : scope === "loaded"
                                  ? m.downloads_selection_all_loaded()
                                  : m.downloads_selection_all_page()
                        }
                        className={cn(PILL, GHOST, "px-3")}
                    >
                        <SwapText value={allSelected ? "none" : "all"}>
                            {allSelected ? m.downloads_selection_deselect() : m.downloads_selection_all()}
                        </SwapText>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            void download(store);
                        }}
                        disabled={!enabled || pending !== null || selected.size === 0}
                        className={cn(
                            PILL,
                            "gap-1.5 bg-inverse-primary px-3.5 font-medium text-inverse-surface hover:bg-inverse-primary/85",
                        )}
                    >
                        <HugeiconsIcon icon={DownloadIcon} size={15} strokeWidth={1.9} />
                        {m.downloads_selection_download()}
                    </button>
                    <button
                        type="button"
                        onClick={store.exit}
                        aria-label={m.downloads_selection_exit()}
                        className={cn(PILL, GHOST, "w-8 justify-center")}
                    >
                        <HugeiconsIcon icon={CloseIcon} size={14} strokeWidth={2} />
                    </button>
                </fieldset>
            )}
            {resultText && (
                <div
                    role="status"
                    aria-atomic="true"
                    className={cn(
                        "max-w-full rounded-full bg-inverse-surface px-4 py-2 text-center text-inverse-foreground text-xs shadow-lg",
                        result && result.failed.length > 0 && "text-inverse-primary",
                    )}
                >
                    {resultText}
                </div>
            )}
        </div>
    );
}

export function SelectionActionBar() {
    const { active } = useSelectionContext();
    return active ? <ActiveSelectionActionBar key={active.store.id} controller={active} /> : null;
}
