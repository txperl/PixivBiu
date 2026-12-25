import { format, parse, startOfToday } from "date-fns";
import { CalendarPopoverContent, LazyCalendar, useCalendarPreload } from "@/components/lazy-calendar";
import Segmented from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import FilterRow, { filterFieldClass } from "@/features/filter/components/filter-row";
import {
    DEFAULT_SEARCH_ILLUST_SORT,
    DEFAULT_SEARCH_TARGET,
    DEFAULT_SEARCH_USER_SORT,
    SEARCH_DURATIONS,
    SEARCH_ILLUST_SORTS,
    SEARCH_SORTS,
    SEARCH_TARGETS,
    type SearchDuration,
    type SearchSort,
    type SearchTarget,
} from "@/features/search/api";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

type Messages = ReturnType<typeof useMessages>;

function targetLabel(m: Messages, target: SearchTarget): string {
    switch (target) {
        case "partial_match_for_tags":
            return m.search_target_partial_match_for_tags();
        case "exact_match_for_tags":
            return m.search_target_exact_match_for_tags();
        case "title_and_caption":
            return m.search_target_title_and_caption();
        case "keyword":
            return m.search_target_keyword();
    }
}

function sortLabel(m: Messages, sort: SearchSort): string {
    switch (sort) {
        case "popular_mix":
            return m.search_sort_popular_mix();
        case "date_desc":
            return m.search_sort_date_desc();
        case "date_asc":
            return m.search_sort_date_asc();
        case "popular_desc":
            return m.search_sort_popular_desc();
        case "bookmarks_desc":
            return m.search_sort_bookmarks_desc();
        case "views_desc":
            return m.search_sort_views_desc();
    }
}

function durationLabel(m: Messages, duration: SearchDuration): string {
    switch (duration) {
        case "within_last_day":
            return m.search_duration_within_last_day();
        case "within_last_week":
            return m.search_duration_within_last_week();
        case "within_last_month":
            return m.search_duration_within_last_month();
    }
}

const DATE_FORMAT = "yyyy-MM-dd";

function parseDate(s: string | undefined): Date | undefined {
    if (!s) return undefined;
    const d = parse(s, DATE_FORMAT, new Date());
    return Number.isNaN(d.getTime()) ? undefined : d;
}

function DatePickerField({
    label,
    value,
    onChange,
    placeholder,
    minDate,
    maxDate,
}: {
    label: string;
    value?: string;
    onChange: (next: string | undefined) => void;
    placeholder: string;
    minDate?: Date;
    maxDate?: Date;
}) {
    const m = useMessages();
    useCalendarPreload();
    const selected = parseDate(value);
    return (
        <FilterRow label={label}>
            <div className="flex items-center gap-1">
                <Popover>
                    <PopoverTrigger
                        render={
                            <button
                                type="button"
                                className={cn(
                                    filterFieldClass(value !== undefined),
                                    "flex min-w-0 flex-1 cursor-pointer items-center",
                                )}
                            >
                                <span className={value ? undefined : "text-muted-foreground"}>
                                    {value ?? placeholder}
                                </span>
                            </button>
                        }
                    />
                    <CalendarPopoverContent>
                        <LazyCalendar
                            className="min-w-64"
                            mode="single"
                            selected={selected}
                            defaultMonth={selected ?? startOfToday()}
                            onSelect={(next) => onChange(next ? format(next, DATE_FORMAT) : undefined)}
                            disabled={[
                                ...(minDate ? [{ before: minDate }] : []),
                                ...(maxDate ? [{ after: maxDate }] : []),
                            ]}
                        />
                    </CalendarPopoverContent>
                </Popover>
                {value && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={m.search_filter_date_clear()}
                        onClick={() => onChange(undefined)}
                    >
                        ×
                    </Button>
                )}
            </div>
        </FilterRow>
    );
}

function LabeledSelect<T extends string>({
    label,
    value,
    options,
    set,
    onChange,
}: {
    label: string;
    value: T;
    options: ReadonlyArray<{ value: T; label: string }>;
    // Not at its reset value: the field fills (filter-row.tsx).
    set: boolean;
    onChange: (v: T) => void;
}) {
    return (
        <FilterRow label={label}>
            <Select
                items={options}
                value={value}
                onValueChange={(v) => {
                    if (typeof v === "string") onChange(v as T);
                }}
            >
                <SelectTrigger size="sm" className={filterFieldClass(set)}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectGroup>
                        {options.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                {opt.label}
                            </SelectItem>
                        ))}
                    </SelectGroup>
                </SelectContent>
            </Select>
        </FilterRow>
    );
}

