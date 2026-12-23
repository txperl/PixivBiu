import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useState } from "react";
import Avatar from "@/components/avatar";
import PximgImage from "@/components/pximg-image";
import { hueFromId } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ScheduleSource } from "../api";
import { SOURCE_ICONS } from "../schedule-source";

// An outline whose radius is 1 at most, so that it stays on the picture at any
// angle. All take the same points, so one eases into another.
function outline(radius: (angle: number) => number): string {
    const points = Array.from({ length: 180 }, (_, i) => {
        const angle = (i / 180) * 2 * Math.PI;
        const r = 50 * radius(angle);
        return `${(50 + r * Math.cos(angle)).toFixed(2)}% ${(50 + r * Math.sin(angle)).toFixed(2)}%`;
    });
    return `polygon(${points.join(", ")})`;
}

const CIRCLE = outline(() => 1);
// Five round petals.
const FLOWER = outline((angle) => 0.84 + 0.16 * Math.abs(Math.cos(2.5 * angle)) ** 0.8);
const MORPH_MS = 500;

type SourceMarkProps = { source: ScheduleSource; running: boolean };

// What a task draws from. While it runs, the circle becomes a flower, scaled
// up to look the same size, and turns behind a picture that stays upright.
function SourceMark({ source, running }: SourceMarkProps) {
    // Keeps turning until it is round again, where stopping doesn't show.
    const [turning, setTurning] = useState(running);
    if (running && !turning) setTurning(true);
    useEffect(() => {
        if (running) return;
        const timer = setTimeout(() => setTurning(false), MORPH_MS);
        return () => clearTimeout(timer);
    }, [running]);

    return (
        <div
            style={{ clipPath: running ? FLOWER : CIRCLE, transitionDuration: `${MORPH_MS}ms` }}
            className={cn(
                "size-12 transition-[clip-path,scale] ease-spring-soft motion-reduce:transition-none",
                running && "scale-114",
                turning && "animate-[spin_3s_linear_infinite] motion-reduce:animate-none",
            )}
        >
            <div className={cn(turning && "animate-[spin_3s_linear_infinite_reverse] motion-reduce:animate-none")}>
                {source.type === "user" ? (
                    <PximgImage
                        src={source.user_avatar}
                        alt=""
                        fallback={
                            <Avatar
                                hue={hueFromId(source.user_id ?? 0)}
                                initial={source.user_name?.[0] ?? "?"}
                                size={48}
                            />
                        }
                        className="size-12"
                    />
                ) : (
                    <div
                        className={cn(
                            "flex size-12 items-center justify-center transition-colors duration-200",
                            running ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground",
                        )}
                    >
                        <HugeiconsIcon icon={SOURCE_ICONS[source.type]} size={20} strokeWidth={1.5} />
                    </div>
                )}
            </div>
        </div>
    );
}

export default SourceMark;
