import { HugeiconsIcon } from "@hugeicons/react";
import { format, parse, startOfToday } from "date-fns";
import { CalendarPopoverContent, LazyCalendar, useCalendarPreload } from "@/components/lazy-calendar";
import PillButton from "@/components/pill-button";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { useMessages } from "@/i18n";
import { ChevronDownIcon } from "@/lib/icons";

const DATE_FORMAT = "yyyy-MM-dd";

function parseDate(s: string | undefined): Date | undefined {
    if (!s) return undefined;
    const d = parse(s, DATE_FORMAT, new Date());
    return Number.isNaN(d.getTime()) ? undefined : d;
}

type RankingDatePickerProps = {
    date?: string;
    onDateChange: (next: string | undefined) => void;
};

function RankingDatePicker({ date, onDateChange }: RankingDatePickerProps) {
    const m = useMessages();
    useCalendarPreload();
    const selectedDate = parseDate(date);
    const today = startOfToday();
    const label = date ?? m.common_today();

    return (
        <Popover>
            <PopoverTrigger
                render={
                    // A subheading to the title: on its baseline, in the quiet outline
                    // colour, with no frame; hover and the open popup bring it forward.
                    <button
                        type="button"
                        aria-label={m.ranking_date_pick_aria({ date: label })}
                        className="-mr-2 -ml-0.5 inline-flex cursor-pointer items-baseline gap-1.5 rounded-lg px-2 py-0.5 font-medium text-2xl text-outline tabular-nums outline-none transition-colors duration-150 ease-standard hover:bg-foreground/5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-foreground/5 data-popup-open:text-foreground"
                    >
                        {label}
                        <HugeiconsIcon
                            icon={ChevronDownIcon}
                            size={16}
                            strokeWidth={2}
                            className="shrink-0 in-data-popup-open:rotate-180 self-center transition-transform duration-150 ease-standard motion-reduce:transition-none"
                        />
                    </button>
                }
            />
            <CalendarPopoverContent>
                <LazyCalendar
                    className="min-w-64"
                    mode="single"
                    selected={selectedDate}
                    defaultMonth={selectedDate ?? today}
                    onSelect={(next) => onDateChange(next ? format(next, DATE_FORMAT) : undefined)}
                    disabled={{ after: today }}
                />
                <div className="flex justify-end border-hairline border-t px-3 py-2.5">
                    <PillButton tone="quiet" disabled={!date} onClick={() => onDateChange(undefined)}>
                        {m.common_today()}
                    </PillButton>
                </div>
            </CalendarPopoverContent>
        </Popover>
    );
}

export default RankingDatePicker;
