import type { ReactNode } from "react";
import { Sheet } from "@/components/sheet";
import type { ConfigSource, FieldSpec } from "@/features/settings";
import { SettingsField } from "./settings-field";

// FieldRowProps is the "form slice" every field row needs: current values,
// per-field validation/source metadata, and the change/reset callbacks. Shared
// by the everyday sections and the Advanced groups so the two never drift.
export interface FieldRowProps {
    values: Record<string, string>;
    fieldErrors: Record<string, string>;
    sources: Record<string, ConfigSource>;
    overriddenKeys: Set<string>;
    busyKeys: Set<string>;
    onChange: (key: string, value: string) => void;
    onResetField: (key: string) => void;
}

// One card of settings rows. The card is the rows' size container, so they
// stack label-over-control by the card's width, not the window's.
export function SettingsFieldList({
    fields,
    children,
    values,
    fieldErrors,
    sources,
    overriddenKeys,
    busyKeys,
    onChange,
    onResetField,
}: FieldRowProps & { fields: FieldSpec[]; children?: ReactNode }) {
    return (
        <Sheet className="@container">
            <div className="divide-y divide-muted/40 px-sheet">
                {fields.map((field) => (
                    <SettingsField
                        key={field.key}
                        field={field}
                        value={values[field.key] ?? ""}
                        error={fieldErrors[field.key]}
                        source={sources[field.key]}
                        overridden={overriddenKeys.has(field.key)}
                        busy={busyKeys.has(field.key)}
                        onChange={(v) => onChange(field.key, v)}
                        onReset={() => onResetField(field.key)}
                    />
                ))}
                {children}
            </div>
        </Sheet>
    );
}
