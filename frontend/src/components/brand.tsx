import logo from "@/assets/logo.png";
import { cn } from "@/lib/utils";

// Figma "Lockup / Horizontal": the wordmark is set at 0.625 of the icon's
// size, a quarter of the icon away from it.
const WORDMARK_RATIO = 0.625;
const GAP_RATIO = 0.25;

// The product name is brand copy, so it is never translated or selected. It
// takes its colour from where it sits.
function Wordmark({ className }: { className?: string }) {
    return (
        <span className={cn("select-none font-brand font-semibold leading-none tracking-[-0.0125em]", className)}>
            PixivBiu
        </span>
    );
}

function BrandLockup({ size, className }: { size: number; className?: string }) {
    return (
        <div
            className={cn("flex items-center", className)}
            style={{ gap: size * GAP_RATIO, fontSize: size * WORDMARK_RATIO }}
        >
            {/* The full artwork; the brand keeps it at 48px and up. */}
            <img src={logo} alt="" width={size} height={size} draggable={false} className="shrink-0 select-none" />
            <Wordmark />
        </div>
    );
}

export { BrandLockup, Wordmark };
