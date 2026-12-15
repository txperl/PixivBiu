import type { ReactNode } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { GeneralFiltersSection, useGeneralFilters } from "@/features/filter";
import { countActiveGeneralFilters } from "@/features/filter/types";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";
import { useFilterPanelData } from "../items/filter";

// A titled group of filters. Its 28px header row lines up with the activity bar's
// button; Reset holds its place while there is nothing to reset, so the title
// never shifts as filters change.
function Section({
    title,
    canReset,
    onReset,
    children,
}: {
    title: string;
    canReset: boolean;
    onReset: () => void;
    children: ReactNode;
}) {
    const m = useMessages();
    return (
        <section aria-label={title} className="flex flex-col gap-5">
            <div className="flex h-7 items-center justify-between gap-2">
                <h2 className="font-medium text-[14.5px] text-foreground">{title}</h2>
                <button
                    type="button"
                    onClick={onReset}
                    disabled={!canReset}
                    aria-hidden={!canReset || undefined}
                    tabIndex={canReset ? undefined : -1}
                    aria-label={m.filter_panel_reset_aria({ title })}
                    className={cn(
                        "cursor-pointer text-primary text-xs transition-opacity duration-150 hover:opacity-80",
                        !canReset && "pointer-events-none opacity-0",
                    )}
                >
                    {m.filter_panel_reset()}
                </button>
            </div>
            {children}
        </section>
    );
}

function Unsupported() {
    const m = useMessages();
    return (
        <div className="flex h-full flex-col items-center justify-center gap-1.5 px-6 text-center">
            <div className="font-medium text-foreground text-sm">{m.filter_panel_unsupported_title()}</div>
            <div className="text-muted-foreground text-xs leading-relaxed">{m.filter_panel_unsupported_hint()}</div>
        </div>
    );
}

function FilterPanel() {
    const m = useMessages();
    const data = useFilterPanelData();
    const { filters, resetFilters } = useGeneralFilters();

    if (!data) return <Unsupported />;

    return (
        <ScrollArea className="h-full" fade>
            <div className="flex flex-col gap-6 px-4 pt-3 pb-6">
                {data.specialFilters && (
                    <Section
                        title={m.filter_section_special()}
                        canReset={data.specialFiltersActiveCount > 0 && data.onResetSpecialFilters != null}
                        onReset={() => data.onResetSpecialFilters?.()}
                    >
                        {data.specialFilters}
                    </Section>
                )}
                <Section
                    title={m.filter_section_general()}
                    canReset={countActiveGeneralFilters(filters) > 0}
                    onReset={resetFilters}
                >
                    <GeneralFiltersSection />
                </Section>
            </div>
        </ScrollArea>
    );
}

export default FilterPanel;
