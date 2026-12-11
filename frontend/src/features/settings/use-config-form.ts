import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { type ConfigApiError, type ConfigView, patchConfig, resetConfig } from "./api";
import { createConfigWriter } from "./config-writer";
import { nestedGet } from "./flatten";
import type { SectionSpec } from "./types";
import { baselineString, type ClientValidationError, type FormValues, toPatchValue, validateClient } from "./values";

interface UseConfigFormParams {
    view: ConfigView | null;
    sections: SectionSpec[];
    // Called with the refreshed view returned by PATCH/RESET so the loader's
    // state stays the single source of truth.
    onView: (view: ConfigView) => void;
}

export interface UseConfigFormResult {
    // The saved values with any edit not yet saved (being typed, on its way,
    // or rejected) laid over them.
    values: FormValues;
    // Keys with a persisted override in the file layer — i.e. those that have
    // something for reset to drop. Derived from `view.file`, not `sources`,
    // because restart-required keys keep a stale (startup) source while their
    // pending value already lives in `file`.
    overriddenKeys: Set<string>;
    fieldErrors: Record<string, string>;
    // A failure that belongs to no field (Reset all).
    generalError: string | undefined;
    // Keys being saved or reset.
    busyKeys: Set<string>;
    // Track an edit without saving it (typing in a text field).
    setDraft: (key: string, value: string) => void;
    // Save the given value, or the key's current draft. Picking a choice
    // commits at once; text commits on blur or Enter.
    commit: (key: string, value?: string) => void;
    // Drop the key's unsaved edit and its error (Esc).
    revert: (key: string) => void;
    resetField: (key: string) => Promise<void>;
    resetAll: () => Promise<void>;
}

const without = <T>(record: Record<string, T>, keys: Iterable<string>): Record<string, T> => {
    const next = { ...record };
    let changed = false;
    for (const key of keys) {
        if (key in next) {
            delete next[key];
            changed = true;
        }
    }
    return changed ? next : record;
};

