import { type ComponentProps, lazy, Suspense, useEffect } from "react";
import type { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { PopoverContent } from "@/components/ui/popover";

// react-day-picker is only needed once a date popup opens, so it stays out of
// the boot chunk. Components that can open one call useCalendarPreload() on
// mount, so the chunk is usually ready before the first click.
const load = () => import("@/components/ui/calendar");
const Calendar = lazy(() => load().then((module) => ({ default: module.Calendar })));

export function useCalendarPreload() {
    useEffect(() => {
        void load();
    }, []);
}

export function LazyCalendar(props: ComponentProps<typeof CalendarComponent>) {
    return (
        <Suspense fallback={<div className="h-[300px] min-w-64" />}>
            <Calendar {...props} />
        </Suspense>
    );
}

// The popup a date field opens. Keyboard opens move focus into the calendar; a
// click leaves it on the trigger, so no focus ring lands on the month arrows.
export function CalendarPopoverContent(props: Omit<ComponentProps<typeof PopoverContent>, "initialFocus">) {
    return (
        <PopoverContent
            align="start"
            sideOffset={6}
            initialFocus={(type) => type === "keyboard"}
            {...props}
            className="w-auto gap-0 rounded-xl p-0"
        />
    );
}
