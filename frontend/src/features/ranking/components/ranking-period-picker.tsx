import { HugeiconsIcon } from "@hugeicons/react";
import { clamp, endOfISOWeek, endOfMonth, isSameISOWeek, setYear, startOfISOWeek, startOfMonth } from "date-fns";
import { type ComponentProps, useMemo, useState } from "react";
import { CalendarPopoverContent, LazyCalendar, useCalendarPreload } from "@/components/lazy-calendar";
import { CalendarZoomButton, MonthGrid, YearGrid } from "@/components/month-year-grid";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import type { RankingPeriod } from "@/features/ranking/api";
import {
    formatRankingPeriod,
    parseRankingDate,
    periodRange,
    RANKING_FIRST_DATE,
    rankingDateKey,
    resolveRankingDate,
} from "@/features/ranking/ranking-period";
import { useLocale, useMessages } from "@/i18n";
import { ChevronDownIcon } from "@/lib/icons";

type View = "days" | "months" | "years";

// A hovered week previews as a row, the way a chosen week is drawn.
const WEEK_HOVER_CLASSES = {
    week_hover: "rounded-none bg-foreground/5 [&>button]:hover:bg-transparent",
    week_hover_start: "rounded-l-(--cell-radius)",
    week_hover_end: "rounded-r-(--cell-radius)",
};

type Messages = ReturnType<typeof useMessages>;

// The period that holds the latest ranking, named by its kind.
function currentPeriodLabel(m: Messages, period: RankingPeriod): string {
    switch (period) {
        case "day":
            return m.ranking_current_day();
        case "week":
            return m.ranking_current_week();
        case "month":
            return m.ranking_current_month();
    }
}

type RankingPeriodPickerProps = {
    period: RankingPeriod;
    // The canonical period end (resolveRankingDate), or undefined for the latest.
    date?: string;
    latest: string;
    onDateChange: (next: string | undefined) => void;
};

// A subheading to the title, on its baseline: the period, named Today, This
// week or This month while it holds the latest ranking. The label opens a
// popup at the period's own grain: days, weeks as rows of days, or months; its
// caption zooms out to months and years.
function RankingPeriodPicker({ period, date, latest, onDateChange }: RankingPeriodPickerProps) {
    const m = useMessages();
    const { locale } = useLocale();
    useCalendarPreload();

    const first = parseRankingDate(RANKING_FIRST_DATE) as Date;
    const last = parseRankingDate(latest) as Date;
    const range = periodRange(date, period, latest);
    const label = date ? formatRankingPeriod(date, period, locale, latest) : currentPeriodLabel(m, period);

    const [open, setOpen] = useState(false);
    const [view, setView] = useState<View>("days");
    const [month, setMonth] = useState(() => startOfMonth(range.to));
    const [hovered, setHovered] = useState<Date>();

    // Months shown stay within the rankings: a year jump lands on its nearest month.
    const showMonth = (next: Date) => setMonth(clamp(next, { start: startOfMonth(first), end: startOfMonth(last) }));

    const onOpenChange = (nextOpen: boolean) => {
        if (nextOpen) {
            setView(period === "month" ? "months" : "days");
            setMonth(startOfMonth(parseRankingDate(date ?? latest) ?? last));
            setHovered(undefined);
        }
        setOpen(nextOpen);
    };

    const pick = (day: Date) => {
        onDateChange(resolveRankingDate(rankingDateKey(day), period, latest));
        setOpen(false);
    };

    // The days view's caption: the month, which zooms out to the year's months.
    const components = useMemo<ComponentProps<typeof LazyCalendar>["components"]>(
        () => ({
            CaptionLabel: ({ children }) => (
                <CalendarZoomButton label={m.common_choose_month()} onClick={() => setView("months")}>
                    {children}
                </CalendarZoomButton>
            ),
        }),
        [m],
    );

    const calendarProps = {
        className: "min-w-64",
        month,
        onMonthChange: showMonth,
        startMonth: first,
        endMonth: last,
        weekStartsOn: 1,
        fixedWeeks: true,
        disabled: [{ before: first }, { after: last }],
        components,
    } satisfies ComponentProps<typeof LazyCalendar>;
    const hoveredWeek =
        hovered && !isSameISOWeek(hovered, range.from)
            ? { from: startOfISOWeek(hovered), to: endOfISOWeek(hovered) }
            : undefined;

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger
                render={
                    <button
                        type="button"
                        aria-label={m.ranking_date_pick_aria({ date: label })}
                        className="-ml-1.5 inline-flex cursor-pointer select-none items-center gap-1 rounded-lg py-0.5 pr-1 pl-1.5 font-medium text-2xl text-outline tabular-nums outline-none transition-colors duration-150 ease-standard hover:bg-foreground/5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-foreground/5 data-popup-open:text-foreground"
                    >
                        {label}
                        <HugeiconsIcon icon={ChevronDownIcon} size={18} strokeWidth={2} />
                    </button>
                }
            />
            <CalendarPopoverContent>
                {view === "days" ? (
                    <div onPointerLeave={() => setHovered(undefined)}>
                        {period === "day" ? (
                            <LazyCalendar
                                {...calendarProps}
                                mode="single"
                                required
                                selected={range.to}
                                onSelect={pick}
                            />
                        ) : (
                            <LazyCalendar
                                {...calendarProps}
                                modifiers={{
                                    range_start: range.from,
                                    range_end: range.to,
                                    range_middle: { after: range.from, before: range.to },
                                    week_hover: hoveredWeek ?? false,
                                    week_hover_start: hoveredWeek?.from ?? false,
                                    week_hover_end: hoveredWeek?.to ?? false,
                                }}
                                modifiersClassNames={WEEK_HOVER_CLASSES}
                                onDayClick={(day, modifiers) => {
                                    if (!modifiers.disabled) pick(day);
                                }}
                                onDayMouseEnter={(day, modifiers) => setHovered(modifiers.disabled ? undefined : day)}
                            />
                        )}
                    </div>
                ) : view === "months" ? (
                    <MonthGrid
                        year={month.getFullYear()}
                        onYearChange={(year) => showMonth(setYear(month, year))}
                        min={startOfMonth(first)}
                        max={startOfMonth(last)}
                        selected={period === "month" ? startOfMonth(range.to) : month}
                        current={startOfMonth(last)}
                        onPick={(picked) => {
                            if (period === "month") {
                                pick(endOfMonth(picked));
                            } else {
                                setMonth(picked);
                                setView("days");
                            }
                        }}
                        onZoomOut={() => setView("years")}
                    />
                ) : (
                    <YearGrid
                        min={first.getFullYear()}
                        max={last.getFullYear()}
                        selected={month.getFullYear()}
                        current={last.getFullYear()}
                        onPick={(year) => {
                            showMonth(setYear(month, year));
                            setView("months");
                        }}
                    />
                )}
            </CalendarPopoverContent>
        </Popover>
    );
}

export default RankingPeriodPicker;
