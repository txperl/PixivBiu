import { type ComponentProps, lazy, Suspense, useEffect } from "react";
import type { Calendar as CalendarComponent } from "@/components/ui/calendar";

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
