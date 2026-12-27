import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { type RefObject, useRef, useState } from "react";
import PximgImage from "@/components/pximg-image";
import Segmented from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useMessages } from "@/i18n";
import { CloseIcon, StickerIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { emojiImage, stampImage, stampOptions } from "./api";
import { emojis } from "./emojis";

export function Stamp({ id, className, onReady }: { id: number; className?: string; onReady?: () => void }) {
    const m = useMessages();
    const label = m.comment_stamp({ id });
    return (
        <PximgImage
            src={stampImage(id)}
            alt={label}
            fit="contain"
            className={cn("size-[70px] rounded-lg", className)}
            onReady={onReady}
            fallback={
                <div className="flex size-full items-center justify-center bg-control text-center text-[11px] text-outline">
                    {label}
                </div>
            }
        />
    );
}

function Choice({ id, code, onPick }: { id: number; code?: string; onPick: () => void }) {
    const m = useMessages();
    const [ready, setReady] = useState(false);
    return (
        <button
            type="button"
            disabled={!ready}
            aria-label={code ?? m.comment_stamp({ id })}
            onClick={onPick}
            className="flex aspect-square cursor-pointer items-center justify-center rounded-xl p-1 outline-none hover:bg-control focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
        >
            {code ? (
                <PximgImage
                    src={emojiImage(id)}
                    alt={code}
                    fit="contain"
                    className="size-6"
                    onReady={() => setReady(true)}
                    fallback={<div className="size-full rounded-full bg-control" />}
                />
            ) : (
                <Stamp id={id} className="aspect-square size-auto w-full" onReady={() => setReady(true)} />
            )}
        </button>
    );
}

function Catalog({ generation, onPick }: { generation: number; onPick: (id: number) => void }) {
    const m = useMessages();
    const query = useQuery(stampOptions(generation));
    if (query.isPending)
        return (
            <div role="status" className="col-span-full p-4 text-center text-outline text-xs">
                {m.common_loading()}
            </div>
        );
    if (!query.data?.length)
        return (
            <Button className="col-span-full" variant="ghost" onClick={() => query.refetch()}>
                {m.common_retry()}
            </Button>
        );
    return query.data.map(({ stamp_id: id }) => <Choice key={id} id={id} onPick={() => onPick(id)} />);
}

export default function CommentPicker({
    anchor,
    generation,
    disabled,
    insertEmoji,
    canSend,
    sendStamp,
}: {
    anchor: RefObject<HTMLDivElement | null>;
    generation: number;
    disabled: boolean;
    insertEmoji: (code: string) => void;
    canSend: boolean;
    sendStamp: (id: number) => void;
}) {
    const m = useMessages();
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<"emoji" | "stamp">("emoji");
    const [stamp, setStamp] = useState<number>();
    const restoreTrigger = useRef(true);
    const label = m.comment_picker();
    return (
        <Popover
            open={open}
            onOpenChange={(next, details) => {
                if (next) {
                    setStamp(undefined);
                    restoreTrigger.current = true;
                } else if (details.reason === "outside-press" || details.reason === "focus-out") {
                    // Restoring the trigger after a click on Collapse would reopen the editor.
                    restoreTrigger.current = false;
                }
                setOpen(next);
            }}
        >
            <PopoverTrigger
                render={
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={disabled}
                        aria-label={label}
                        className="size-(--tool) rounded-full text-muted-foreground hover:text-primary"
                    />
                }
            >
                <HugeiconsIcon icon={StickerIcon} className="size-4" strokeWidth={1.8} />
            </PopoverTrigger>
            <PopoverContent
                anchor={anchor}
                side="top"
                align="end"
                sideOffset={0}
                aria-label={label}
                finalFocus={() => restoreTrigger.current}
                className="max-h-(--available-height) max-w-[calc(100vw-3rem)] rounded-2xl p-2"
            >
                <Segmented
                    size="sm"
                    fill
                    aria-label={label}
                    items={[
                        { value: "emoji", label: m.comment_emojis() },
                        { value: "stamp", label: m.comment_stamps() },
                    ]}
                    value={tab}
                    onChange={(next) => {
                        setTab(next);
                        setStamp(undefined);
                    }}
                />
                <ScrollArea
                    key={tab}
                    className="min-h-0"
                    fade
                    viewportProps={{ className: "max-h-[min(250px,36dvh)] overscroll-contain" }}
                >
                    <div
                        className={cn(
                            "grid p-0.5",
                            tab === "emoji" ? "grid-cols-7 pointer-coarse:grid-cols-6" : "grid-cols-4",
                        )}
                    >
                        {tab === "emoji" ? (
                            Array.from(emojis, ([name, id]) => {
                                const code = `(${name})`;
                                return (
                                    <Choice
                                        key={id}
                                        id={id}
                                        code={code}
                                        onPick={() => {
                                            restoreTrigger.current = false;
                                            insertEmoji(code);
                                            setOpen(false);
                                        }}
                                    />
                                );
                            })
                        ) : (
                            <Catalog generation={generation} onPick={setStamp} />
                        )}
                    </div>
                </ScrollArea>
                {stamp != null && (
                    <div className="flex shrink-0 items-center gap-1 border-hairline border-t px-1 pt-2">
                        <Stamp id={stamp} className="size-12" />
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            className="rounded-full text-outline"
                            aria-label={m.comment_remove_stamp()}
                            onClick={() => setStamp(undefined)}
                        >
                            <HugeiconsIcon icon={CloseIcon} />
                        </Button>
                        <Button
                            disabled={!canSend || disabled}
                            className="ml-auto rounded-full px-4"
                            onClick={() => {
                                setOpen(false);
                                sendStamp(stamp);
                            }}
                        >
                            {m.comment_send_stamp()}
                        </Button>
                    </div>
                )}
            </PopoverContent>
        </Popover>
    );
}
