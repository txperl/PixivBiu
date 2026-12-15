// Shared by the lazy day calendar and the month and year grids, which load with
// their page: this module keeps react-day-picker out of those chunks.

// Month navigation: quiet round icon buttons, as the viewer's controls. The
// calendar's own size comes from --cell-size; the grids set it too.
export const CALENDAR_NAV_BUTTON =
    "flex size-(--cell-size) cursor-pointer select-none items-center justify-center rounded-full p-0 text-muted-foreground outline-none transition-colors duration-150 ease-standard hover:bg-foreground/5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 aria-disabled:pointer-events-none aria-disabled:opacity-40";

// A month or year cell, styled like a day: the chosen one on the secondary
// fill, the current one in primary text.
export const CALENDAR_CELL =
    "flex h-9 w-full cursor-pointer select-none items-center justify-center rounded-full text-[13px] outline-none transition-colors duration-150 ease-standard hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:text-outline disabled:opacity-40 data-current:font-semibold data-current:not-data-selected:text-primary data-selected:bg-secondary data-selected:font-medium data-selected:text-secondary-foreground data-selected:hover:bg-secondary";
