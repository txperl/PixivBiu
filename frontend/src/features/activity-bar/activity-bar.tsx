import { HugeiconsIcon } from "@hugeicons/react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useGeneralFilters } from "@/features/filter";
import { isGeneralFiltersDefault } from "@/features/filter/types";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";
import { type ActivityItemDef, ITEM_DEFS } from "./items";
import { FILTER_ID, useFilterPanelData } from "./items/filter";
import { useActivityBar } from "./use-activity-bar";

function ActivityBarButton({ def, indicator }: { def: ActivityItemDef; indicator: boolean }) {
    const m = useMessages();
    const { activeItemId, isOpen, toggle } = useActivityBar();
    const label = def.label(m);
    const active = activeItemId === def.id && isOpen;

    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <button
                        type="button"
                        onClick={() => toggle(def.id)}
                        aria-label={label}
                        aria-pressed={active}
                        className={cn(
                            "relative flex size-7 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-ring/50",
                            active
                                ? "bg-secondary text-secondary-foreground"
                                : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                        )}
                    >
                        <HugeiconsIcon icon={def.icon} size={18} strokeWidth={1.6} />
                        {indicator && (
                            <span
                                aria-hidden
                                className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-destructive ring-2 ring-sidebar"
                            />
                        )}
                    </button>
                }
            />
            <TooltipContent side="left">{label}</TooltipContent>
        </Tooltip>
    );
}

function ActivityBar() {
    const { filters } = useGeneralFilters();
    const filterData = useFilterPanelData();
    const filterDot = !isGeneralFiltersDefault(filters) || (filterData?.specialFiltersActiveCount ?? 0) > 0;

    // The first button shares the open panel's header line: a 28px row 12px from the top.
    return (
        <aside className="app-drag flex h-full w-10 shrink-0 flex-col items-center gap-1.5 border-hairline border-l bg-sidebar py-3">
            {ITEM_DEFS.map((def) => (
                <ActivityBarButton key={def.id} def={def} indicator={def.id === FILTER_ID && filterDot} />
            ))}
        </aside>
    );
}

export default ActivityBar;
