import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutEffect, useRef } from "react";
import { CALENDAR_CELL, CALENDAR_NAV_BUTTON } from "@/components/ui/calendar-styles";
import { useLocale, useMessages } from "@/i18n";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

// The zoomed-out levels of a date popup: a year's months, then the years. They
// share the day calendar's size, caption row and cells, so switching level
// keeps the popup still.

// The day calendar's frame: 12px padding, 32px cells, caption then body.
export const CALENDAR_FRAME = "flex min-w-64 flex-col gap-4 p-3 [--cell-size:--spacing(8)]";
const BODY = "h-[239px]";

// A caption that zooms out a level, as the day calendar's month caption does.
export function CalendarZoomButton({
    label,
    children,
    onClick,
}: {
    label: string;
    children: React.ReactNode;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className="inline-flex h-7 cursor-pointer select-none items-center gap-1 rounded-full px-2.5 font-medium text-[13px] outline-none transition-colors duration-150 ease-standard hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
            {children}
            <HugeiconsIcon icon={ChevronDownIcon} size={12} strokeWidth={2} className="text-muted-foreground" />
        </button>
    );
}

type MonthGridProps = {
    year: number;
    onYearChange: (year: number) => void;
    // First days of the earliest and latest months that can be chosen.
    min: Date;
    max: Date;
    selected?: Date;
    current?: Date;
    onPick: (month: Date) => void;
    onZoomOut: () => void;
};

export function MonthGrid({ year, onYearChange, min, max, selected, current, onPick, onZoomOut }: MonthGridProps) {
    const m = useMessages();
    const { locale } = useLocale();
    const name = new Intl.DateTimeFormat(locale, { month: "short" });
    const same = (a: Date | undefined, b: Date) =>
        a !== undefined && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();

    return (
        <div className={CALENDAR_FRAME}>
            <div className="flex h-(--cell-size) items-center justify-between">
                <button
                    type="button"
                    aria-label={m.common_prev_year()}
                    disabled={year <= min.getFullYear()}
                    onClick={() => onYearChange(year - 1)}
                    className={CALENDAR_NAV_BUTTON}
                >
                    <HugeiconsIcon icon={ChevronLeftIcon} strokeWidth={1.8} className="size-4" />
                </button>
                <CalendarZoomButton label={m.common_choose_year()} onClick={onZoomOut}>
                    {year}
                </CalendarZoomButton>
                <button
                    type="button"
                    aria-label={m.common_next_year()}
                    disabled={year >= max.getFullYear()}
                    onClick={() => onYearChange(year + 1)}
                    className={CALENDAR_NAV_BUTTON}
                >
                    <HugeiconsIcon icon={ChevronRightIcon} strokeWidth={1.8} className="size-4" />
                </button>
            </div>
            <div className={cn(BODY, "grid grid-cols-3 content-around gap-x-1")}>
                {Array.from({ length: 12 }, (_, index) => new Date(year, index, 1)).map((month) => (
                    <button
                        key={month.getMonth()}
                        type="button"
                        disabled={month < min || month > max}
                        data-selected={same(selected, month) || undefined}
                        data-current={same(current, month) || undefined}
                        onClick={() => onPick(month)}
                        className={CALENDAR_CELL}
                    >
                        {name.format(month)}
                    </button>
                ))}
            </div>
        </div>
    );
}

type YearGridProps = {
    min: number;
    max: number;
    selected?: number;
    current?: number;
    onPick: (year: number) => void;
};

export function YearGrid({ min, max, selected, current, onPick }: YearGridProps) {
    const bodyRef = useRef<HTMLDivElement>(null);
    const years = Array.from({ length: max - min + 1 }, (_, index) => min + index);

    // Open on the chosen year once the list outgrows the body.
    useLayoutEffect(() => {
        bodyRef.current?.querySelector("[data-selected]")?.scrollIntoView({ block: "center" });
    }, []);

    return (
        <div className={CALENDAR_FRAME}>
            <div className="flex h-(--cell-size) select-none items-center justify-center font-medium text-[13px] tabular-nums">
                {min} – {max}
            </div>
            <div
                ref={bodyRef}
                className={cn(BODY, "grid auto-rows-[--spacing(11)] grid-cols-4 gap-x-1 overflow-y-auto")}
            >
                {years.map((year) => (
                    <button
                        key={year}
                        type="button"
                        data-selected={year === selected || undefined}
                        data-current={year === current || undefined}
                        onClick={() => onPick(year)}
                        className={cn(CALENDAR_CELL, "self-center tabular-nums")}
                    >
                        {year}
                    </button>
                ))}
            </div>
        </div>
    );
}
