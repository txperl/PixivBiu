import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import ConfirmPopover from "@/components/confirm-popover";
import { Button } from "@/components/ui/button";
import {
    Popover,
    PopoverContent,
    PopoverDescription,
    PopoverHeader,
    PopoverTitle,
    PopoverTrigger,
} from "@/components/ui/popover";
import { type SettingsSaveState, settingsSaveState } from "@/features/settings";
import { useMessages } from "@/i18n";
import { AlertIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

// Full error in a popover; the bar keeps just the icon so nothing is truncated.
// Keyed on the message so a fresh error remounts and opens on its own for
// immediate feedback. A save error carries its title; a reset error (nothing
// unsaved) is just the message.
function ErrorPopover({ message, title }: { message: string; title?: string }) {
    const m = useMessages();
    const [open, setOpen] = useState(true);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={m.settings_save_error_aria()}
                        className="text-destructive"
                    >
                        <HugeiconsIcon icon={AlertIcon} strokeWidth={2} />
                    </Button>
                }
            />
            <PopoverContent side="top" className="w-80 gap-1">
                {title && (
                    <PopoverHeader>
                        <PopoverTitle className="text-destructive">{title}</PopoverTitle>
                    </PopoverHeader>
                )}
                <PopoverDescription className="wrap-break-word whitespace-pre-wrap text-foreground text-xs">
                    {message}
                </PopoverDescription>
            </PopoverContent>
        </Popover>
    );
}

// Tints the bar by what it asks for, so unsaved and needs-restart read apart at a glance.
const BAR_TINT: Record<SettingsSaveState, string> = {
    save: "bg-secondary text-secondary-foreground",
    restart: "bg-accent text-accent-foreground",
    none: "bg-popover text-popover-foreground",
};

interface SettingsSaveBarProps {
    dirtyCount: number;
    saving: boolean;
    error?: string;
    onSave: () => void;
    onDiscard: () => void;
    pendingKeys: string[];
    restarting: boolean;
    onRestart: () => void;
}

// The page's pending work — unsaved edits, a restart the saved ones need, or
// an error from either — floats at the bottom of the viewport and exists only
// while there is something to act on.
export function SettingsSaveBar({
    dirtyCount,
    saving,
    error,
    onSave,
    onDiscard,
    pendingKeys,
    restarting,
    onRestart,
}: SettingsSaveBarProps) {
    const m = useMessages();
    const state = settingsSaveState(dirtyCount, pendingKeys.length);
    if (state === "none" && !error) return null;

    return (
        <div className="pointer-events-none sticky bottom-4 z-20 flex justify-center">
            <div
                className={cn(
                    "pointer-events-auto flex items-center gap-1 rounded-full p-1.5 shadow-lg ring-1 ring-foreground/10 transition-colors",
                    BAR_TINT[state],
                )}
            >
                {error && (
                    <ErrorPopover
                        key={error}
                        message={error}
                        title={state === "save" ? m.settings_save_error_title() : undefined}
                    />
                )}
                {state === "save" && (
                    <>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="rounded-full"
                            onClick={onDiscard}
                            disabled={saving}
                        >
                            {m.settings_discard()}
                        </Button>
                        <Button size="sm" className="rounded-full" onClick={onSave} disabled={saving}>
                            {saving ? m.settings_saving() : m.settings_save_count({ count: dirtyCount })}
                        </Button>
                    </>
                )}
                {state === "restart" && (
                    <ConfirmPopover
                        trigger={
                            <Button size="sm" className="rounded-full" disabled={restarting}>
                                {restarting
                                    ? m.settings_restarting()
                                    : m.settings_restart_count({ count: pendingKeys.length })}
                            </Button>
                        }
                        body={m.settings_restart_body()}
                        confirmLabel={m.settings_restart_confirm()}
                        danger
                        side="top"
                        onConfirm={onRestart}
                    />
                )}
            </div>
        </div>
    );
}
