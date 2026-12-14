import { Fragment, type ReactNode } from "react";
import { Sheet } from "@/components/sheet";
import type { ConfigSource, FieldSpec } from "@/features/settings";
import { SettingsField } from "./settings-field";

// FieldRowProps is the "form slice" every field row needs: current values,
// per-field validation/source metadata, and the edit/save/reset callbacks. Shared
// by the everyday sections and the Advanced groups so the two never drift.
export interface FieldRowProps {
    values: Record<string, string>;
    fieldErrors: Record<string, string>;
    sources: Record<string, ConfigSource>;
    overriddenKeys: Set<string>;
    busyKeys: Set<string>;
    // A text edit in progress (a draft); onCommit saves it, onRevert drops it.
    onChange: (key: string, value: string) => void;
    onCommit: (key: string, value?: string) => void;
    onRevert: (key: string) => void;
    onResetField: (key: string) => void;
}

// One card of settings rows. The card is the rows' size container, so they
// stack label-over-control by the card's width, not the window's. Local rows
// go in `after` (beside the field they follow, by key) or at the end
// (children).
export function SettingsFieldList({
    fields,
    after,
    children,
    values,
    fieldErrors,
    sources,
    overriddenKeys,
    busyKeys,
    onChange,
    onCommit,
    onRevert,
    onResetField,
}: FieldRowProps & { fields: FieldSpec[]; after?: Record<string, ReactNode>; children?: ReactNode }) {
    return (
        <Sheet className="@container">
            <div className="divide-y divide-muted/40 px-sheet">
                {fields.map((field) => (
                    <Fragment key={field.key}>
                        <SettingsField
                            field={field}
                            value={values[field.key] ?? ""}
                            error={fieldErrors[field.key]}
                            source={sources[field.key]}
                            overridden={overriddenKeys.has(field.key)}
                            busy={busyKeys.has(field.key)}
                            onChange={(v) => onChange(field.key, v)}
                            onCommit={(v) => onCommit(field.key, v)}
                            onRevert={() => onRevert(field.key)}
                            onReset={() => onResetField(field.key)}
                        />
                        {after?.[field.key]}
                    </Fragment>
                ))}
                {children}
            </div>
        </Sheet>
    );
}
