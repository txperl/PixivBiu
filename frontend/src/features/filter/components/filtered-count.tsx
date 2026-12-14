import SwapText from "@/components/swap-text";
import { FILTER_ID } from "@/features/activity-bar/items/filter";
import { useActivityBar } from "@/features/activity-bar/use-activity-bar";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";
import { useGeneralFilters } from "../hooks";
import { isGeneralFiltersDefault } from "../types";

// "Filtered · showing N works" at the end of a list's header while page filters
// are set. The number rises in when it changes; pressing it opens the filter
// panel. With nothing left, the list's FilteredEmpty says so instead.
function FilteredCount({ count, className }: { count: number | undefined; className?: string }) {
    const m = useMessages();
    const { filters } = useGeneralFilters();
    const { activeItemId, isOpen, toggle } = useActivityBar();
    if (!count || isGeneralFiltersDefault(filters)) return null;

    const text = m.filter_filtered_count({ count });
    const at = text.indexOf(String(count));
    const panelOpen = isOpen && activeItemId === FILTER_ID;

    return (
        <button
            type="button"
            aria-expanded={panelOpen}
            onClick={() => {
                if (!panelOpen) toggle(FILTER_ID);
            }}
            className={cn(
                "shrink-0 cursor-pointer whitespace-nowrap rounded-full px-1 text-[12.5px] text-outline outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                className,
            )}
        >
            {at < 0 ? (
                text
            ) : (
                <>
                    {text.slice(0, at)}
                    <SwapText value={count} kind="number" />
                    {text.slice(at + String(count).length)}
                </>
            )}
        </button>
    );
}

export default FilteredCount;
