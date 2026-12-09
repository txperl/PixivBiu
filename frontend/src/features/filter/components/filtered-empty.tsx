import EmptyState from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { useMessages } from "@/i18n";
import { FilterIcon } from "@/lib/icons";
import { useGeneralFilters } from "../hooks";
import { isGeneralFiltersDefault } from "../types";

type FilteredEmptyProps = {
    totalBefore: number;
};

function FilteredEmpty({ totalBefore }: FilteredEmptyProps) {
    const m = useMessages();
    const { filters, resetFilters } = useGeneralFilters();
    const filtersActive = !isGeneralFiltersDefault(filters);
    return (
        <EmptyState
            icon={FilterIcon}
            title={m.filter_empty_all_removed({ count: totalBefore })}
            action={
                filtersActive && (
                    <Button variant="outline" size="sm" onClick={resetFilters}>
                        {m.filter_empty_clear()}
                    </Button>
                )
            }
        />
    );
}

export default FilteredEmpty;
