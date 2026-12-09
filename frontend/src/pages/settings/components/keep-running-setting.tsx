import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { useMessages } from "@/i18n";
import { KEEP_RUNNING_KEY, setKeepRunning } from "@/lib/preferences";

export function KeepRunningSetting() {
    const m = useMessages();
    const [enabled, setEnabled] = useState(() => localStorage.getItem(KEEP_RUNNING_KEY) === "true");
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);

    async function change(next: boolean) {
        setSaving(true);
        setFailed(false);
        try {
            await setKeepRunning(next);
            setEnabled(next);
        } catch {
            setFailed(true);
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="py-3">
            <div className="flex items-center justify-between gap-6">
                <label htmlFor="keep-running" className="py-1.5 font-medium text-sm">
                    {m.settings_keep_running()}
                </label>
                <Switch id="keep-running" checked={enabled} disabled={saving} onCheckedChange={change} />
            </div>
            {failed && (
                <p role="alert" className="text-destructive text-xs">
                    {m.settings_save_error_title()}
                </p>
            )}
        </div>
    );
}
