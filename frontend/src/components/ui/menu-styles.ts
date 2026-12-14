// One look for every menu (dropdown menus and selects), as a system menu draws
// it: a 12px surface with 4px of padding, 28px items rounded concentrically,
// and the item under the pointer filled with primary. box-border: Base UI sizes
// a select's popup to its trigger, so border and padding sit inside that width.
export const MENU_SURFACE =
    "box-border rounded-xl border border-foreground/8 bg-popover p-1 text-popover-foreground shadow-[0_8px_24px_rgb(0_0_0/0.12)] dark:shadow-[0_8px_24px_rgb(0_0_0/0.4)]";

export const MENU_ITEM =
    "relative flex h-7 cursor-default select-none items-center gap-1.5 rounded-lg px-2 text-sm outline-hidden data-disabled:pointer-events-none data-highlighted:bg-primary data-highlighted:text-primary-foreground data-disabled:opacity-50 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

// A tick on the item's trailing edge, centred where a select trigger draws
// its chevron.
export const MENU_ITEM_TICK = "pointer-events-none absolute right-2 flex size-4 items-center justify-center";
