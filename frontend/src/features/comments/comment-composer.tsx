import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { CheckIcon, CloseIcon, LoaderIcon, SendIcon } from "@/lib/icons";
import { useChangeEffect } from "@/lib/use-change-effect";
import { useDelayedFlag } from "@/lib/use-delayed-flag";
import { cn } from "@/lib/utils";
import CommentPicker from "./comment-picker";
import { COMMENT_LIMIT, type Draft, draftLocked, submitShortcut } from "./conversation";
import type { CommentEditor } from "./use-comment-editor";

export default function CommentComposer({ editor }: { editor: CommentEditor }) {
    const { input: inputRef, options, generation, sent, reply, edit, send, verify, target } = editor;
    const m = useMessages();
    const message = useApiErrorMessage();
    const draft: Draft = useQuery(options).data ?? { text: "" };
    const composing = useRef(false);
    const composer = useRef<HTMLDivElement>(null);
    const count = Array.from(draft.text.trim()).length;
    const pending = draft.status === "sending";
    const checking = draft.status === "checking";
    const uncertain = draft.status === "uncertain" || checking;
    const disabled = draftLocked(draft);
    const showSpinner = useDelayedFlag(pending);
    const hint = reply ? m.comment_write_reply() : m.comment_write();
    const sendText = () => {
        if (!composing.current) void send();
    };

    // Keep the same textarea through the collapse. Only a confirmed text post
    // advances this draft's receipt, never a stamp or a restored draft.
    useChangeEffect(String(draft.receipt), () => {
        const input = inputRef.current;
        if (!input || !draft.receipt) return;
        input.value = "";
        input.blur();
    });

    return (
        <div ref={composer} className="min-w-0 pointer-coarse:py-2 py-3">
            {uncertain ? (
                <div role="alert" className="flex flex-wrap items-center gap-2 px-2 pb-2 text-xs">
                    {m.comment_uncertain()}
                    <button
                        type="button"
                        className="cursor-pointer text-primary hover:underline"
                        disabled={checking}
                        onClick={verify}
                    >
                        {m.comment_refresh()}
                    </button>
                </div>
            ) : (
                draft.error && (
                    <div role="alert" className="px-2 pb-2 text-destructive text-xs">
                        {message(draft.error)}
                    </div>
                )
            )}
            {reply && (
                <div className="-mt-1.5 mb-1 flex items-center gap-2 pl-2 text-[12.5px] text-primary">
                    <span className="min-w-0 flex-1 truncate">{m.comment_to({ name: reply.name })}</span>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        className="rounded-full"
                        disabled={disabled}
                        aria-label={m.comment_cancel_reply()}
                        onClick={() => target()}
                    >
                        <HugeiconsIcon icon={CloseIcon} />
                    </Button>
                </div>
            )}
            {count >= COMMENT_LIMIT - 20 && (
                <div
                    role="status"
                    className={cn(
                        "mb-1 px-2 text-right text-[11.5px] text-outline tabular-nums",
                        count > COMMENT_LIMIT && "text-destructive",
                    )}
                >
                    {count} / {COMMENT_LIMIT}
                </div>
            )}
            {/* Leave room for Back at rest. When expanded, all controls share the bottom row. */}
            <div data-comment-editor="" className="relative">
                <div
                    className={cn(
                        "relative ml-10 rounded-[20px] bg-control px-(--pad-x) py-(--pad-y)",
                        "transition-[margin-left,border-radius] duration-200 ease-standard motion-reduce:transition-none",
                        "comment-expanded:-ml-(--pad-x) comment-expanded:rounded-2xl",
                    )}
                >
                    {sent && (
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 animate-comment-sent rounded-[inherit] bg-primary/14 motion-reduce:hidden"
                        />
                    )}
                    <textarea
                        ref={inputRef}
                        rows={1}
                        readOnly={disabled}
                        aria-label={hint}
                        placeholder={hint}
                        className={cn(
                            "field-sizing-content block max-h-(--tool) min-h-(--tool) w-full resize-none overflow-y-hidden bg-transparent pointer-coarse:py-2.5 py-1.5 pr-[calc(2*var(--tool)+var(--tool-gap)+4px)] pl-2.5 pointer-coarse:text-base text-[13.5px] leading-5 outline-none placeholder:truncate placeholder:text-[13.5px] placeholder:text-outline",
                            "transition-[min-height,max-height,margin-bottom,padding-right] duration-200 ease-standard motion-reduce:transition-none",
                            "comment-expanded:mb-[calc(var(--tool)+4px)] comment-expanded:max-h-[min(96px,20dvh)] comment-expanded:min-h-[min(56px,16dvh)] comment-expanded:overflow-y-auto comment-expanded:pr-2.5",
                        )}
                        defaultValue={draft.text}
                        onChange={(event) => edit(event.currentTarget.value)}
                        onCompositionStart={() => {
                            composing.current = true;
                        }}
                        onCompositionEnd={() => {
                            composing.current = false;
                        }}
                        onKeyDown={(event) => {
                            if (submitShortcut(event.nativeEvent)) {
                                event.preventDefault();
                                sendText();
                            }
                        }}
                    />
                    <div className="absolute right-(--pad-x) bottom-(--pad-y) flex gap-(--tool-gap)">
                        <CommentPicker
                            anchor={composer}
                            generation={generation}
                            disabled={disabled || uncertain}
                            insertEmoji={(code) => {
                                const input = inputRef.current;
                                if (!input || disabled || composing.current) return;
                                // Restoring focus after setRangeText can reset the caret to zero.
                                const { selectionStart, selectionEnd } = input;
                                input.focus({ preventScroll: true });
                                input.setRangeText(code, selectionStart, selectionEnd, "end");
                                edit(input.value);
                            }}
                            canSend={editor.canSendStamp}
                            sendStamp={send}
                        />
                        <Button
                            type="button"
                            size="icon"
                            className={cn(
                                "relative size-(--tool) rounded-full border-2 transition-colors duration-200 ease-standard disabled:opacity-100 motion-reduce:transition-none",
                                !sent && !pending && "disabled:bg-foreground/10 disabled:text-outline",
                            )}
                            disabled={!editor.canSendText(draft)}
                            aria-label={sent ? m.comment_sent() : m.comment_send()}
                            aria-keyshortcuts="Meta+Enter Control+Enter"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={sendText}
                        >
                            <HugeiconsIcon
                                icon={showSpinner ? LoaderIcon : SendIcon}
                                strokeWidth={2}
                                className={cn(
                                    "size-4 transition-[opacity,scale] duration-150 ease-standard motion-reduce:transition-none",
                                    showSpinner && "animate-spin motion-reduce:animate-none",
                                    sent && "scale-50 opacity-0",
                                )}
                            />
                            <HugeiconsIcon
                                icon={CheckIcon}
                                strokeWidth={2.4}
                                className={cn(
                                    "absolute size-4 transition-[opacity,scale] motion-reduce:transition-none",
                                    sent
                                        ? "starting:scale-50 starting:opacity-0 duration-300 ease-spring"
                                        : "scale-50 opacity-0 duration-150 ease-standard",
                                )}
                            />
                        </Button>
                    </div>
                </div>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={m.comment_collapse()}
                    className="pointer-events-none comment-expanded:pointer-events-auto comment-expanded:visible invisible absolute bottom-(--pad-y) left-0 size-(--tool) rounded-full text-muted-foreground comment-expanded:opacity-100 opacity-0 duration-200 ease-standard hover:text-primary motion-reduce:transition-none"
                    onPointerDown={(event) => event.currentTarget.focus({ preventScroll: true })}
                    onClick={(event) => event.currentTarget.blur()}
                >
                    <HugeiconsIcon
                        icon={CloseIcon}
                        className="size-4 comment-expanded:rotate-0 rotate-45 comment-expanded:scale-100 scale-75 transition-[rotate,scale] duration-200 ease-standard motion-reduce:transition-none"
                        strokeWidth={1.8}
                    />
                </Button>
            </div>
        </div>
    );
}
