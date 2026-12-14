// The shape and states shared by the main sidebar's rows: its navigation items
// and the account at its foot. Each sets its own height and inset.
export const SIDEBAR_ROW =
    "flex w-full items-center gap-2.5 rounded-xl text-left text-sm outline-none transition-colors duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-ring/50";
export const SIDEBAR_ROW_ACTIVE = "cursor-pointer bg-secondary font-medium text-secondary-foreground";
// Hover stays a tint, so it never reads as the current section; a row that
// opens a menu keeps the tint while it is open.
export const SIDEBAR_ROW_IDLE =
    "cursor-pointer text-muted-foreground hover:bg-foreground/5 hover:text-foreground aria-expanded:bg-foreground/5 aria-expanded:text-foreground";
