"use client";

import { ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import * as React from "react";
import { type DayButton, DayPicker, getDefaultClassNames, type Locale } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { CALENDAR_NAV_BUTTON } from "@/components/ui/calendar-styles";
import { cn } from "@/lib/utils";

function Calendar({
    className,
    classNames,
    showOutsideDays = true,
    captionLayout = "label",
    locale,
    formatters,
    components,
    ...props
}: React.ComponentProps<typeof DayPicker>) {
    const defaultClassNames = getDefaultClassNames();

    return (
        <DayPicker
            showOutsideDays={showOutsideDays}
            className={cn(
                // The app's popover language: 32px round cells, the chosen day on the
                // secondary fill, today in primary text, quiet weekday and outside days.
                // Every rounded corner comes from --cell-radius: CSS scales a box's
                // radii down together, so mixing it with another huge radius (as
                // rounded-full) would flatten the smaller one.
                "group/calendar bg-background in-data-[slot=card-content]:bg-transparent in-data-[slot=popover-content]:bg-transparent p-3 [--cell-radius:9999px] [--cell-size:--spacing(8)]",
                String.raw`rtl:**:[.rdp-button\_next>svg]:rotate-180`,
                String.raw`rtl:**:[.rdp-button\_previous>svg]:rotate-180`,
                className,
            )}
            captionLayout={captionLayout}
            locale={locale}
            formatters={{
                // "December 2026", "2026年12月": Intl orders year and month per locale.
                formatCaption: (date) => date.toLocaleString(locale?.code, { year: "numeric", month: "long" }),
                formatMonthDropdown: (date) => date.toLocaleString(locale?.code, { month: "short" }),
                ...formatters,
            }}
            classNames={{
                root: cn("w-fit", defaultClassNames.root),
                months: cn("relative flex flex-col gap-4 md:flex-row", defaultClassNames.months),
                month: cn("flex w-full flex-col gap-4", defaultClassNames.month),
                // Over the caption row: only its buttons take the pointer, so a
                // caption can be a control too.
                nav: cn(
                    "pointer-events-none absolute inset-x-0 top-0 flex w-full items-center justify-between gap-1 *:pointer-events-auto",
                    defaultClassNames.nav,
                ),
                button_previous: cn(CALENDAR_NAV_BUTTON, defaultClassNames.button_previous),
                button_next: cn(CALENDAR_NAV_BUTTON, defaultClassNames.button_next),
                month_caption: cn(
                    "flex h-(--cell-size) w-full items-center justify-center px-(--cell-size)",
                    defaultClassNames.month_caption,
                ),
                dropdowns: cn(
                    "flex h-(--cell-size) w-full items-center justify-center gap-1.5 font-medium text-sm",
                    defaultClassNames.dropdowns,
                ),
                dropdown_root: cn("relative rounded-(--cell-radius)", defaultClassNames.dropdown_root),
                dropdown: cn("absolute inset-0 bg-popover opacity-0", defaultClassNames.dropdown),
                caption_label: cn(
                    "select-none font-medium",
                    captionLayout === "label"
                        ? "text-[13px]"
                        : "flex items-center gap-1 rounded-(--cell-radius) text-sm [&>svg]:size-3.5 [&>svg]:text-muted-foreground",
                    defaultClassNames.caption_label,
                ),
                weekdays: cn("flex", defaultClassNames.weekdays),
                weekday: cn(
                    "flex-1 select-none rounded-(--cell-radius) font-normal text-[11.5px] text-outline",
                    defaultClassNames.weekday,
                ),
                week: cn("mt-1 flex w-full", defaultClassNames.week),
                week_number_header: cn("w-(--cell-size) select-none", defaultClassNames.week_number_header),
                week_number: cn("select-none text-[0.8rem] text-muted-foreground", defaultClassNames.week_number),
                day: cn(
                    "group/day relative aspect-square h-full w-full select-none rounded-(--cell-radius) p-0 text-center",
                    defaultClassNames.day,
                ),
                range_start: cn(
                    "relative isolate z-0 rounded-l-(--cell-radius) bg-secondary/50 after:absolute after:inset-y-0 after:right-0 after:w-4 after:bg-secondary/50",
                    defaultClassNames.range_start,
                ),
                range_middle: cn("rounded-none", defaultClassNames.range_middle),
                range_end: cn(
                    "relative isolate z-0 rounded-r-(--cell-radius) bg-secondary/50 after:absolute after:inset-y-0 after:left-0 after:w-4 after:bg-secondary/50",
                    defaultClassNames.range_end,
                ),
                today: cn(
                    "rounded-(--cell-radius) font-semibold text-primary data-[selected=true]:rounded-none",
                    defaultClassNames.today,
                ),
                outside: cn("text-outline/70 aria-selected:text-outline", defaultClassNames.outside),
                disabled: cn("text-outline opacity-40", defaultClassNames.disabled),
                hidden: cn("invisible", defaultClassNames.hidden),
                ...classNames,
            }}
            components={{
                Root: ({ className, rootRef, ...props }) => {
                    return <div data-slot="calendar" ref={rootRef} className={cn(className)} {...props} />;
                },
                Chevron: ({ className, orientation, ...props }) => {
                    if (orientation === "left") {
                        return (
                            <HugeiconsIcon
                                icon={ArrowLeft01Icon}
                                strokeWidth={1.8}
                                className={cn("size-4", className)}
                                {...props}
                            />
                        );
                    }

                    if (orientation === "right") {
                        return (
                            <HugeiconsIcon
                                icon={ArrowRight01Icon}
                                strokeWidth={1.8}
                                className={cn("size-4", className)}
                                {...props}
                            />
                        );
                    }

                    return (
                        <HugeiconsIcon
                            icon={ArrowDown01Icon}
                            strokeWidth={1.8}
                            className={cn("size-4", className)}
                            {...props}
                        />
                    );
                },
                DayButton: ({ ...props }) => <CalendarDayButton locale={locale} {...props} />,
                WeekNumber: ({ children, ...props }) => {
                    return (
                        <td {...props}>
                            <div className="flex size-(--cell-size) items-center justify-center text-center">
                                {children}
                            </div>
                        </td>
                    );
                },
                ...components,
            }}
            {...props}
        />
    );
}

function CalendarDayButton({
    className,
    day,
    modifiers,
    locale,
    ...props
}: React.ComponentProps<typeof DayButton> & { locale?: Partial<Locale> }) {
    const defaultClassNames = getDefaultClassNames();

    const ref = React.useRef<HTMLButtonElement>(null);
    React.useEffect(() => {
        if (modifiers.focused) ref.current?.focus();
    }, [modifiers.focused]);

    return (
        <Button
            variant="ghost"
            size="icon"
            data-day={day.date.toLocaleDateString(locale?.code)}
            data-selected-single={
                modifiers.selected && !modifiers.range_start && !modifiers.range_end && !modifiers.range_middle
            }
            data-range-start={modifiers.range_start}
            data-range-end={modifiers.range_end}
            data-range-middle={modifiers.range_middle}
            className={cn(
                "relative isolate z-10 flex aspect-square size-auto w-full min-w-(--cell-size) flex-col gap-1 rounded-(--cell-radius) border-0 font-normal text-[13px] leading-none hover:bg-foreground/5 data-[range-middle=true]:rounded-none data-[range-end=true]:bg-secondary data-[range-middle=true]:bg-secondary/50 data-[range-start=true]:bg-secondary data-[selected-single=true]:bg-secondary data-[range-end=true]:font-medium data-[range-start=true]:font-medium data-[selected-single=true]:font-medium data-[range-end=true]:text-secondary-foreground data-[range-middle=true]:text-foreground data-[range-start=true]:text-secondary-foreground data-[selected-single=true]:text-secondary-foreground group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 group-data-[focused=true]/day:ring-3 group-data-[focused=true]/day:ring-ring/50 dark:hover:text-foreground [&>span]:text-xs [&>span]:opacity-70",
                defaultClassNames.day,
                className,
            )}
            {...props}
        />
    );
}

export { Calendar, CalendarDayButton };
