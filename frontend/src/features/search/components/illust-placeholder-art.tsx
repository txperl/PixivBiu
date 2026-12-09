import { cn } from "@/lib/utils";

type IllustPlaceholderArtProps = {
    hue: number;
    ratio?: "4/5" | "1/1" | "3/4";
    rounded?: number;
    // Fill the parent on both axes (size-full) instead of imposing `ratio`. Use
    // when the container already owns the aspect ratio (e.g. the card's preview
    // popover box), so the placeholder matches the box rather than going square.
    fill?: boolean;
    className?: string;
    children?: React.ReactNode;
};

// Stripe tile with soft colour blobs that stands in for real artwork. One
// element of layered gradients: no blur filter to paint per card. Hue is
// data-driven, so inline style is unavoidable here; light-dark() retunes it for
// dark mode via the root color-scheme (see lib/theme/color-mode.ts).
function IllustPlaceholderArt({
    hue,
    ratio = "1/1",
    rounded = 12,
    fill = false,
    className,
    children,
}: IllustPlaceholderArtProps) {
    const a = `light-dark(oklch(0.88 0.05 ${hue}), oklch(0.34 0.04 ${hue}))`;
    const b = `light-dark(oklch(0.93 0.035 ${hue}), oklch(0.3 0.03 ${hue}))`;
    const outer = `light-dark(oklch(0.78 0.09 ${hue} / 0.55), oklch(0.48 0.08 ${hue} / 0.55))`;
    const inner = `light-dark(oklch(0.65 0.12 ${hue} / 0.55), oklch(0.58 0.11 ${hue} / 0.45))`;
    return (
        <div
            className={cn("relative overflow-hidden", fill ? "size-full" : "w-full", className)}
            style={{
                aspectRatio: fill ? undefined : ratio,
                borderRadius: rounded,
                background: [
                    `radial-gradient(22% 18% at 45% 45%, ${inner}, transparent)`,
                    `radial-gradient(38% 32% at 46% 47%, ${outer}, transparent)`,
                    "linear-gradient(to bottom, transparent 40%, rgb(40 30 25 / 0.08))",
                    `repeating-linear-gradient(135deg, ${a} 0 10px, ${b} 10px 20px)`,
                ].join(", "),
            }}
        >
            {children}
        </div>
    );
}

export default IllustPlaceholderArt;
