import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { useMessages } from "@/i18n";
import { KEEP_RUNNING_KEY, setKeepRunning } from "@/lib/preferences";
import { ControlNote } from "./controls";
import { SettingsRow } from "./settings-row";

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
        <SettingsRow
            label={m.settings_keep_running()}
            labelId="keep-running-label"
            htmlFor="keep-running"
            inline
            note={
                failed && (
                    <ControlNote role="alert" tone="error">
                        {m.settings_save_error_title()}
                    </ControlNote>
                )
            }
        >
            <Switch id="keep-running" checked={enabled} disabled={saving} onCheckedChange={change} />
        </SettingsRow>
    );
}
