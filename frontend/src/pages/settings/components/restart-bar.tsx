import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import ConfirmPopover from "@/components/confirm-popover";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverDescription, PopoverTrigger } from "@/components/ui/popover";
import { useMessages } from "@/i18n";
import { AlertIcon } from "@/lib/icons";

// Full error in a popover; the bar keeps just the icon so nothing is truncated.
// Keyed on the message so a fresh error remounts and opens on its own for
// immediate feedback.
function ErrorPopover({ message }: { message: string }) {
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
                <PopoverDescription className="wrap-break-word whitespace-pre-wrap text-foreground text-xs">
                    {message}
                </PopoverDescription>
            </PopoverContent>
        </Popover>
    );
}

interface SettingsRestartBarProps {
    error?: string;
    pendingKeys: string[];
    restarting: boolean;
    onRestart: () => void;
}

// Settings save themselves. What is left to act on — a restart the saved ones
// need, or a failure that belongs to no row — floats at the bottom of the
// viewport and exists only while there is something to act on.
export function SettingsRestartBar({ error, pendingKeys, restarting, onRestart }: SettingsRestartBarProps) {
    const m = useMessages();
    if (pendingKeys.length === 0 && !error) return null;

    return (
        <div className="pointer-events-none sticky bottom-4 z-20 flex justify-center">
            <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-accent p-1.5 text-accent-foreground shadow-lg ring-1 ring-foreground/10">
                {error && <ErrorPopover key={error} message={error} />}
                {pendingKeys.length > 0 && (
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
