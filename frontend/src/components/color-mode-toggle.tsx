import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMessages } from "@/i18n";
import { setColorModePreference, useColorMode } from "@/lib/theme/color-mode";
import { withThemeReveal } from "@/lib/theme/theme-transition";
import { cn } from "@/lib/utils";

// Overshooting ease gives the glyph swap a little bounce; static under
// reduced motion.
const ICON_MOTION =
    "absolute inset-0 size-5 transition-[rotate,scale,opacity] duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none";

// ColorModeToggle is a one-click light ⇄ dark switch for page headers. The
// icon shows the current mode and the button reads as pressed (tinted) in
// dark mode. Until first clicked the app follows the OS; a click stores the
// opposite of the current mode explicitly.
export function ColorModeToggle() {
    const m = useMessages();
    const dark = useColorMode().mode === "dark";
    const label = m.theme_dark_mode();
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-lg"
                        aria-label={label}
                        aria-pressed={dark}
                        className="rounded-full text-muted-foreground transition-colors duration-300 hover:text-foreground aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"
                        onClick={(event) => {
                            const box = event.currentTarget.getBoundingClientRect();
                            withThemeReveal(() => setColorModePreference(dark ? "light" : "dark"), {
                                x: box.left + box.width / 2,
                                y: box.top + box.height / 2,
                            });
                        }}
                    >
                        {/* Both glyphs stay mounted and swap with a springy
                            spin + scale, so the icon morphs instead of cutting. */}
                        <span className="relative size-5">
                            <HugeiconsIcon
                                icon={Sun03Icon}
                                strokeWidth={1.8}
                                className={cn(ICON_MOTION, dark ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100")}
                            />
                            <HugeiconsIcon
                                icon={Moon02Icon}
                                strokeWidth={1.8}
                                className={cn(
                                    ICON_MOTION,
                                    dark ? "rotate-0 scale-100" : "-rotate-90 scale-0 opacity-0",
                                )}
                            />
                        </span>
                    </Button>
                }
            />
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}