// Settings save themselves. The form holds only the edits the server doesn't
// have yet (drafts); everything else is read straight from the view, so a
// reconnect or another save can never wipe an edit in progress.
export function useConfigForm({ view, sections, onView }: UseConfigFormParams): UseConfigFormResult {
    const fields = useMemo(() => sections.flatMap((s) => s.fields), [sections]);
    const fieldByKey = useMemo(() => new Map(fields.map((f) => [f.key, f])), [fields]);

    // Locale-aware resolvers. useMessages()/useApiErrorMessage() subscribe this
    // hook (and so its consumer) to locale changes; client-validation results
    // and API errors are stored as plain strings only after resolving here.
    const m = useMessages();
    const resolveApiError = useApiErrorMessage();
    // Switch the UI locale immediately if the patch/reset moved app.language;
    // applyLanguageFromView short-circuits when the resolved locale matches.
    const { applyLanguageFromView } = useLocale();
    const resolveClientError = useCallback(
        (e: ClientValidationError): string => {
            switch (e.kind) {
                case "required":
                    return m.settings_validate_required();
                case "integer":
                    return m.settings_validate_integer();
                case "min":
                    return m.settings_validate_min({ min: e.param });
                case "max":
                    return m.settings_validate_max({ max: e.param });
            }
        },
        [m],
    );

    const baseline = useMemo(() => {
        const out: FormValues = {};
        if (view) for (const f of fields) out[f.key] = baselineString(f, view);
        return out;
    }, [fields, view]);

    const [drafts, setDrafts] = useState<FormValues>({});
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [generalError, setGeneralError] = useState<string | undefined>(undefined);
    const [savingKeys, setSavingKeys] = useState<ReadonlySet<string>>(new Set());
    const [resettingKeys, setResettingKeys] = useState<Set<string>>(new Set());

    // Commits run from event handlers and the writer's callbacks, which need
    // the latest drafts/errors rather than the render they closed over.
    const draftsRef = useRef(drafts);
    const errorsRef = useRef(fieldErrors);
    const updateDrafts = useCallback((fn: (prev: FormValues) => FormValues) => {
        draftsRef.current = fn(draftsRef.current);
        setDrafts(draftsRef.current);
    }, []);
    const updateErrors = useCallback((fn: (prev: Record<string, string>) => Record<string, string>) => {
        errorsRef.current = fn(errorsRef.current);
        setFieldErrors(errorsRef.current);
    }, []);

    // The writer outlives renders; it and commit read the current render's
    // baseline, locale and loader through one ref.
    const onSaved = (key: string, value: string, next: ConfigView) => {
        // Drop the draft only if it is still the value just saved: a newer
        // edit to the same key stays.
        if (draftsRef.current[key] === value) {
            updateDrafts((prev) => without(prev, [key]));
            updateErrors((prev) => without(prev, [key]));
        }
        applyLanguageFromView(next);
        onView(next);
    };
    const onFailed = (key: string, value: string, error: ConfigApiError | null) => {
        // The value stays in the control with its error; an edit since then
        // has already replaced it, so its error would be stale.
        if (draftsRef.current[key] !== value) return;
        let message: string = m.settings_save_error_title();
        if (error) {
            // One key per request, so an unattributed message is this key's too.
            const all = Object.values(error.fields ?? {});
            message = error.fields?.[key] ?? (all.length > 0 ? all.join("；") : resolveApiError(error));
        }
        updateErrors((prev) => ({ ...prev, [key]: message }));
    };
    const latest = useRef({ baseline, fieldByKey, onSaved, onFailed });
    useEffect(() => {
        latest.current = { baseline, fieldByKey, onSaved, onFailed };
    });

    const [writer] = useState(() =>
        createConfigWriter<ConfigView, ConfigApiError>({
            write: (key, value) => {
                const field = latest.current.fieldByKey.get(key);
                return patchConfig({ [key]: field ? toPatchValue(field, value) : value });
            },
            onSaved: (key, value, next) => latest.current.onSaved(key, value, next),
            onFailed: (key, value, error) => latest.current.onFailed(key, value, error),
            onBusy: setSavingKeys,
        }),
    );

    const values = useMemo(() => ({ ...baseline, ...drafts }), [baseline, drafts]);

    const overriddenKeys = useMemo(() => {
        const set = new Set<string>();
        if (view) {
            for (const f of fields) {
                // Internal keys can only be reset by editing the file, so they
                // never count as UI-resettable — this keeps the per-section and
                // global reset controls from offering a no-op the backend rejects.
                if (!f.internal && nestedGet(view.file, f.key) !== undefined) set.add(f.key);
            }
        }
        return set;
    }, [fields, view]);

    const busyKeys = useMemo(() => new Set([...savingKeys, ...resettingKeys]), [savingKeys, resettingKeys]);

    const setDraft = useCallback(
        (key: string, value: string) => {
            updateDrafts((prev) => ({ ...prev, [key]: value }));
            updateErrors((prev) => without(prev, [key]));
            setGeneralError(undefined);
        },
        [updateDrafts, updateErrors],
    );

    const revert = useCallback(
        (key: string) => {
            updateDrafts((prev) => without(prev, [key]));
            updateErrors((prev) => without(prev, [key]));
        },
        [updateDrafts, updateErrors],
    );

    const commit = useCallback(
        (key: string, explicit?: string) => {
            const field = fieldByKey.get(key);
            const value = explicit ?? draftsRef.current[key];
            if (!field || value === undefined) return;
            setGeneralError(undefined);
            // Back to the saved value, or a blank secret (which means "keep
            // it"): nothing to send — unless an earlier value for this key is
            // still on its way, which this one must then overtake.
            const unchanged = value === latest.current.baseline[key] || (field.sensitive && value === "");
            if (unchanged && (field.sensitive || !writer.isBusy(key))) {
                revert(key);
                return;
            }
            updateDrafts((prev) => ({ ...prev, [key]: value }));
            const clientError = validateClient(field, value);
            if (clientError) {
                updateErrors((prev) => ({ ...prev, [key]: resolveClientError(clientError) }));
                return;
            }
            updateErrors((prev) => without(prev, [key]));
            writer.enqueue(key, value);
        },
        [fieldByKey, writer, revert, updateDrafts, updateErrors, resolveClientError],
    );

    // Leaving the kept-alive page (effect cleanup) saves what's still being
    // typed, in case the field never saw a blur. Rejected edits stay put.
    const commitRef = useRef(commit);
    useEffect(() => {
        commitRef.current = commit;
    }, [commit]);
    useEffect(
        () => () => {
            for (const key of Object.keys(draftsRef.current)) {
                if (!errorsRef.current[key]) commitRef.current(key);
            }
        },
        [],
    );

    const markResetting = useCallback((keys: string[], on: boolean) => {
        setResettingKeys((prev) => {
            const next = new Set(prev);
            for (const k of keys) {
                if (on) next.add(k);
                else next.delete(k);
            }
            return next;
        });
    }, []);

    const runReset = useCallback(
        async (keys: string[]) => {
            const targets = keys.filter((k) => overriddenKeys.has(k));
            if (targets.length === 0) return;
            markResetting(targets, true);
            const { data, error } = await resetConfig({ keys: targets });
            markResetting(targets, false);
            if (error) {
                updateErrors((prev) => ({
                    ...prev,
                    ...Object.fromEntries(targets.map((k) => [k, resolveApiError(error)])),
                }));
                return;
            }
            if (data) {
                updateDrafts((prev) => without(prev, targets));
                updateErrors((prev) => without(prev, targets));
                applyLanguageFromView(data);
                onView(data);
            }
        },
        [overriddenKeys, markResetting, updateDrafts, updateErrors, onView, resolveApiError, applyLanguageFromView],
    );

    const resetField = useCallback((key: string) => runReset([key]), [runReset]);

    const resetAll = useCallback(async () => {
        const keys = fields.map((f) => f.key);
        markResetting(keys, true);
        const { data, error } = await resetConfig({ all: true });
        markResetting(keys, false);
        if (error) {
            setGeneralError(resolveApiError(error));
            return;
        }
        if (data) {
            updateDrafts(() => ({}));
            updateErrors(() => ({}));
            setGeneralError(undefined);
            applyLanguageFromView(data);
            onView(data);
        }
    }, [fields, markResetting, updateDrafts, updateErrors, onView, resolveApiError, applyLanguageFromView]);

    return {
        values,
        overriddenKeys,
        fieldErrors,
        generalError,
        busyKeys,
        setDraft,
        commit,
        revert,
        resetField,
        resetAll,
    };
}
