import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { type NamingPreviewRequest, type NamingPreviewResponse, type NamingPreviewWarning, previewNaming } from "./api";
import { FILE_KEY, GROUP_KEY, OUTPUT_DIR_KEY } from "./naming-tokens";
import type { FormValues } from "./values";

// Live values mirror the preview request body; tying the type to the generated
// request keeps them in lockstep if the schema gains a field.
export type NamingValues = Required<NamingPreviewRequest>;

const EMPTY_VALUES: NamingValues = { output_dir: "", file_template: "", file_group_template: "" };

// Single source of truth per editable template field: which request-body field
// the draft overlays, and which response slice is its full-path example. Both
// the request build and the result read go through this, so the field↔slot
// correspondence is defined once.
const FIELD_MAP: Record<string, { body: keyof NamingValues; slice: (r: NamingPreviewResponse) => string }> = {
    [OUTPUT_DIR_KEY]: { body: "output_dir", slice: (r) => r.output_dir },
    [FILE_KEY]: { body: "file_template", slice: (r) => r.single_page },
    [GROUP_KEY]: { body: "file_group_template", slice: (r) => r.multi_page },
};

const NamingValuesContext = createContext<NamingValues | null>(null);

// Exposes the three live (unsaved) template values to the per-field edit
// dialogs. A dialog editing one template still needs the other two to render
// the full-path preview — this hands them over without prop-drilling through
// the section / field components.
export function NamingValuesProvider({ values, children }: { values: FormValues; children: ReactNode }) {
    const outputDir = values[OUTPUT_DIR_KEY] ?? "";
    const fileTemplate = values[FILE_KEY] ?? "";
    const fileGroupTemplate = values[GROUP_KEY] ?? "";
    const v = useMemo<NamingValues>(
        () => ({ output_dir: outputDir, file_template: fileTemplate, file_group_template: fileGroupTemplate }),
        [outputDir, fileTemplate, fileGroupTemplate],
    );
    return <NamingValuesContext.Provider value={v}>{children}</NamingValuesContext.Provider>;
}

export function useNamingValues(): NamingValues {
    return useContext(NamingValuesContext) ?? EMPTY_VALUES;
}

export interface FieldPreview {
    // Rendered full-path example, split into the part inherited from
    // output_dir (incl. its trailing separator) and the part THIS template
    // produced, so the editor can emphasize what the user is shaping. For
    // output_dir itself the whole path is its own output (prefix is empty).
    // Both are empty until the first response or when the template failed.
    prefix: string;
    own: string;
    // Per-template parse/exec error from the backend, if any. Raw text from
    // the Go template engine — useful detail for a power-user editor.
    error?: string;
    // Advisory codes for a template that renders but would behave
    // surprisingly (e.g. pages sharing one filename). Localized by the caller.
    warnings: readonly NamingPreviewWarning[];
}

const EMPTY_PREVIEW: FieldPreview = { prefix: "", own: "", warnings: [] };

// splitExample separates the output_dir prefix from a filename template's
// rendered tail. The backend builds the example with filepath.Join, which adds
// a separator only when output_dir doesn't already end in one (a root such as
// "/" or "C:\"), so a single leading separator is moved into the prefix only
// if present.
function splitExample(fieldKey: string, example: string, outputDir: string): { prefix: string; own: string } {
    if (fieldKey === OUTPUT_DIR_KEY || !outputDir || !example.startsWith(outputDir)) {
        return { prefix: "", own: example };
    }
    const cut = /^[\\/]/.test(example.slice(outputDir.length)) ? outputDir.length + 1 : outputDir.length;
    return { prefix: example.slice(0, cut), own: example.slice(cut) };
}

const DEBOUNCE_MS = 300;

// Debounced live preview for the ONE template being edited in a dialog.
// `draft` is the in-progress value for `fieldKey`; the other two templates come
// from the committed form values (useNamingValues). Only fires while `active`
// (the dialog is open), with an out-of-order-response guard.
export function useTemplatePreview(fieldKey: string, draft: string, active: boolean): FieldPreview {
    const siblings = useNamingValues();
    const [resp, setResp] = useState<NamingPreviewResponse | null>(null);
    const seqRef = useRef(0);
    const lastFetched = useRef<string | null>(null);

    // All three committed values, with the edited field overridden by the draft.
    const body = useMemo<NamingValues>(() => {
        const entry = FIELD_MAP[fieldKey];
        return entry ? { ...siblings, [entry.body]: draft } : siblings;
    }, [siblings, fieldKey, draft]);

    useEffect(() => {
        if (!active) return;
        // Reopening an unedited dialog yields a body identical to the last
        // fetch — skip the redundant request and keep the current result.
        const sig = JSON.stringify(body);
        if (sig === lastFetched.current) return;
        const handle = setTimeout(() => {
            const seq = ++seqRef.current;
            void previewNaming(body).then(({ data }) => {
                if (seq === seqRef.current && data) {
                    lastFetched.current = sig;
                    setResp(data);
                }
            });
        }, DEBOUNCE_MS);
        return () => clearTimeout(handle);
    }, [active, body]);

    if (!resp) return EMPTY_PREVIEW;
    const entry = FIELD_MAP[fieldKey];
    return {
        ...splitExample(fieldKey, entry ? entry.slice(resp) : "", resp.output_dir),
        error: resp.fields?.[fieldKey] || undefined,
        warnings: resp.warnings?.[fieldKey] ?? [],
    };
}
