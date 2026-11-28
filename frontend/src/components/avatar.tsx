import { cn } from "@/lib/utils";

type AvatarProps = {
    hue: number;
    initial: string;
    size?: number;
    className?: string;
};

function Avatar({ hue, initial, size = 32, className }: AvatarProps) {
    return (
        <div
            className={cn("flex shrink-0 items-center justify-center rounded-full font-medium text-white", className)}
            style={{
                width: size,
                height: size,
                fontSize: size * 0.42,
                background: `linear-gradient(135deg, light-dark(oklch(0.88 0.06 ${hue}), oklch(0.6 0.08 ${hue})), light-dark(oklch(0.76 0.10 ${hue}), oklch(0.5 0.1 ${hue})))`,
                // Separator ring in the page surface color, so it reads in both themes.
                boxShadow: "0 0 0 2px color-mix(in oklab, var(--background) 80%, transparent)",
            }}
        >
            {initial}
        </div>
    );
}

export default Avatar;