export type SearchIllustSpecialFiltersProps = {
    target: SearchTarget;
    sort: SearchSort;
    duration: SearchDuration | undefined;
    startDate: string | undefined;
    endDate: string | undefined;
    excludeAi: boolean;
    onTargetChange: (v: SearchTarget) => void;
    onSortChange: (v: SearchSort) => void;
    onDurationChange: (v: SearchDuration | undefined) => void;
    onStartDateChange: (v: string | undefined) => void;
    onEndDateChange: (v: string | undefined) => void;
    onExcludeAiChange: (v: boolean) => void;
};

export function SearchIllustSpecialFilters(props: SearchIllustSpecialFiltersProps) {
    const m = useMessages();
    const targetItems = SEARCH_TARGETS.map((t) => ({ value: t, label: targetLabel(m, t) }));
    const sortItems = SEARCH_ILLUST_SORTS.map((s) => ({ value: s, label: sortLabel(m, s) }));
    const durationItems = [
        { value: "__any__", label: m.search_duration_any() },
        ...SEARCH_DURATIONS.map((d) => ({ value: d, label: durationLabel(m, d) })),
    ] as const;
    const endMin = props.startDate ? parseDate(props.startDate) : undefined;
    const startMax = props.endDate ? parseDate(props.endDate) : undefined;

    return (
        <div className="flex flex-col gap-6">
            <LabeledSelect
                label={m.search_filter_match()}
                value={props.target}
                options={targetItems}
                set={props.target !== DEFAULT_SEARCH_TARGET}
                onChange={props.onTargetChange}
            />
            <LabeledSelect
                label={m.search_filter_sort()}
                value={props.sort}
                options={sortItems}
                set={props.sort !== DEFAULT_SEARCH_ILLUST_SORT}
                onChange={props.onSortChange}
            />
            <LabeledSelect
                label={m.search_filter_time_window()}
                value={props.duration ?? "__any__"}
                options={durationItems}
                set={props.duration !== undefined}
                onChange={(v) => props.onDurationChange(v === "__any__" ? undefined : (v as SearchDuration))}
            />
            <DatePickerField
                label={m.search_filter_start_date()}
                value={props.startDate}
                onChange={props.onStartDateChange}
                placeholder={m.search_filter_date_any()}
                maxDate={startMax}
            />
            <DatePickerField
                label={m.search_filter_end_date()}
                value={props.endDate}
                onChange={props.onEndDateChange}
                placeholder={m.search_filter_date_any()}
                minDate={endMin}
            />
            <FilterRow label={m.search_filter_ai()}>
                <Segmented
                    aria-label={m.search_filter_ai()}
                    size="sm"
                    fill
                    value={props.excludeAi ? "exclude" : "any"}
                    items={[
                        { value: "any", label: m.search_ai_include() },
                        { value: "exclude", label: m.search_ai_exclude() },
                    ]}
                    onChange={(v) => props.onExcludeAiChange(v === "exclude")}
                />
            </FilterRow>
        </div>
    );
}

export type SearchUserSpecialFiltersProps = {
    sort: SearchSort;
    duration: SearchDuration | undefined;
    onSortChange: (v: SearchSort) => void;
    onDurationChange: (v: SearchDuration | undefined) => void;
};

export function SearchUserSpecialFilters(props: SearchUserSpecialFiltersProps) {
    const m = useMessages();
    const sortItems = SEARCH_SORTS.map((s) => ({ value: s, label: sortLabel(m, s) }));
    const durationItems = [
        { value: "__any__", label: m.search_duration_any() },
        ...SEARCH_DURATIONS.map((d) => ({ value: d, label: durationLabel(m, d) })),
    ] as const;
    return (
        <div className="flex flex-col gap-6">
            <LabeledSelect
                label={m.search_filter_sort()}
                value={props.sort}
                options={sortItems}
                set={props.sort !== DEFAULT_SEARCH_USER_SORT}
                onChange={props.onSortChange}
            />
            <LabeledSelect
                label={m.search_filter_time_window()}
                value={props.duration ?? "__any__"}
                options={durationItems}
                set={props.duration !== undefined}
                onChange={(v) => props.onDurationChange(v === "__any__" ? undefined : (v as SearchDuration))}
            />
        </div>
    );
}
