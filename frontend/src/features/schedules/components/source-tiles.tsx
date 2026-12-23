import { HugeiconsIcon } from "@hugeicons/react";
import PximgImage from "@/components/pximg-image";
import { useMessages } from "@/i18n";
import { CheckIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import type { ScheduleSourceType } from "../api";
import { SOURCE_ICONS, SOURCE_TYPES } from "../schedule-source";
import { sourceTypeName } from "../schedule-text";
import { useSourcePreviews } from "../use-source-previews";

// The latest work in front, the next two behind it; pointing at the tile
// spreads them.
const POSES = [
    "z-10 group-hover/tile:-translate-y-1",
    "-translate-x-[66%] -rotate-6 scale-86 group-hover/tile:-translate-x-[80%] group-hover/tile:-rotate-9",
    "translate-x-[66%] rotate-6 scale-86 group-hover/tile:translate-x-[80%] group-hover/tile:rotate-9",
] as const;

type SourceTilesProps = {
    // Larger, and up to four in a row: the empty page.
    large?: boolean;
    active?: ScheduleSourceType;
    isDone?: (type: ScheduleSourceType) => boolean;
    onPick: (type: ScheduleSourceType, tile: HTMLElement) => void;
};

// The four sources, each fronted by its latest works. The gap around a work is
// the tile's own colour (--tile), so the fan reads as cut out, not outlined.
function SourceTiles({ large, active, isDone, onPick }: SourceTilesProps) {
    const m = useMessages();
    const previews = useSourcePreviews();
    return (
        <div className="@container w-full">
            <div className={cn("grid", large ? "@2xl:grid-cols-4 @2xs:grid-cols-2 gap-2" : "grid-cols-2 gap-1")}>
                {SOURCE_TYPES.map((type) => {
                    const done = isDone?.(type) ?? false;
                    const shape = type === "user" ? "rounded-full" : large ? "rounded-2xl" : "rounded-xl";
                    return (
                        <button
                            key={type}
                            type="button"
                            disabled={done}
                            onClick={(e) => onPick(type, e.currentTarget)}
                            className={cn(
                                "group/tile inset-ring-2 inset-ring-transparent flex min-w-0 cursor-pointer flex-col items-center bg-(--tile) outline-none transition-[background-color,box-shadow] duration-150 ease-standard focus-visible:inset-ring-primary disabled:cursor-default disabled:opacity-45",
                                "not-disabled:hover:inset-ring-primary not-disabled:hover:[--tile:var(--secondary)]",
                                large
                                    ? "gap-5 rounded-2xl px-2 pt-7 pb-6 [--tile:var(--card)]"
                                    : "gap-4 rounded-xl px-2 pt-6 pb-4 [--tile:var(--popover)]",
                                active === type && "inset-ring-primary [--tile:var(--secondary)]",
                            )}
                        >
                            <span
                                className={cn(
                                    "relative block size-16",
                                    // Smaller again where four in a row leave less for each.
                                    large && "@4xl:size-20 @md:@max-2xl:size-20",
                                )}
                            >
                                {POSES.slice(0, Math.max(1, previews[type].length)).map((pose, i) => (
                                    <PximgImage
                                        key={pose}
                                        src={previews[type][i]}
                                        alt=""
                                        fallback={
                                            <span className="flex size-full items-center justify-center bg-secondary text-secondary-foreground">
                                                {i === 0 && (
                                                    <HugeiconsIcon
                                                        icon={SOURCE_ICONS[type]}
                                                        size={large ? 28 : 24}
                                                        strokeWidth={1.5}
                                                    />
                                                )}
                                            </span>
                                        }
                                        className={cn(
                                            "absolute inset-0 size-full ring-(--tile) transition-[translate,rotate,box-shadow] duration-400 ease-spring-soft motion-reduce:transition-none",
                                            large ? "ring-4" : "ring-3",
                                            shape,
                                            pose,
                                        )}
                                    />
                                ))}
                            </span>
                            <span
                                className={cn(
                                    "flex max-w-full items-center gap-1.5 font-medium text-foreground",
                                    large ? "@4xl:text-[15px] text-sm" : "text-sm",
                                )}
                            >
                                <HugeiconsIcon
                                    icon={done ? CheckIcon : SOURCE_ICONS[type]}
                                    size={large ? 18 : 16}
                                    strokeWidth={1.6}
                                    className="shrink-0"
                                />
                                <span className="truncate">{sourceTypeName(m, type)}</span>
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

export default SourceTiles;
