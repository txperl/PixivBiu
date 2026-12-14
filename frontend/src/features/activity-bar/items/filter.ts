import type { ReactNode } from "react";
import { useMemo } from "react";
import { useActivityItem, useActivityItemData } from "../use-activity-item";

export const FILTER_ID = "filter" as const;

export type FilterPanelData = {
    specialFilters: ReactNode | null;
    specialFiltersActiveCount: number;
    onResetSpecialFilters: (() => void) | null;
};

export function useFilterPanel(args: FilterPanelData | null) {
    const specialFilters = args?.specialFilters ?? null;
    const specialFiltersActiveCount = args?.specialFiltersActiveCount ?? 0;
    const onResetSpecialFilters = args?.onResetSpecialFilters ?? null;
    const isActive = args !== null;
    const payload = useMemo<FilterPanelData | null>(
        () => (isActive ? { specialFilters, specialFiltersActiveCount, onResetSpecialFilters } : null),
        [isActive, specialFilters, specialFiltersActiveCount, onResetSpecialFilters],
    );
    useActivityItem(FILTER_ID, payload);
}

export function useFilterPanelData(): FilterPanelData | null {
    return useActivityItemData<FilterPanelData>(FILTER_ID);
}
