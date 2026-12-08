import { Progress } from "@base-ui/react/progress";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";
import { useUpdate } from "./use-update";

// Both About and release notes use the same action/capability decision.
export function UpdateActions({ onApply, disabled = false }: { onApply: () => void; disabled?: boolean }) {
    const m = useMessages();
    const { desktopUpdate, twoPhaseUpdates, applying, actionPending, checking } = useUpdate();
    if (twoPhaseUpdates && desktopUpdate?.installRecoveryRequired) return null;
    if (twoPhaseUpdates && desktopUpdate?.installMode === "external") {
        return (
            <>
                {(desktopUpdate.installerUrl ?? desktopUpdate.releaseUrl) && (
                    <Button
                        size="sm"
                        nativeButton={false}
                        render={
                            <a
                                href={desktopUpdate.installerUrl ?? desktopUpdate.releaseUrl}
                                target="_blank"
                                rel="noreferrer"
                            >
                                {m.settings_about_get_installer()}
                            </a>
                        }
                    />
                )}
                <Dialog>
                    <DialogTrigger render={<Button variant="outline" size="sm" />}>
                        {m.settings_about_upgrade_instructions()}
                    </DialogTrigger>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>{m.settings_about_upgrade_instructions()}</DialogTitle>
                            <DialogDescription>{m.settings_about_external_upgrade_help()}</DialogDescription>
                        </DialogHeader>
                    </DialogContent>
                </Dialog>
            </>
        );
    }
    const downloading = twoPhaseUpdates && desktopUpdate?.state === "downloading";
    const ready = twoPhaseUpdates && !!desktopUpdate?.readyToInstall;
    const percent = downloading ? (desktopUpdate.percent ?? 0) : 0;
    // Every label shares one grid cell so the button keeps the widest label's
    // width through download → progress → restart, in any locale; inactive
    // labels fade out and leave the accessibility tree (visibility: hidden).
    const labels = [
        {
            key: "idle",
            text: twoPhaseUpdates ? m.settings_about_download_update() : m.settings_about_apply(),
            active: !downloading && !ready,
        },
        ...(twoPhaseUpdates
            ? [
                  { key: "progress", text: `${percent}%`, active: downloading },
                  { key: "ready", text: m.settings_about_restart_update(), active: ready },
              ]
            : []),
    ];
    return (
        <Button
            onClick={onApply}
            size="sm"
            className={cn("relative overflow-hidden", downloading && "bg-primary/15 text-primary disabled:opacity-100")}
            disabled={
                disabled ||
                applying ||
                actionPending ||
                checking ||
                downloading ||
                desktopUpdate?.error === "check_failed" ||
                (twoPhaseUpdates && desktopUpdate?.installMode !== "in-app")
            }
        >
            <span className="grid justify-items-center tabular-nums *:col-start-1 *:row-start-1">
                {labels.map((label) => (
                    <span
                        key={label.key}
                        className={cn(
                            "transition-[opacity,visibility] duration-200 motion-reduce:transition-none",
                            !label.active && "invisible opacity-0",
                        )}
                    >
                        {label.text}
                    </span>
                ))}
            </span>
            {/* The progress is the button itself: a solid fill sweeps across, and
                the same label redrawn inside it is clipped with the fill, so the
                text inverts exactly at the fill's edge. At 100% the fill matches
                the default variant, so "Restart & update" takes over seamlessly. */}
            {downloading && (
                <Progress.Root
                    value={percent}
                    aria-label={m.settings_about_downloading()}
                    render={<span />}
                    className="absolute inset-0 grid place-items-center bg-primary text-primary-foreground tabular-nums transition-[clip-path] duration-300 ease-out motion-reduce:transition-none"
                    style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}
                >
                    {percent}%
                </Progress.Root>
            )}
        </Button>
    );
}

// className lets the caller space it only when it has something to say
// (`not-empty:`): the live region itself stays mounted so it can announce.
export function DesktopUpdateFeedback({ className }: { className?: string }) {
    const m = useMessages();
    const { desktopUpdate, desktopError, twoPhaseUpdates } = useUpdate();
    if (!twoPhaseUpdates) return null;
    const errors = {
        check_failed: m.settings_about_check_failed(),
        download_failed: m.settings_about_update_download_failed(),
        verification_failed: m.settings_about_update_verification_failed(),
        stop_failed: m.settings_about_update_stop_failed(),
        install_failed: m.settings_about_update_install_failed(),
        not_supported: m.settings_about_external_upgrade_help(),
    };
    return (
        <div className={cn("space-y-2 text-xs", className)} aria-live="polite">
            {desktopError && <p className="m-0 text-destructive">{errors[desktopError]}</p>}
            {desktopError === "install_failed" && desktopUpdate?.releaseUrl && (
                <a className="underline" href={desktopUpdate.releaseUrl} target="_blank" rel="noreferrer">
                    {m.settings_about_get_installer()}
                </a>
            )}
            {desktopUpdate?.previousInstallFailed && (
                <p className="m-0 text-muted-foreground">
                    {m.settings_about_previous_install_failed()}{" "}
                    {desktopUpdate.releaseUrl && (
                        <a className="underline" href={desktopUpdate.releaseUrl} target="_blank" rel="noreferrer">
                            {m.settings_about_get_installer()}
                        </a>
                    )}
                </p>
            )}
        </div>
    );
}
