import { CONTROL_REST } from "@/components/ui/control-styles";
import { cn } from "@/lib/utils";

// A button that opens the choices for a setting, shaped like the segmented
// tracks it sits under.
export const FIELD_BUTTON = cn(
    CONTROL_REST,
    "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full pr-2.5 pl-3.5 text-sm tabular-nums outline-none transition-colors hover:bg-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-foreground/10",
);
