import ConfirmPopover from "@/components/confirm-popover";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { type SectionSpec, useAdvancedGroupTitle } from "@/features/settings";
import { useMessages } from "@/i18n";
import { type FieldRowProps, SettingsFieldList } from "./settings-field-list";

interface SettingsAdvancedProps extends FieldRowProps {
    groups: SectionSpec[];
    hasOverrides: boolean;
    onResetAll: () => Promise<void>;
}

// The Advanced section's body: every advanced or config-file-only field, one
// captioned card per category, then the one page-wide action, restoring every
// default.
export function SettingsAdvanced({ groups, hasOverrides, onResetAll, ...rowProps }: SettingsAdvancedProps) {
    const m = useMessages();
    const groupTitle = useAdvancedGroupTitle();
    return (
        <div className="flex flex-col gap-5">
            {groups.map((group) => (
                <div key={group.category} className="flex flex-col gap-2">
                    <h3 className="m-0 px-1 font-medium text-muted-foreground text-xs">{groupTitle(group.category)}</h3>
                    <SettingsFieldList fields={group.fields} {...rowProps} />
                </div>
            ))}
            <Sheet>
                <div className="flex items-center justify-between gap-6 px-sheet py-3">
                    <span className="py-1.5 font-medium text-foreground text-sm">{m.settings_restore_defaults()}</span>
                    <ConfirmPopover
                        trigger={
                            <Button variant="outline" disabled={!hasOverrides}>
                                {m.common_reset()}
                            </Button>
                        }
                        body={m.settings_reset_all_body()}
                        confirmLabel={m.common_reset()}
                        danger
                        align="end"
                        onConfirm={onResetAll}
                    />
                </div>
            </Sheet>
        </div>
    );
}
